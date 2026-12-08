#!/usr/bin/env bun
/**
 * Cross-platform task runner for the thesis project.
 *
 * Every OS-specific launcher (scripts/bootstrap.sh / .ps1 / .cmd) ends up
 * here, so the actual commands only exist once. Run with:
 *
 *   bun scripts/cli.ts <command> [args...]
 *   bun run <script>          (package.json delegates here)
 */

import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  extractChapterSvgFigures, generateBenchmarkFigures,
  generateVerificationFigures, publishThesisFigures,
} from "../tools/thesis-verify/figures.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

const COMMANDS = [
  "setup", "dev", "test", "typecheck", "build", "preview",
  "verify", "bench", "figures", "report", "summary", "publish-results", "doctor", "help",
] as const;

type Command = (typeof COMMANDS)[number];

function run(bin: string, args: string[] = [], cwd: string = ROOT): number {
  const result = spawnSync(bin, args, {
    cwd,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.error) {
    console.error(`Could not run ${bin}: ${result.error.message}`);
    return 127;
  }
  return result.status ?? 1;
}

function runStream(bin: string, args: string[] = [], cwd: string = ROOT): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(bin, args, {
      cwd,
      stdio: "inherit",
      shell: process.platform === "win32",
    });
    child.on("error", (error) => {
      console.error(`Could not run ${bin}: ${error.message}`);
      resolve(127);
    });
    child.on("close", (code) => resolve(code ?? 1));
  });
}

function chromeCandidates(): string[] {
  if (process.platform === "win32") {
    const roots = [
      process.env["PROGRAMFILES"],
      process.env["PROGRAMFILES(X86)"],
      join(homedir(), "AppData", "Local"),
    ].filter(Boolean) as string[];
    const suffixes = [
      join("Google", "Chrome Dev", "Application", "chrome.exe"),
      join("Google", "Chrome", "Application", "chrome.exe"),
      join("Google", "Chrome SxS", "Application", "chrome.exe"),
      join("Microsoft", "Edge", "Application", "msedge.exe"),
    ];
    const paths = roots.flatMap((root) => suffixes.map((s) => join(root, s)));
    return paths.concat([
      "C:\\Program Files\\Google\\Chrome Dev\\Application\\chrome.exe",
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    ]);
  }
  return [
    "google-chrome-unstable", "google-chrome", "google-chrome-stable",
    "chromium", "chromium-browser", "microsoft-edge",
  ];
}

function findChrome(): { path: string; how: string } | null {
  for (const candidate of chromeCandidates()) {
    if (candidate.includes("/") || candidate.includes("\\")) {
      if (existsSync(candidate)) return { path: candidate, how: "known install location" };
    } else {
      const found = Bun.which(candidate);
      if (found) return { path: found, how: "PATH" };
    }
  }
  return null;
}

function diskFree(): string {
  if (process.platform === "win32") {
    const out = spawnSync("powershell.exe", [
      "-NoProfile", "-Command",
      "(Get-PSDrive -Name C).Free / 1GB",
    ], { encoding: "utf8" });
    return out.status === 0 ? `${out.stdout.trim()} GiB free on C:` : "unknown";
  }
  const out = spawnSync("df", ["-h", ROOT], { encoding: "utf8" });
  if (out.status !== 0) return "unknown";
  return out.stdout.trim().split("\n").slice(-1)[0]?.split(/\s+/).slice(3).join(" ") ?? "unknown";
}

function doctor(): void {
  console.log("Project doctor");
  console.log(`  OS:            ${process.platform} ${process.arch}`);
  console.log(`  Bun:           ${Bun.version} (${process.execPath})`);
  const chrome = findChrome();
  if (chrome) {
    console.log(`  Chrome/Edge:   ${chrome.path} (${chrome.how})`);
  } else {
    console.log("  Chrome/Edge:   NOT FOUND");
    console.log("    Install Google Chrome 160+ (dev channel recommended) or Edge.");
    console.log("    Windows: install Chrome Dev, then check");
    console.log("      C:\\Program Files\\Google\\Chrome Dev\\Application\\chrome.exe");
    console.log("    Or run: winget install Google.ChromeDev");
    console.log("    macOS:   brew install --cask google-chrome");
    console.log("    Linux:   https://www.google.com/chrome/ (or your package manager)");
    console.log("    Then re-run this command, or pass --chrome <path>. A real browser is required.");
  }
  console.log(`  Dependencies:  ${existsSync(join(ROOT, "node_modules")) ? "installed" : "missing — run 'bun install'"}`);
  console.log(`  Disk:          ${diskFree()}`);
  console.log("  Memory:        PSS via /proc on Linux; Working Set via PowerShell/CIM on Windows");
  console.log("  Note:          Windows and Linux memory numbers are not comparable.");
}

function help(): void {
  console.log(`Usage: bun scripts/cli.ts <command> [args...]\n`);
  console.log("Commands:");
  console.log("  setup       Install project dependencies with Bun, then run doctor");
  console.log("  dev         Start the Vite dev server");
  console.log("  test        Run all *.test.mjs / *.test.ts tests with Bun");
  console.log("  typecheck   Run the TypeScript compiler in check-only mode");
  console.log("  build       Typecheck, then build dist/");
  console.log("  preview     Preview the built extension");
  console.log("  verify      Run the recorded T01–T10 verification suite (needs Chrome):");
  console.log("              bun run verify -- [--linux [tests] | --windows [tests]] [--tests ...] [--run id]");
  console.log("              (--linux/--windows assert the OS matches; wrong OS aborts before recording)");
  console.log("  bench       Plain Chrome vs extension benchmark (idle + freeze benefit):");
  console.log("              bun run bench -- [--linux | --windows] [--run id]");
  console.log("  figures     Regenerate figures for a run, optionally publish to Chapter 4:");
  console.log("              bun run figures -- --run <id> [--kind verification|benchmark] [--publish]");
  console.log("              bun run figures -- --extract   # turn inline SVG blocks into image files");
  console.log("  report      Regenerate a run report: report --run <run-id>");
  console.log("  summary     Regenerate results/verification/SUMMARY.md");
  console.log("  publish-results  Publish one run as a branch for PR review:");
  console.log("             bun run publish-results -- --run <run-id> [--kind verification|benchmark] [--dry-run]");
  console.log("  doctor      Show detected OS, Bun, Chrome and disk information");
  console.log("  help        Show this message\n");
  console.log("OS launchers: scripts/bootstrap.sh (Linux/macOS),");
  console.log("              scripts/bootstrap.ps1 / .cmd (Windows)");
}

function parseArgs(argv: string[]): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    const [key, inline] = arg.slice(2).split("=", 2);
    if (inline !== undefined) { out[key] = inline; continue; }
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith("--")) { out[key] = next; i++; }
    else out[key] = true;
  }
  return out;
}

interface GitResult { status: number | null; stdout: string; stderr: string }

function git(args: string[]): GitResult {
  const result = spawnSync("git", args, {
    cwd: ROOT,
    encoding: "utf8",
    shell: false,
  });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

/**
 * Publish one recorded run as its own branch + PR. Only the run directory and
 * the regenerated SUMMARY.md are staged, so local experiments never leak
 * into a result PR.
 */
function publishResults(runId: string, dryRun: boolean, requestedKind?: string): number {
  if (!runId || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(runId)) {
    console.error(`Invalid run id: ${runId || "(missing)"}. Use --run <run-id>.`);
    return 2;
  }

  const verificationRel = `results/verification/${runId}`;
  const benchmarkRel = `results/benchmark/${runId}`;
  const verificationComplete = existsSync(join(ROOT, verificationRel, "env.json")) &&
    existsSync(join(ROOT, verificationRel, "report.md"));
  const benchmarkComplete = existsSync(join(ROOT, benchmarkRel, "env.json")) &&
    existsSync(join(ROOT, benchmarkRel, "summary.json"));

  let kind = requestedKind;
  if (kind !== "verification" && kind !== "benchmark") {
    if (verificationComplete && !benchmarkComplete) kind = "verification";
    else if (benchmarkComplete && !verificationComplete) kind = "benchmark";
    else {
      console.error("Could not determine run type. Use --kind verification|benchmark.");
      return 1;
    }
  }
  const runRel = kind === "benchmark" ? benchmarkRel : verificationRel;
  const runDir = join(ROOT, runRel);
  const summaryRel = "results/verification/SUMMARY.md";
  const extraFiles = kind === "verification" ? [summaryRel] : [];

  if (kind === "verification" ? !verificationComplete : !benchmarkComplete) {
    console.error(`No complete ${kind} run at ${runRel}. Run 'bun run ${kind === "benchmark" ? "bench" : "verify"}' first.`);
    return 1;
  }

  const head = git(["rev-parse", "HEAD"]);
  const remote = git(["rev-parse", "origin/main"]);
  if (head.status !== 0 || remote.status !== 0) {
    console.error("Could not resolve HEAD or origin/main. Is this a git clone with an origin remote?");
    return 1;
  }
  if (head.stdout.trim() !== remote.stdout.trim()) {
    console.error("Local HEAD differs from origin/main. Run 'git pull --ff-only origin main' first.");
    return 1;
  }

  const status = git(["status", "--porcelain"]);
  // Porcelain format is XY + space + path. Do not trim: " M path" would lose
  // the leading space and slice(3) would cut the first character of the path.
  const unexpected = status.stdout.split("\n").filter((line) => line.length > 3)
    .filter((line) => {
      const path = line.slice(3).replace(/^"|"$/g, "");
      return !extraFiles.includes(path) && !path.startsWith(`${runRel}/`);
    });
  if (unexpected.length) {
    console.error("Unrelated local changes found; commit or stash them before publishing:");
    for (const line of unexpected.slice(0, 10)) console.error(`  ${line}`);
    return 1;
  }

  const machine = hostname().replace(/[^a-zA-Z0-9-]/g, "-").replace(/^-+|-+$/g, "").toLowerCase() || "machine";
  const branch = kind === "benchmark"
    ? `bench/${machine}-${runId}`
    : `results/${machine}-${runId}`;
  const message = `Record ${kind} run ${runId} on ${machine}`;
  console.log(`Branch:  ${branch}`);
  console.log(`Message: ${message}`);
  console.log(`Files:   ${runRel}/${extraFiles.length ? `, ${extraFiles.join(", ")}` : ""}`);
  if (dryRun) {
    console.log("Dry run — no branch, commit or push was created.");
    return 0;
  }

  if (kind === "verification") {
    // Regenerate the index so the PR includes this run in the cross-run table.
    const summaryStatus = run("bun", ["tools/thesis-verify/verify.ts", "summary"]);
    if (summaryStatus !== 0) return summaryStatus;
  }

  const steps: [string, string[]][] = [
    ["checkout", ["checkout", "-b", branch]],
    ["add", ["add", "--", runRel, ...extraFiles]],
    ["commit", ["commit", "-m", message]],
    ["push", ["push", "-u", "origin", branch]],
  ];
  for (const [name, args] of steps) {
    const result = git(args);
    if (result.status !== 0) {
      console.error(`git ${name} failed: ${result.stderr.trim() || result.stdout.trim()}`);
      return result.status ?? 1;
    }
  }
  console.log(`Pushed ${branch}. Open a PR to main for review.`);
  return 0;
}

/** The verification harness is TypeScript after the Bun migration. */
function verifyArgs(args: string[]): string[] {
  if (!args.length) return ["run", "--tests", "all"];
  // Allow both `bun run verify -- --tests T09` and
  // `bun run verify -- run --tests T09`.
  return args[0].startsWith("--") ? ["run", ...args] : args;
}

async function main(): Promise<number> {
  const [raw, ...rest] = process.argv.slice(2);
  const command = (raw ?? "help") as Command;
  if (!COMMANDS.includes(command)) {
    console.error(`Unknown command: ${command}. Run 'bun scripts/cli.ts help'.`);
    return 2;
  }

  switch (command) {
    case "help":
      help();
      return 0;
    case "doctor":
      doctor();
      return 0;
    case "setup":
      console.log("Installing dependencies with Bun...");
      return run("bun", ["install"]) || (doctor(), 0);
    case "dev":
      return runStream("bunx", ["vite"]);
    case "test":
      return run("bun", ["test", ...rest]);
    case "typecheck": {
      const status = run("bunx", ["tsc", "--noEmit"]);
      return status !== 0 ? status : run("bunx", ["tsc", "-p", "tools/tsconfig.json"]);
    }
    case "build": {
      const status = run("bunx", ["tsc", "--noEmit"]);
      return status !== 0 ? status : run("bunx", ["vite", "build"]);
    }
    case "preview":
      return runStream("bunx", ["vite", "preview", ...rest]);
    case "verify": {
      const harness = join(ROOT, "tools", "thesis-verify", "verify.ts");
      if (!existsSync(harness)) {
        console.error("TypeScript verification harness is missing.");
        return 1;
      }
      return run("bun", [harness, ...verifyArgs(rest)]);
    }
    case "bench": {
      const harness = join(ROOT, "tools", "thesis-verify", "bench.ts");
      if (!existsSync(harness)) {
        console.error("Benchmark tool is missing.");
        return 1;
      }
      return run("bun", [harness, "run", ...rest]);
    }
    case "figures": {
      const opts = parseArgs(rest);
      if (opts.extract) {
        try {
          const files = extractChapterSvgFigures(
            join(ROOT, "docs", "chapter2-chapter3-thesis.md"));
          console.log(`Extracted ${files.length} SVG figure(s) into docs/figures/`);
          return 0;
        } catch (error) {
          console.error(`Figure extraction failed: ${error}`);
          return 1;
        }
      }
      const runId = String(opts.run ?? "");
      if (!runId || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(runId)) {
        console.error("Use --run <run-id>.");
        return 2;
      }
      const verificationDir = join(ROOT, "results", "verification", runId);
      const benchmarkDir = join(ROOT, "results", "benchmark", runId);
      const verification = existsSync(join(verificationDir, "env.json"));
      const benchmark = existsSync(join(benchmarkDir, "env.json"));
      const requested = opts.kind ? String(opts.kind) : "";
      let kind: "verification" | "benchmark";
      if (requested === "verification" || requested === "benchmark") kind = requested;
      else if (verification && !benchmark) kind = "verification";
      else if (benchmark && !verification) kind = "benchmark";
      else {
        console.error("Could not determine run type. Use --kind verification|benchmark.");
        return 1;
      }
      const runDir = kind === "benchmark" ? benchmarkDir : verificationDir;
      if (!existsSync(runDir)) {
        console.error(`No such run: ${runDir}`);
        return 1;
      }
      let files: string[];
      try {
        files = kind === "benchmark"
          ? generateBenchmarkFigures(runDir)
          : await generateVerificationFigures(runDir, join(ROOT, "results", "verification"));
      } catch (error) {
        console.error(`Figure generation failed: ${error}`);
        return 1;
      }
      console.log(`Generated ${files.length} figure file(s) in ${join(runDir, "figures")}`);
      if (opts.publish) {
        try {
          // Results figures live in Chapter 4 (docs/chapter4.md); the SVG file
          // names stay figure3-* (see FIGURE_DISPLAY in figures.ts).
          const published = publishThesisFigures(runDir, kind,
            join(ROOT, "docs", "chapter4.md"));
          console.log(`Published to thesis: ${published.map((p) => p.replace(ROOT, "")).join(", ")}`);
        } catch (error) {
          console.error(`Publish to thesis failed: ${error}`);
          return 1;
        }
      }
      return 0;
    }
    case "publish-results": {
      const opts = parseArgs(rest);
      return publishResults(String(opts.run ?? ""), !!opts["dry-run"],
        opts.kind ? String(opts.kind) : undefined);
    }
    case "report":
    case "summary": {
      const harness = join(ROOT, "tools", "thesis-verify", "verify.ts");
      if (!existsSync(harness)) {
        console.error("TypeScript verification harness is missing.");
        return 1;
      }
      return run("bun", [harness, command, ...rest]);
    }
  }
}

process.exit(await main());
