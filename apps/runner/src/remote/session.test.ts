/**
 * Remote agent sessions (plan 20): each session gets `sessions/<id>` in the remote account's home, made through the
 * path jail, its sources unpacked into git repositories of its own; the folder stays after the turn, is reused by the
 * next turn, and goes once nothing used it for the runner's retention.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BoxDriver, BoxSpec, ExecHandle, ExecOptions } from "../box/driver.ts";
import { RemoteSessions, remoteSessionNote, sessionRel } from "./session.ts";

const scratch = mkdtempSync(join(tmpdir(), "yard-session-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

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

/** A packed worktree as `container.sourceArchive` makes it: a tar.gz of the files, no `.git`. */
async function packed(files: Record<string, string>): Promise<Uint8Array> {
	const dir = mkdtempSync(join(scratch, "src-"));
	for (const [name, data] of Object.entries(files)) writeFileSync(join(dir, name), data);
	const out = join(scratch, `${Math.random().toString(36).slice(2)}.tar.gz`);
	await Bun.spawn(["tar", "-czf", out, "-C", dir, "."]).exited;
	return new Uint8Array(readFileSync(out));
}

function sessions(home: string, options: { keepDays?: number; fail?: boolean } = {}) {
	const spec = { home, runDir: join(home, ".run") } as BoxSpec;
	let boxes = 0;
	const fetched: string[] = [];
	const s = new RemoteSessions({
		driver: localDriver(),
		box: async () => {
			boxes++;
			return { spec, release: () => {} };
		},
		chown: () => {},
		home: () => home,
		keepDays: options.keepDays ?? 30,
		fetcher: (async (url: URL | string) => {
			fetched.push(String(url));
			if (options.fail) return new Response("gone", { status: 404 });
			return new Response(await packed({ "README.md": "hello from the worktree", "notes.txt": "uncommitted" }));
		}) as unknown as typeof fetch,
	});
	return { s, fetched, boxes: () => boxes };
}

const source = { repo: "atlas", url: "https://bucket.test/src", sha: "a".repeat(40) };

describe("a session's folder", () => {
	test("made on the first turn, with each source a git repository of its own", async () => {
		const home = join(scratch, "home-1");
		mkdirSync(home);
		const { s } = sessions(home);
		const ready = await s.prepare({ id: "cht_one", sources: [source] });
		ready.release();
		expect(ready.created).toBe(true);
		expect(ready.dir).toBe(join(home, "sessions", "cht_one"));
		expect(ready.path).toBe(ready.dir);
		expect(ready.repos).toEqual(["atlas"]);
		expect(readFileSync(join(ready.dir, "atlas", "README.md"), "utf8")).toBe("hello from the worktree");
		expect(existsSync(join(ready.dir, "atlas.tar.gz"))).toBe(false);
		const log = Bun.spawnSync(["git", "log", "--format=%s", "yard-session"], { cwd: join(ready.dir, "atlas") });
		expect(log.stdout.toString().trim()).toBe("Project state aaaaaaaaaaaa");
		const status = Bun.spawnSync(["git", "status", "--porcelain"], { cwd: join(ready.dir, "atlas") });
		expect(status.stdout.toString()).toBe("");
	});

	test("a later turn works in the same folder and keeps what the session changed", async () => {
		const home = join(scratch, "home-2");
		mkdirSync(home);
		const { s, fetched } = sessions(home);
		const first = await s.prepare({ id: "cht_two", sources: [source] });
		writeFileSync(join(first.dir, "atlas", "changed.txt"), "by the agent");
		first.release();
		const again = await s.prepare({ id: "cht_two", sources: [source] });
		again.release();
		expect(again.created).toBe(false);
		expect(again.dir).toBe(first.dir);
		expect(again.repos).toEqual(["atlas"]);
		expect(readFileSync(join(again.dir, "atlas", "changed.txt"), "utf8")).toBe("by the agent");
		expect(fetched.length).toBe(1);
	});

	test("two sessions never share a folder", async () => {
		const home = join(scratch, "home-3");
		mkdirSync(home);
		const { s } = sessions(home);
		const a = await s.prepare({ id: "cht_a", sources: [source] });
		const b = await s.prepare({ id: "cht_b", sources: [source] });
		a.release();
		b.release();
		expect(a.dir).not.toBe(b.dir);
		writeFileSync(join(a.dir, "atlas", "only-a.txt"), "a");
		expect(existsSync(join(b.dir, "atlas", "only-a.txt"))).toBe(false);
	});

	test("a source that cannot be fetched leaves no half-made folder", async () => {
		const home = join(scratch, "home-4");
		mkdirSync(home);
		const { s } = sessions(home, { fail: true });
		await expect(s.prepare({ id: "cht_fail", sources: [source] })).rejects.toThrow(/404/);
		expect(existsSync(join(home, "sessions", "cht_fail"))).toBe(false);
	});
});

describe("path safety", () => {
	test("an id that could climb out of sessions/ is refused", () => {
		for (const id of ["..", "../etc", "a/b", "", "x".repeat(65), "a b"]) expect(() => sessionRel(id)).toThrow();
		expect(sessionRel("cht_ok-1")).toBe(join("sessions", "cht_ok-1"));
	});

	test("a repository name or sha that is not one is refused before anything is made", async () => {
		const home = join(scratch, "home-5");
		mkdirSync(home);
		const { s, boxes } = sessions(home);
		await expect(s.prepare({ id: "cht_bad", sources: [{ ...source, repo: '"; rm -rf ~; "' }] })).rejects.toThrow();
		await expect(s.prepare({ id: "cht_bad", sources: [{ ...source, sha: "HEAD" }] })).rejects.toThrow();
		await expect(s.prepare({ id: "../../x", sources: [] })).rejects.toThrow();
		expect(boxes()).toBe(0);
		expect(existsSync(join(home, "sessions"))).toBe(false);
	});

	test("a sessions/ the box replaced with a symlink is never followed", async () => {
		const home = join(scratch, "home-6");
		const outside = join(scratch, "outside-6");
		mkdirSync(home);
		mkdirSync(outside);
		symlinkSync(outside, join(home, "sessions"));
		const { s } = sessions(home);
		await expect(s.prepare({ id: "cht_link", sources: [source] })).rejects.toThrow();
		expect(existsSync(join(outside, "cht_link"))).toBe(false);
	});
});

describe("cleanup", () => {
	test("folders unused past the retention go; recent and running ones stay", async () => {
		const home = join(scratch, "home-7");
		mkdirSync(home);
		const { s } = sessions(home, { keepDays: 30 });
		const old = await s.prepare({ id: "cht_old", sources: [] });
		old.release();
		const recent = await s.prepare({ id: "cht_new", sources: [] });
		recent.release();
		const running = await s.prepare({ id: "cht_running", sources: [] });
		const longAgo = (Date.now() - 40 * 86_400_000) / 1000;
		utimesSync(old.dir, longAgo, longAgo);
		utimesSync(running.dir, longAgo, longAgo);
		expect(await s.sweep()).toEqual(["cht_old"]);
		expect(existsSync(old.dir)).toBe(false);
		expect(existsSync(recent.dir)).toBe(true);
		expect(existsSync(running.dir)).toBe(true);
		running.release();
		expect(await s.sweep()).toEqual(["cht_running"]);
	});

	test("nothing to sweep starts no box; retention 0 keeps everything", async () => {
		const home = join(scratch, "home-8");
		mkdirSync(home);
		const { s, boxes } = sessions(home, { keepDays: 0 });
		const ready = await s.prepare({ id: "cht_keep", sources: [] });
		ready.release();
		const longAgo = (Date.now() - 400 * 86_400_000) / 1000;
		utimesSync(ready.dir, longAgo, longAgo);
		const before = boxes();
		expect(await s.sweep()).toEqual([]);
		expect(boxes()).toBe(before);
		expect(existsSync(ready.dir)).toBe(true);
		const fresh = sessions(join(scratch, "no-home"));
		expect(await fresh.s.sweep()).toEqual([]);
		expect(fresh.boxes()).toBe(0);
	});
});

describe("the agent's note", () => {
	test("names the folder and its repositories, and says the project's layout is not here", () => {
		const note = remoteSessionNote("/home/yard/sessions/cht_1", ["api", "web"]);
		expect(note).toContain("`/home/yard/sessions/cht_1`");
		expect(note).toContain("`api/`, `web/`");
		expect(note).toContain("not in the project's container");
		expect(remoteSessionNote("/home/yard/sessions/cht_2", [])).toContain("no repositories");
	});
});
