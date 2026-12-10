// Performance numbers every cleanup and speed-up is measured against.
//
//   bun run perf                         measure, print, compare with the baseline in docs/perf-baseline.md
//   bun run perf --record "<label>"      measure and add the run to docs/perf-baseline.md
//   bun run perf --only web,api,runner,tests   measure a subset (default: all)
//   bun run perf --runner-seconds 60     how long the runner is watched while idle
//   bun run perf --skip-build            reuse the last web build
//
// What it measures:
//   web      client JS after `bun run build:web`: total size, and the workspace route's first chunk
//            (the [org] layout node with its static imports)
//   api      API boot time (migrations included, PGlite in memory) and RSS once idle
//   runner   `yard start` in its own process, connected and idle: RSS, and CPU used over the window
//   tests    wall time of each app's `bun test` (capped, see TEST_CAP_S)

import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const DOC = join(ROOT, "docs/perf-baseline.md");
const TEST_CAP_S = 600;
const APPS = ["apps/api", "apps/web", "apps/server", "packages/shared", "packages/monitors"];

export type Metrics = Record<string, number | null>;

interface Run {
	label: string;
	date: string;
	commit: string;
	metrics: Metrics;
}

// ---- probes (run in a child process so each starts from a clean heap) ----

async function probeApi(): Promise<Metrics> {
	const { bootApi } = await import("../apps/api/src/index.ts");
	const { createDb } = await import("../apps/api/src/db/client.ts");
	const { loadEnv } = await import("../apps/api/src/env.ts");
	const { mkdtempSync } = await import("node:fs");
	const { tmpdir } = await import("node:os");
	// A throwaway master key outside the repo, so the probe never leaves a secret in the working tree.
	const keyPath = join(mkdtempSync(join(tmpdir(), "yard-perf-api-")), "master.key");
	const t0 = performance.now();
	const dbHandle = await createDb("pglite://memory");
	const api = await bootApi({ port: 0, dbHandle, env: loadEnv({ NODE_ENV: "development", MASTER_KEY_PATH: keyPath }) });
	const bootMs = performance.now() - t0;
	await Bun.sleep(5000);
	Bun.gc(true);
	const rss = process.memoryUsage().rss;
	await api.stop();
	return { api_boot_ms: Math.round(bootMs), api_idle_rss_mb: mb(rss) };
}

async function probeRunner(seconds: number): Promise<Metrics> {
	const { bootStack } = await import("../apps/server/src/testing/stack.ts");
	const { mkdtempSync } = await import("node:fs");
	const { tmpdir } = await import("node:os");
	const stack = await bootStack();
	const owner = await stack.signUp("perf@example.com", "Perf");
	const orgId = (await owner.json<{ id: string }>("/v1/orgs", { json: { name: "Perf" } })).id;
	const created = await owner.json<{ token: string }>(`/v1/orgs/${orgId}/runners`, { json: { name: "perf" } });
	// The runner as it really runs: its own process, default timings, the process driver.
	const child = Bun.spawn(["bun", join(ROOT, "apps/server/src/cli.ts"), "start"], {
		cwd: ROOT,
		stdout: "ignore",
		stderr: "ignore",
		env: {
			...process.env,
			YARD_SERVER: stack.url,
			RUNNER_TOKEN: created.token,
			RUNNER_DATA_DIR: mkdtempSync(join(tmpdir(), "yard-perf-runner-")),
			RUNNER_DRIVER: "process",
			RUNNER_UNSAFE_NO_ISOLATION: "1",
			RUNNER_POSIX_MODE: "off",
		},
	});
	await Bun.sleep(10_000);
	const ticks = () => {
		const f = readFileSync(`/proc/${child.pid}/stat`, "utf8").split(") ")[1]!.split(" ");
		return Number(f[11]) + Number(f[12]); // utime + stime, in 1/100 s
	};
	const t0 = ticks();
	await Bun.sleep(seconds * 1000);
	const cpu = (ticks() - t0) / 100 / seconds;
	const rssKb = Number(readFileSync(`/proc/${child.pid}/status`, "utf8").match(/VmRSS:\s+(\d+)/)?.[1] ?? 0);
	child.kill();
	await child.exited;
	await stack.stop();
	return { runner_idle_rss_mb: Math.round(rssKb / 102.4) / 10, runner_idle_cpu_pct: Math.round(cpu * 1000) / 10 };
}

// ---- measurements in this process ----

function mb(bytes: number): number {
	return Math.round((bytes / 1024 / 1024) * 10) / 10;
}

function kb(bytes: number): number {
	return Math.round(bytes / 1024);
}

function sh(cmd: string[], cwd = ROOT, timeoutMs?: number): { ok: boolean; out: string; ms: number } {
	const t0 = performance.now();
	const r = Bun.spawnSync(cmd, { cwd, stdout: "pipe", stderr: "pipe", timeout: timeoutMs, env: { ...process.env, FORCE_COLOR: "0" } });
	return { ok: r.exitCode === 0, out: r.stdout.toString() + r.stderr.toString(), ms: performance.now() - t0 };
}

function walk(dir: string): string[] {
	if (!existsSync(dir)) return [];
	return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
}

function measureWeb(skipBuild: boolean): Metrics {
	if (!skipBuild) {
		const r = sh(["bun", "run", "build:web"]);
		if (!r.ok) throw new Error(`build:web failed:\n${r.out.slice(-2000)}`);
	}
	const client = join(ROOT, "apps/web/.svelte-kit/output/client");
	const js = walk(join(client, "_app")).filter((f) => f.endsWith(".js"));
	const total = js.reduce((s, f) => s + statSync(f).size, 0);
	const manifest = JSON.parse(readFileSync(join(client, ".vite/manifest.json"), "utf8")) as Record<string, { file: string; imports?: string[] }>;
	// The manifest names route nodes by number; the generated node file says which route file it loads.
	const nodes = join(ROOT, "apps/web/.svelte-kit/generated/build/client-optimized/nodes");
	const node = walk(nodes).find((f) => readFileSync(f, "utf8").includes("(app)/[org]/+layout.svelte"));
	const key = node && Object.keys(manifest).find((k) => k.endsWith(`client-optimized/nodes/${node.split("/").pop()}`));
	let first: number | null = null;
	if (key) {
		// The route's own node plus every chunk it imports statically: what the browser loads before it draws.
		const seen = new Set<string>();
		const visit = (k: string) => {
			if (seen.has(k) || !manifest[k]) return;
			seen.add(k);
			for (const i of manifest[k]!.imports ?? []) visit(i);
		};
		visit(key);
		first = [...seen].reduce((s, k) => s + statSync(join(client, manifest[k]!.file)).size, 0);
	}
	return { web_js_total_kb: kb(total), web_workspace_first_kb: first === null ? null : kb(first) };
}

function measureTests(): Metrics {
	const out: Metrics = {};
	for (const app of APPS) {
		const r = sh(["bun", "run", "test"], join(ROOT, app), TEST_CAP_S * 1000);
		const name = `test_${app.split("/")[1]}_s`;
		out[name] = r.ms >= TEST_CAP_S * 1000 - 500 ? null : Math.round(r.ms / 100) / 10;
		if (!r.ok && out[name] !== null) console.error(`${app}: bun test failed (time still recorded)`);
	}
	return out;
}

function probe(kind: string, seconds: number): Metrics {
	const r = sh(["bun", "run", import.meta.path, "--probe", kind, "--runner-seconds", String(seconds)], ROOT, (seconds + 180) * 1000);
	const line = r.out.split("\n").find((l) => l.startsWith("PERF "));
	if (!line) throw new Error(`${kind} probe failed:\n${r.out.slice(-3000)}`);
	return JSON.parse(line.slice(5));
}

// ---- the document ----

const LABELS: Record<string, string> = {
	web_js_total_kb: "Client JS, total (KB)",
	web_workspace_first_kb: "Workspace route, first JS (KB)",
	api_boot_ms: "API boot (ms)",
	api_idle_rss_mb: "API idle RSS (MB)",
	runner_idle_rss_mb: "Runner idle RSS (MB)",
	runner_idle_cpu_pct: "Runner idle CPU (% of one core)",
	test_api_s: "`bun test` api (s)",
	test_web_s: "`bun test` web (s)",
	test_runner_s: "`bun test` runner (s)",
	test_shared_s: "`bun test` shared (s)",
	test_monitors_s: "`bun test` monitors (s)",
};

/** A metric for display: a missing test time means it hit the cap; any other missing value was not measured. */
function show(key: string, v: number | null | undefined): string {
	if (typeof v === "number") return String(v);
	return key.startsWith("test_") ? `> ${TEST_CAP_S} s` : "n/a";
}

export function readRuns(text: string): Run[] {
	const m = text.match(/<!-- perf-runs\n([\s\S]*?)\n-->/);
	return m ? JSON.parse(m[1]!) : [];
}

/** What is written by hand after the runs (notes per change, what a run could not measure): kept as it is. */
export function readNotes(text: string): string {
	const end = text.match(/<!-- perf-runs\n[\s\S]*?\n-->\n/);
	return end ? text.slice(end.index! + end[0].length) : "";
}

export function renderDoc(runs: Run[], notes = ""): string {
	const keys = Object.keys(LABELS).filter((k) => runs.some((r) => k in r.metrics));
	const head = `| Metric | ${runs.map((r) => `${r.label}<br>${r.date} \`${r.commit}\``).join(" | ")} |`;
	const sep = `| --- | ${runs.map(() => "---:").join(" | ")} |`;
	const rows = keys.map((k) => `| ${LABELS[k]} | ${runs.map((r) => (k in r.metrics ? show(k, r.metrics[k]) : "")).join(" | ")} |`);
	return `# Performance baseline

Written by \`bun run perf --record "<label>"\` ([scripts/perf.ts](../scripts/perf.ts)); do not edit the table by hand.
Every speed-up compares against the first column. Numbers are from the box the run names; compare runs on the same
machine only.

- **Client JS**: everything under \`_app\` after \`bun run build:web\`; the workspace route's first JS is the
  \`[org]\` layout node with its static imports.
- **API boot**: \`bootApi\` with PGlite in memory, migrations included; RSS after 5 s idle.
- **Runner idle**: \`yard start\` in its own process (process driver, default timings), connected to an API and
  idle for the window: its RSS at the end and the CPU it used over the window.
- **Tests**: wall time of \`bun run test\` in each app; \`> ${TEST_CAP_S} s\` means it was stopped there.

${head}
${sep}
${rows.join("\n")}

<!-- perf-runs
${JSON.stringify(runs, null, 1)}
-->
${notes}`;
}

function arg(name: string): string | undefined {
	const i = process.argv.indexOf(name);
	return i >= 0 ? process.argv[i + 1] : undefined;
}

if (import.meta.main) {
	const seconds = Number(arg("--runner-seconds") ?? 60);
	const kind = arg("--probe");
	if (kind) {
		const metrics = kind === "api" ? await probeApi() : await probeRunner(seconds);
		console.log(`PERF ${JSON.stringify(metrics)}`);
		process.exit(0);
	}
	const only = new Set((arg("--only") ?? "web,api,runner,tests").split(","));
	const metrics: Metrics = {};
	if (only.has("web")) Object.assign(metrics, measureWeb(process.argv.includes("--skip-build")));
	if (only.has("api")) Object.assign(metrics, probe("api", seconds));
	if (only.has("runner")) Object.assign(metrics, probe("runner", seconds));
	if (only.has("tests")) Object.assign(metrics, measureTests());

	const doc = existsSync(DOC) ? readFileSync(DOC, "utf8") : "";
	const runs = readRuns(doc);
	const base = runs[0]?.metrics ?? {};
	for (const [k, v] of Object.entries(metrics)) {
		const b = base[k];
		const diff = typeof v === "number" && typeof b === "number" ? ` (baseline ${b}, ${v - b >= 0 ? "+" : ""}${Math.round((v - b) * 10) / 10})` : "";
		console.log(`${(LABELS[k] ?? k).padEnd(34)} ${show(k, v)}${diff}`);
	}
	const label = arg("--record");
	if (label) {
		const commit = sh(["git", "rev-parse", "--short", "HEAD"]).out.trim();
		runs.push({ label, date: new Date().toISOString().slice(0, 10), commit, metrics });
		writeFileSync(DOC, renderDoc(runs, readNotes(doc)));
		console.log(`recorded "${label}" in docs/perf-baseline.md`);
	}
}
