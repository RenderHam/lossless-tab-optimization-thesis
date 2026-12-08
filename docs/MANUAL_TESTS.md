# Manual Test Guide — what the automated suite cannot do

> **TL;DR — read this first**
>
> - The automated suite (`bun run verify`) proves the *numbers*. This guide
>   covers what only a human can judge: does the feature work when *you* use
>   it, does it feel right, and does it survive a browser restart?
> - **Time needed:** about 45 minutes total. One test requires a 15-minute
>   coffee break (test 3).
> - **What you need:** the built extension loaded in Chrome, and the local
>   test pages (fixtures) served on your machine.
> - **When you finish:** fill in the results table at the bottom and send it
>   back — it gets recorded into `results/verification/` like any other run.

---

## Before you start (5 minutes)

**1. Build the extension.**

```sh
bun run build
```

**2. Load it into Chrome.**

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top-right toggle).
3. Click **Load unpacked** and choose the `dist/` folder of this repository.
4. Confirm the card says **Lossless Tab Optimization (Thesis Prototype)**
   with no error badges (a red "Errors" button means stop and report it).

**3. Serve the test pages.**

The tests use small local pages with a form and a long scrollable area, so
you do not depend on any real website. In a terminal, run:

```sh
cd tools/thesis-verify/fixtures
bun -e 'Bun.serve({ port: 8123, fetch: (r) => new Response(Bun.file(new URL(r.url).pathname.slice(1))) })'
```

Leave it running. Check it works: open <http://127.0.0.1:8123/form.html> —
you should see **"Form fixture"** with fields like Name, Nick, and Bio.
When you are done with all tests, press Ctrl+C in that terminal.

> **Note:** stop this little server before you run `bun run verify`, because
> the automated suite starts its own server on the same port (8123).

**4. Open the extension popup.**

Click the puzzle-piece icon in the Chrome toolbar, pin the extension, and
click it. You should see the heading **"Tab Freeze / Restore"**, a row for
every open tab with **Freeze** and **Restore** buttons, and a log area at
the bottom. Every action you click prints one line there — that log is your
scoreboard for the tests below.

---

## Test 1 — Freeze and restore by hand (5 min)

**Why:** the automated suite drives the extension through code. This proves
the buttons a real user clicks actually work.

1. Open <http://127.0.0.1:8123/form.html> in a new tab.
2. Open the popup, find that tab's row, click **Freeze**.
3. **Look at the tab strip:** the tab title should now show it is discarded
   (Chrome shows a "Discarded" or dimmed state), and the popup row label
   gains a **❄** mark.
4. In the popup log, expect a line like:
   `froze tab 12: 45231 → 8120 B in 41 ms`
   (your numbers will differ — the point is it ends in `ms`, not an error).
5. Click **Restore** on the same row.
6. Expect: `restored tab 12: full mode, 1480 nodes, 9 fields`, and the page
   is back on screen.

**Pass if:** both log lines appear without `freeze failed` / `restore failed`,
and the page comes back.

---

## Test 2 — The core promise: type, freeze, come back (5 min)

**Why:** this is the whole thesis in one test. You type into a form, the tab
is thrown away, and your typing must still be there afterwards.

1. Open <http://127.0.0.1:8123/form.html>.
2. In the **Nick** field (starts empty), type: `my secret draft`.
3. Scroll all the way **down** so the footer **"end of form page"** is
   visible. (The page has a long filler area on purpose.)
4. Open the popup → click **Freeze** on that tab. Wait for the discard.
5. Click the tab itself to come back to it — **do not touch the popup**.
6. **Check three things:**
   - **Nick** still says `my secret draft`.
   - You are back at the **bottom** of the page (footer visible), not the top.
   - The page looks **normal** — no duplicated headings, no doubled form
     labels, nothing rendered twice.

**Pass if:** all three checks hold. **Fail if:** the field is empty, you are
back at the top, or any part of the page appears twice.

> This is exactly what the automated T02/T03/T04 tests measure objectively;
> you are confirming it by eye on a page you touched yourself.

---

## Test 3 — Automatic freeze while you are away (15 min break)

**Why:** the extension is supposed to work *without* you clicking anything.
It freezes a tab after **15 minutes** of inactivity (checked every 5
minutes, or as soon as your system goes idle).

1. Open <http://127.0.0.1:8123/form.html> in one tab.
2. Type something into **Nick** (so you can verify it later), then **switch
   to a different tab** and leave Chrome open.
3. **Do not click, scroll, or type in that fixture tab again.**
4. Go get coffee for **15–20 minutes**.
5. Come back and look at the tab strip (or open the popup): the fixture tab
   should now be discarded (❄ / "Discarded").
6. Click it, and confirm your Nick text is still there (auto-restore runs
   the moment you click — see test 4).

**Pass if:** the tab froze on its own within ~20 minutes and your text
survived. **Fail if:** it is still alive after 20 minutes of genuine
inactivity.

> **While you wait — two rules the extension follows on purpose:**
> - A tab you are **listening to** (audible), **pinned**, or currently
>   **active** is never auto-frozen. If you want to see this: pin a second
>   fixture tab before you leave — after 20 minutes the ordinary tab is
>   frozen but the pinned one is not.
> - `chrome://` pages (like the extensions page itself) are never touched.

---

## Test 4 — Auto-restore needs no popup (2 min)

**Why:** proves the "lazy restore" claim — you just click the tab and
everything is back, no buttons pressed.

1. Make sure a tab is frozen (from tests 1–3).
2. Click that tab in the tab strip. That's the entire test.
3. Watch the log if the popup is open, or check `chrome://extensions` →
   **Service Worker** → **Console** for lines:
   `[lto] auto-restore start …` then `[lto] auto-restore done …`.

**Pass if:** the page becomes usable immediately after the click, with form
and scroll intact.

---

## Test 5 — The error path: "freeze it first" (2 min)

**Why:** a thesis must show failure cases handled gracefully, not just
success. This is the message the automated suite also triggers (T01's error
record), reproduced by hand.

1. Open a tab you have **never** frozen — for example
   <http://127.0.0.1:8123/light.html>.
2. Open the popup and click **Restore** on that tab's row.
3. Expect the log line:
   `restore failed: no snapshot for tab … ; freeze it first`

**Pass if:** you get that clear message (wording may vary slightly), the
popup does not freeze or crash, and the page is unaffected.

---

## Test 6 — Survives a full browser restart (5 min)

**Why:** snapshots live on disk (IndexedDB), not in memory. If closing
Chrome lost them, the feature would be useless in real life.

1. Open <http://127.0.0.1:8123/form.html>, type `restart survivor` into
   **Nick**, scroll down a bit.
2. **Freeze** it from the popup.
3. **Quit Chrome entirely** — close every window (check the taskbar /
   tray; on Linux also make sure no background Chrome process lingers).
4. Reopen Chrome and restore your session (or reopen the same URL — the
   extension matches saved snapshots by URL, so this works even though tab
   numbers change after a restart).
5. Click the tab. Expect `restart survivor` still in **Nick**, at the same
   scroll position.

**Pass if:** the text and scroll position survived closing the browser.
**Fail if:** the tab comes back empty or the log says `no snapshot`.

---

## Test 7 — Ten-tab feel test (5 min)

**Why:** the automated benchmark measures memory for 50 tabs; this checks
the *human* side — does the browser stay responsive when many tabs are
frozen and restored?

1. Open **ten** tabs of <http://127.0.0.1:8123/heavy.html> (open the first,
   then Ctrl+T / Ctrl+V ten times — it is fast).
2. Freeze all ten from the popup, one after another. Note how the browser
   feels **while** freezing (it should stay usable; brief hiccups are OK).
3. Open Chrome's own **Task Manager** (Shift+Esc). Find the row for one of
   those tabs *before* freezing it and note its memory; freeze it and watch
   the row shrink or disappear.
4. Restore three of the ten tabs in a row. Click around in each.

**Pass if:** Chrome stays responsive throughout, frozen tabs visibly drop
in Task Manager, and restored tabs work normally.

> **Cross-OS rule:** if you run this on Windows you will see *Working Set*
> numbers; on Linux, *private memory*. Never compare the two — record which
> OS you used (the results table below asks for it).

---

## Results — fill this in and send it back

Copy this table, fill every row, and paste it into your message. It becomes
the `report.md` of a recorded run.

| # | Test | Pass / Fail | What you saw (one line) |
|---|------|-------------|-------------------------|
| 1 | Freeze/restore by hand | | |
| 2 | Type → freeze → come back | | |
| 3 | Auto-freeze after 15 min | | |
| 4 | Auto-restore on click | | |
| 5 | "freeze it first" error | | |
| 6 | Browser restart survival | | |
| 7 | Ten-tab feel test | | |

**Environment (fill in once):**

- Date:
- OS: (Windows 10 / Arch Linux — which machine did you use?)
- Chrome version: (`chrome://version` → Version)
- Extension built from commit: (`git rev-parse --short HEAD`)

**Anything unexpected?** Describe it below — failures stay in the record
too; they are data, not embarrassments.

- Notes:

---

*Once you send this back, the results are written to
`results/verification/<run-id>/` (JSON + report) and published through the
normal pull-request flow — never pushed straight to main.*
