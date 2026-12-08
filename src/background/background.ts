/**
 * Background service worker: orchestrates the three-stage pipeline.
 *
 *  CAPTURE   — on inactivity (chrome.idle + alarm fallback), injects or
 *              messages the content script for a BFS snapshot.
 *  COMPRESS  — stable-stringify -> UTF-8 -> zero-copy postMessage to the
 *              zstd-wasm worker -> IndexedDB chunks keyed by tabId.
 *  TERMINATE — chrome.tabs.discard() to reclaim the renderer process.
 *  RESTORE   — on user demand (popup / tab activation of a discarded frozen
 *              tab): read chunks, decompress, re-inject + batched hydrate.
 *
 * All thresholds are explicit constants (no adaptive/ML heuristics).
 */

import { CompressionBridge } from "../workers/compression.bridge";
import { decodeUtf8, encodeUtf8, stableStringify } from "../shared/codec";
import type { HydrationStats } from "../restoration/restoration";
import {
  MSG_CAPTURE_REQUEST,
  MSG_PING,
  MSG_RESTORE_PUSH,
  type SerializedTabState,
} from "../shared/types";
import {
  deleteTabSnapshot,
  listSnapshots,
  readAllChunks,
  readMeta,
  writeCompressedChunks,
} from "../storage/indexeddb";

// --- Explicit deterministic policy constants -------------------------------
export const INACTIVITY_THRESHOLD_MIN = 15; // minutes before a tab is eligible
export const CHECK_ALARM_NAME = "lto-sweep";
export const CHECK_PERIOD_MIN = 5;

const bridge = new CompressionBridge();

/** Hex-encode a digest for reply messages (WebCrypto, no node:crypto in MV3). */
function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function ensureBridge(): Promise<void> {
  if (!bridge.isReady) await bridge.init();
}

// --- Content-script readiness helpers ---------------------------------------

/** Inject the built content script path declared by the (rewritten) manifest. */
async function injectContentScript(tabId: number): Promise<void> {
  const file = chrome.runtime.getManifest().content_scripts?.[0]?.js?.[0];
  if (!file) throw new Error("no content script declared in manifest");
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: [file] });
  } catch (err) {
    throw new Error(`inject content script failed for tab ${tabId}: ${String(err)}`);
  }
}

/**
 * Poll the content script with a fixed 100 ms interval until it answers or a
 * fixed 5 s budget expires. Deterministic bounds — no adaptive timing.
 */
async function waitForContentScript(tabId: number, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = (await chrome.tabs.sendMessage(tabId, { type: MSG_PING })) as { ok?: boolean } | undefined;
      if (res?.ok) return;
    } catch {
      // Not listening yet — keep polling within the fixed budget.
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`content script not ready in tab ${tabId}`);
}

async function waitForTabComplete(tabId: number, timeoutMs = 10000): Promise<void> {
  const current = await findTab(tabId);
  if (current.status === "complete") return;
  await new Promise<void>((resolve, reject) => {
    const onUpdated = (id: number, info: chrome.tabs.TabChangeInfo) => {
      if (id === tabId && info.status === "complete") {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(onUpdated);
        resolve();
      }
    };
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(onUpdated);
      reject(new Error(`tab ${tabId} did not finish loading`));
    }, timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}

// --- Stage 1: capture -------------------------------------------------------

async function captureTab(tabId: number): Promise<SerializedTabState> {
  // Normally the static content script is already present; inject only if the
  // readiness probe fails after the fixed budget.
  if (!(await ping(tabId))) await injectContentScript(tabId);
  await waitForContentScript(tabId);

  let res: { ok: boolean; state?: SerializedTabState; error?: string } | undefined;
  try {
    res = (await chrome.tabs.sendMessage(tabId, { type: MSG_CAPTURE_REQUEST, tabId })) as typeof res;
  } catch (err) {
    throw new Error(`capture message failed for tab ${tabId}: ${String(err)}`);
  }
  if (!res?.ok || !res.state) throw new Error(res?.error ?? `capture failed for tab ${tabId}`);
  return res.state;
}

async function ping(tabId: number): Promise<boolean> {
  try {
    const res = (await chrome.tabs.sendMessage(tabId, { type: MSG_PING })) as { ok?: boolean } | undefined;
    return res?.ok === true;
  } catch {
    return false;
  }
}

// --- Stage 2: compress + store ----------------------------------------------

export interface FreezeOutcome {
  rawBytes: number;
  compressedBytes: number;
  /** SHA-256 (hex) of the exact bytes handed to zstd — round-trip proof. */
  rawSha256: string;
  /** Internal: kept for potential fidelity checks, stripped from popup replies. */
  stateJson: string;
  timings: {
    captureMs: number;
    compressMs: number;
    storeMs: number;
    totalMs: number;
  };
}

async function findTab(tabId: number): Promise<chrome.tabs.Tab> {
  const tabs = await chrome.tabs.query({});
  const tab = tabs.find((t) => t.id === tabId);
  if (!tab) {
    throw new Error(
      `tab ${tabId} not found in tabs.query (visible: ${tabs.map((t) => t.id).join(",") || "none"})`,
    );
  }
  return tab;
}

export async function freezeTab(tabId: number, knownTab?: chrome.tabs.Tab): Promise<FreezeOutcome> {
  const started = performance.now();
  await ensureBridge();
  const tab = knownTab ?? (await findTab(tabId));
  if (tab.discarded) {
    return {
      rawBytes: 0,
      compressedBytes: 0,
      rawSha256: "",
      stateJson: "",
      timings: { captureMs: 0, compressMs: 0, storeMs: 0, totalMs: 0 },
    };
  }

  const captureStart = performance.now();
  const state = await captureTab(tabId);
  const json = stableStringify(state);
  const raw = encodeUtf8(json);
  const captureMs = performance.now() - captureStart;

  const compressStart = performance.now();
  const compressed = await bridge.compress(raw);
  if (compressed.length === 0) throw new Error("zstd compression returned 0 bytes");
  const compressMs = performance.now() - compressStart;

  // Fidelity proof for the harness: hash the exact bytes handed to zstd, so a
  // reader can decompress the stored chunks and compare SHA-256 round-trip.
  // (`raw` is a plain Uint8Array whose generic buffer type TS can't prove is
  // an ArrayBuffer — it never is a SharedArrayBuffer here.)
  const rawSha256 = toHex(await crypto.subtle.digest("SHA-256", raw as unknown as BufferSource));

  const storeStart = performance.now();
  await writeCompressedChunks(tabId, compressed, {
    tabId,
    url: state.url,
    title: state.title,
    timestamp: state.timestamp,
    rawBytes: raw.length,
    scrollX: state.scrollPosition.x,
    scrollY: state.scrollPosition.y,
  });
  const storeMs = performance.now() - storeStart;

  // --- Stage 3a: terminate renderer process --------------------------------
  try {
    await chrome.tabs.discard(tabId);
  } catch (err) {
    throw new Error(`discard failed for tab ${tabId}: ${String(err)}`);
  }
  const saved = (await chrome.storage.local.get("lto-frozen")) as { "lto-frozen"?: number[] };
  const frozen = new Set(saved["lto-frozen"] ?? []);
  frozen.add(tabId);
  await chrome.storage.local.set({ "lto-frozen": [...frozen] });

  return {
    rawBytes: raw.length,
    compressedBytes: compressed.length,
    rawSha256,
    stateJson: json,
    timings: { captureMs, compressMs, storeMs, totalMs: performance.now() - started },
  };
}

// --- Stage 3b: lazy restore ---------------------------------------------------

export interface RestoreOutcome {
  state: SerializedTabState;
  hydration: HydrationStats | null;
  decompressMs: number;
  totalMs: number;
}

export async function restoreTab(tabId: number): Promise<RestoreOutcome> {
  const started = performance.now();
  await ensureBridge();

  // 1. Find the snapshot. Chrome can assign a new tab id after a discard, so
  //    fall back to the most recent snapshot with the same URL.
  let snapshotTabId = tabId;
  const direct = await readMeta(tabId).catch(() => undefined);
  if (!direct) {
    const current = await findTab(tabId).catch(() => null);
    const candidates = await listSnapshots().catch(() => []);
    const match = candidates
      .filter((m) => current && m.url === current.url)
      .sort((a, b) => b.timestamp - a.timestamp)[0];
    if (!match) {
      throw new Error(
        `no snapshot for tab ${tabId} (${current?.url ?? "unknown URL"}); freeze it first`,
      );
    }
    snapshotTabId = match.tabId;
  }

  // Read 64 KiB chunks from IndexedDB in order and decompress in the worker.
  const { meta, data } = await readAllChunks(snapshotTabId);
  const decompressStart = performance.now();
  const raw = await bridge.decompress(data);
  if (raw.length === 0) {
    throw new Error(
      `empty decompression: ${data.length} bytes in ${meta.chunkCount} chunks (stored ${meta.compressedBytes})`,
    );
  }
  const decompressMs = performance.now() - decompressStart;
  const state = JSON.parse(decodeUtf8(raw)) as SerializedTabState;

  // 2. A discarded tab has no renderer — reload it so the content script runs.
  //    An activated tab may already be mid-load (discarded flipped to false
  //    before this handler ran), so always wait for `complete` either way.
  const tab = await findTab(tabId);
  if (tab.discarded) {
    try {
      await chrome.tabs.reload(tabId);
    } catch (err) {
      throw new Error(`reload failed for tab ${tabId}: ${String(err)}`);
    }
  }
  await waitForTabComplete(tabId);
  await waitForContentScript(tabId);

  // 3. Push the state to the content script, which hydrates it in batches.
  let res: { ok: boolean; stats?: HydrationStats; error?: string } | undefined;
  try {
    res = (await chrome.tabs.sendMessage(tabId, { type: MSG_RESTORE_PUSH, state })) as typeof res;
  } catch (err) {
    throw new Error(`restore message failed for tab ${tabId}: ${String(err)}`);
  }
  if (!res?.ok) throw new Error(res?.error ?? "hydration failed in content script");

  // Snapshot consumed — don't resurrect stale state on a later discard.
  await deleteTabSnapshot(snapshotTabId);
  const saved = (await chrome.storage.local.get("lto-frozen")) as { "lto-frozen"?: number[] };
  const frozen = new Set(saved["lto-frozen"] ?? []);
  frozen.delete(snapshotTabId);
  frozen.delete(tabId);
  await chrome.storage.local.set({ "lto-frozen": [...frozen] });

  return { state, hydration: res.stats ?? null, decompressMs, totalMs: performance.now() - started };
}

/**
 * True when we hold a snapshot for this tab. Chrome replaces the tab id when
 * a tab is discarded, so a direct id miss falls back to a URL match — the
 * same rule restoreTab already uses. (Verified: discard changed
 * 469897108 → 469897111 on Chrome 160.)
 */
export async function isFrozen(tab: chrome.tabs.Tab): Promise<boolean> {
  if (tab.id !== undefined) {
    const direct = await readMeta(tab.id).catch(() => undefined);
    if (direct) return true;
  }
  const candidates = await listSnapshots().catch(() => []);
  return candidates.some((m) => m.url === tab.url);
}

// --- Inactivity sweep (explicit rule, no prediction) --------------------------

async function sweepInactiveTabs(): Promise<void> {
  const tabs = await chrome.tabs.query({});
  for (const t of tabs) {
    if (t.id === undefined || t.active || t.pinned || t.audible || t.discarded) continue;
    if (t.url?.startsWith("chrome://") || t.url?.startsWith("chrome-extension://")) continue;
    const last = t.lastAccessed ?? 0;
    const idleMs = Date.now() - last;
    if (idleMs >= INACTIVITY_THRESHOLD_MIN * 60_000) {
      try {
        await freezeTab(t.id);
      } catch (err) {
        console.warn(`[lto] freeze failed for tab ${t.id}:`, err);
      }
    }
  }
}

// --- Automatic restore when the user reopens a frozen tab ---------------------

const restoring = new Set<number>();

async function autoRestoreOnActivation(tabId: number): Promise<void> {
  if (restoring.has(tabId)) {
    console.info(`[lto] auto-restore skip ${tabId}: already in progress`);
    return;
  }
  const tab = await findTab(tabId).catch(() => null);
  if (
    !tab?.url ||
    tab.url.startsWith("chrome://") ||
    tab.url.startsWith("chrome-extension://") ||
    tab.url.startsWith("about:")
  ) {
    return; // browser UI — never ours
  }
  // Deliberately NOT gated on tab.discarded: Chrome flips discarded=false as
  // soon as it starts loading an activated tab, which always races this
  // handler. Whether a reload is still needed is decided inside restoreTab.
  if (!(await isFrozen(tab))) return; // only tabs we froze ourselves (URL-aware)
  console.info(`[lto] auto-restore start ${tabId}`);
  restoring.add(tabId);
  try {
    await restoreTab(tabId);
    console.info(`[lto] auto-restore done ${tabId}`);
  } catch (err) {
    console.warn(`[lto] auto-restore failed for tab ${tabId}:`, err);
  } finally {
    restoring.delete(tabId);
  }
}

// --- Wiring -------------------------------------------------------------------

chrome.tabs.onActivated.addListener((info) => {
  void autoRestoreOnActivation(info.tabId);
});

chrome.runtime.onInstalled.addListener(() => {
  void chrome.alarms.create(CHECK_ALARM_NAME, { periodInMinutes: CHECK_PERIOD_MIN });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === CHECK_ALARM_NAME) void sweepInactiveTabs();
});

chrome.idle.onStateChanged.addListener((s) => {
  if (s === "idle" || s === "locked") void sweepInactiveTabs();
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const type = (msg as { type?: string }).type;
  if (type === "LTO_FREEZE_TAB") {
    freezeTab((msg as { tabId: number }).tabId)
      .then((r) =>
        sendResponse({
          ok: true,
          rawBytes: r.rawBytes,
          compressedBytes: r.compressedBytes,
          rawSha256: r.rawSha256,
          timings: r.timings,
        }),
      )
      .catch((e: unknown) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  if (type === "LTO_RESTORE_TAB") {
    restoreTab((msg as { tabId: number }).tabId)
      .then((outcome) =>
        sendResponse({
          ok: true,
          hydration: outcome.hydration,
          decompressMs: outcome.decompressMs,
          totalMs: outcome.totalMs,
        }),
      )
      .catch((e: unknown) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  if (type === "LTO_DELETE_SNAPSHOT") {
    deleteTabSnapshot((msg as { tabId: number }).tabId)
      .then(() => sendResponse({ ok: true }))
      .catch((e: unknown) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  return false;
});
