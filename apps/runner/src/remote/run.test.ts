/**
 * Remote runs on the runner (docs/runner.md → Remote runs): output from another runner is written into a project only
 * through the path jail (regular files, no `..`, nothing through a symlink), a run's box sees no workspace and no
 * Docker socket, and a run streams its log, returns `$YARD_OUT`, stops at its time limit and leaves nothing behind.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { RemoteRunParams, RemoteRunStatus } from "@yard/shared/protocol";
import { tempDir } from "@yard/shared/testing";
import type { BoxDriver, BoxSpec, ExecHandle, ExecOptions } from "../box/driver.ts";
import { buildRunArgs } from "../box/docker.ts";
import { safeWrite } from "../fs/safe.ts";
import { readTar } from "../hosting/preflight.ts";
import { approvalLine, artifactFiles, isInternalWorkspace, listTree, REMOTE_RUNS_WORKSPACE, RemoteRunner, screenshotName, unpackArtifacts } from "./run.ts";

const scratch = tempDir("yard-remote-");

/** A ustar archive by hand, so it can hold what `tar` would refuse to write (`../`, a file under a symlink). */
function tar(entries: { name: string; data?: string; type?: "0" | "2" | "5"; link?: string }[]): Uint8Array {
	const blocks: Uint8Array[] = [];
	const enc = new TextEncoder();
	for (const e of entries) {
		const data = enc.encode(e.data ?? "");
		const h = new Uint8Array(512);
		const put = (s: string, at: number, len: number) => h.set(enc.encode(s).subarray(0, len), at);
		const oct = (n: number, at: number, len: number) => put(`${n.toString(8).padStart(len - 1, "0")}\0`, at, len);
		put(e.name, 0, 100);
		oct(0o644, 100, 8);
		oct(0, 108, 8);
		oct(0, 116, 8);
		oct(e.type === "0" || !e.type ? data.length : 0, 124, 12);
		oct(0, 136, 12);
		put("        ", 148, 8);
		put(e.type ?? "0", 156, 1);
		if (e.link) put(e.link, 157, 100);
		put("ustar\x0000", 257, 8);
		let sum = 0;
		for (const b of h) sum += b;
		put(`${sum.toString(8).padStart(6, "0")}\0 `, 148, 8);
		blocks.push(h);
		if (data.length && (e.type ?? "0") === "0") {
			const padded = new Uint8Array(Math.ceil(data.length / 512) * 512);
			padded.set(data);
			blocks.push(padded);
		}
	}
	blocks.push(new Uint8Array(1024));
	const out = new Uint8Array(blocks.reduce((n, b) => n + b.length, 0));
	let at = 0;
	for (const b of blocks) {
		out.set(b, at);
		at += b.length;
	}
	return Bun.gzipSync(out);
}

const PNG = "\x89PNG fake";

describe("what output may write into a project", () => {
	const packed = tar([
		{ name: "shots/", type: "5" },
		{ name: "shots/home.png", data: PNG },
		{ name: "report.txt", data: "2 passed" },
		{ name: "../escape.txt", data: "outside" },
		{ name: "link", type: "2", link: "/etc" },
		{ name: "link/passwd", data: "through a link" },
		{ name: "dirlink", type: "2", link: "../../" },
	]);

	test("regular files only, by clean paths, never `..`, never under a symlink; too much output refuses all of it", () => {
		expect(artifactFiles(readTar(packed), 1 << 20).map((f) => f.path)).toEqual(["shots/home.png", "report.txt"]);
		expect(() => artifactFiles(readTar(tar([{ name: "big.bin", data: "x".repeat(2000) }])), 1000)).toThrow(/larger than/);
	});

	test("unpacking writes through the jail under .yard/remote/<run>/, and copies PNGs to the screenshots", async () => {
		const project = join(scratch, "project");
		mkdirSync(project);
		// A link the box planted where the output goes: the jail refuses to write through it.
		mkdirSync(join(project, ".yard"));
		symlinkSync("/tmp", join(project, ".yard", "screenshots"));
		const fetcher = (async () => new Response(packed)) as unknown as typeof fetch;
		await expect(unpackArtifacts({ runId: "rrn_abcd", url: "https://bucket.test/out", maxBytes: 1 << 20 }, (rel, data) => void safeWrite(project, rel, data), fetcher)).rejects.toThrow();
		rmSync(join(project, ".yard", "screenshots"));
		const result = await unpackArtifacts({ runId: "rrn_abcd", url: "https://bucket.test/out", maxBytes: 1 << 20 }, (rel, data) => void safeWrite(project, rel, data), fetcher);
		expect(result.files).toEqual([
			{ path: "shots/home.png", size: PNG.length + 2 },
			{ path: "report.txt", size: 8 },
		].map((f) => ({ ...f, size: readFileSync(join(project, ".yard/remote/rrn_abcd", f.path)).length })));
		expect(result.screenshots).toEqual([".yard/screenshots/remote-rrn_abcd-shots-home.png"]);
		expect(readFileSync(join(project, ".yard/remote/rrn_abcd/report.txt"), "utf8")).toBe("2 passed");
		expect(existsSync(join(scratch, "escape.txt"))).toBe(false);
		expect(existsSync(join(project, ".yard/remote/rrn_abcd/link"))).toBe(false);
		// Screenshot names are flat and safe.
		expect(screenshotName("rrn_1", "a b/../c.PNG")).toBe("remote-rrn_1-a-b-..-c.png");
	});
});

describe("the box a remote run uses", () => {
	const spec: BoxSpec = {
		id: `ws-${REMOTE_RUNS_WORKSPACE}`,
		kind: "workspace",
		workspaceId: REMOTE_RUNS_WORKSPACE,
		container: null,
		user: "yws-remote",
		group: "yorg-remote",
		uid: 62100,
		gid: 61100,
		home: "/var/lib/yard/home/yws-remote",
		workdir: "/var/lib/yard/home/yws-remote",
		runDir: "/var/lib/yard/run/ws-ws_remoteruns",
		gpu: false,
		env: {},
		limits: {},
	};
	// No capabilities, no Docker socket, and GPU or KVM only when asked: box/docker.test.ts checks that for every box.
	test("only its own home: no workspace's files", () => {
		const args = buildRunArgs(spec, "yard-box:latest");
		const mounts = args.flatMap((a, i) => (a === "-v" ? [args[i + 1]!.split(":")[0]!] : []));
		for (const m of mounts) expect(m.startsWith("/var/lib/yard/home/yws-remote") || m.startsWith("/var/lib/yard/run/ws-ws_remoteruns")).toBe(true);
	});

	test("its account is never listed as a workspace", () => {
		expect(isInternalWorkspace(REMOTE_RUNS_WORKSPACE)).toBe(true);
		expect(isInternalWorkspace("ws_agentlogin")).toBe(true);
		expect(isInternalWorkspace("ws_1")).toBe(false);
	});
});

/** Runs commands on this machine, as the process driver does. */
function localDriver(): BoxDriver {
	return {
		name: "process",
		toolsDir: "/opt/yard",
		runPath: (s) => s.runDir,
		memberDir: () => "",
		boxPath: (_s, p) => p,
		ensure: async () => {},
		exec(_spec: BoxSpec, argv: string[], options: ExecOptions = {}): ExecHandle {
			const proc = Bun.spawn(argv, { cwd: options.cwd, env: { PATH: process.env.PATH ?? "", HOME: scratch, ...options.env }, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
			return { stdout: proc.stdout, stderr: proc.stderr, exited: proc.exited, kill: () => proc.kill() };
		},
		stop: async () => {},
		remove: async () => {},
		running: async () => true,
		list: async () => [],
		memory: async () => null,
		setMemory: async () => false,
	};
}

describe("a run", () => {
	const home = join(scratch, "remote-home");
	mkdirSync(home, { recursive: true });
	const spec = { home } as BoxSpec;
	const uploads: Uint8Array[] = [];
	const fetcher = (async (url: URL | string, init?: RequestInit) => {
		if (init?.method === "PUT") {
			uploads.push(new Uint8Array(init.body as Buffer));
			return new Response(null, { status: 200 });
		}
		return new Response(tar([{ name: "README.md", data: "hello from the worktree" }, { name: "uncommitted.txt", data: "not committed yet" }]));
	}) as unknown as typeof fetch;

	function runner() {
		const logs: string[] = [];
		const done: RemoteRunStatus[] = [];
		const r = new RemoteRunner({
			driver: localDriver(),
			journalDir: join(scratch, "dispatch-journal"),
			box: async () => ({ spec, release: () => {} }),
			chown: () => {},
			emit: ((name: string, payload: { lines?: { text: string }[] } & RemoteRunStatus) => {
				if (name === "remote.log") logs.push(...payload.lines!.map((l) => l.text));
				else done.push(payload);
			}) as never,
			fetcher,
		});
		const finished = () => new Promise<RemoteRunStatus>((resolve) => {
			const tick = () => (done.length ? resolve(done[0]!) : setTimeout(tick, 20));
			tick();
		});
		return { r, logs, finished };
	}
	const params = (over: Partial<RemoteRunParams>): RemoteRunParams => ({
		runId: "rrn_test1",
		need: { desktop: true, why: "" },
		command: "true",
		timeoutMs: 60_000,
		sources: [{ repo: "atlas", url: "https://bucket.test/src", sha: "a".repeat(40) }],
		outputUrl: "https://bucket.test/out",
		maxOutputBytes: 1 << 20,
		probe: false,
		...over,
	});

	test("a dispatch retried after runner restart replays its result without executing again", async () => {
		const first = runner();
		first.r.start(params({ runId: "rrn_once", command: "true" }));
		const result = await first.finished();
		const next = runner();
		next.r.start(params({ runId: "rrn_once", command: "exit 99" }));
		expect(await next.finished()).toEqual(result);
		expect(next.r.active).toBe(0);
	});

	test("runs against the packed worktree, streams its log, returns $YARD_OUT and leaves nothing behind", async () => {
		const { r, logs, finished } = runner();
		r.start(params({ command: 'cat atlas/uncommitted.txt; echo shot > "$YARD_OUT/shot.png"; echo to-stderr >&2; exit 3' }));
		const status = await finished();
		expect(status).toMatchObject({ runId: "rrn_test1", state: "failed", exitCode: 3 });
		expect(status.outputBytes).toBeGreaterThan(0);
		expect(logs).toContain("not committed yet");
		expect(logs).toContain("to-stderr");
		expect(readTar(uploads.at(-1)!).filter((e) => e.type === "file").map((e) => e.path)).toEqual(["shot.png"]);
		expect(readdirSync(join(home, "runs"))).toEqual([]);
	});

	test("a passing command passes; no output uploads nothing", async () => {
		const { r, finished } = runner();
		const before = uploads.length;
		r.start(params({ runId: "rrn_test2", command: "test -f atlas/README.md" }));
		expect(await finished()).toMatchObject({ state: "passed", exitCode: 0, outputBytes: null });
		expect(uploads.length).toBe(before);
	});

	test.each([
		{ what: "stops at its time limit", over: { runId: "rrn_test3", command: "sleep 30", timeoutMs: 1000 }, error: "time limit" },
		{ what: "output past its limit keeps none of it", over: { runId: "rrn_test5", command: 'head -c 300000 /dev/urandom > "$YARD_OUT/noise.bin"', maxOutputBytes: 100_000 }, error: "larger than" },
	])("$what", async ({ over, error }) => {
		const { r, finished } = runner();
		r.start(params(over));
		expect(await finished()).toMatchObject({ state: "failed", error: expect.stringContaining(error) });
	});

	test("cancel stops it", async () => {
		const { r, finished } = runner();
		r.start(params({ runId: "rrn_test4", command: "sleep 30" }));
		await Bun.sleep(300);
		r.cancel("rrn_test4");
		expect((await finished()).state).toBe("cancelled");
		expect(r.active).toBe(0);
	});
});

writeFileSync(join(scratch, ".keep"), "");

describe("the permission prompt's side of a run (wave 21)", () => {
	test("listTree counts every file and submodule of a tree, sums their sizes, and keeps the first ones", () => {
		const out = ["100644 blob aaa     120\tsrc/a.ts", "100644 blob bbb       5\tREADME.md", "160000 commit ccc       -\tvendor/lib", "040000 tree ddd       -\tsrc", ""].join("\0");
		expect(listTree(out, 2)).toEqual({ fileCount: 3, fileBytes: 125, files: [{ path: "src/a.ts", size: 120 }, { path: "README.md", size: 5 }] });
		expect(listTree("", 10)).toEqual({ fileCount: 0, fileBytes: 0, files: [] });
	});

	test("the run's log starts by saying who let it run here", () => {
		expect(approvalLine({ by: "Alex", choice: "once", via: "web" })).toBe("allowed by Alex for this run");
		expect(approvalLine({ by: "Alex", choice: "computer", via: "desktop" })).toBe("allowed by Alex always on this computer (on this computer)");
		expect(approvalLine({ by: null, choice: "project", via: "standing" })).toBe("allowed without asking: someone said always for this project");
	});
});
