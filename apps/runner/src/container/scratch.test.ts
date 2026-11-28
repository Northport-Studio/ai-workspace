import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WorkspaceAccount } from "@yard/shared/protocol";
import { ownTree } from "../posix/accounts.ts";
import { applyPlan, CONTAINER_EXCLUDE, type ContainerDeps, createContainer, ensureAgentTmp, ensureScratch } from "./lifecycle.ts";

const owner = { uid: process.getuid?.() ?? 0, gid: process.getgid?.() ?? 0, chown: false };
const homes: string[] = [];
const accountAt = (home: string) => ({ workspaceId: "ws_1", home }) as unknown as WorkspaceAccount;

afterEach(() => {
	for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});

function project(exclude?: string): string {
	const home = mkdtempSync(join(tmpdir(), "yard-scratch-"));
	homes.push(home);
	mkdirSync(join(home, "app", ".git", "info"), { recursive: true });
	if (exclude !== undefined) writeFileSync(join(home, "app", ".git", "info", "exclude"), exclude);
	return home;
}

describe("a project's scratch folder", () => {
	test("is never kept in history; screenshots and sources are", () => {
		const lines = CONTAINER_EXCLUDE.split("\n");
		expect(lines).toContain("/.yard/scratch/");
		expect(lines).toContain("!/.yard");
		expect(lines.some((line) => line.includes("screenshots") || line.includes("sources"))).toBe(false);
	});

	test("is made, and a project made before it gets the new exclude list", () => {
		const home = project("/*\n!/.yard\n/.yard/run/\n");
		ensureScratch(accountAt(home), "app", owner);
		expect(statSync(join(home, "app", ".yard", "scratch")).isDirectory()).toBe(true);
		expect(readFileSync(join(home, "app", ".git", "info", "exclude"), "utf8")).toBe(`${CONTAINER_EXCLUDE}\n`);
	});

	test("leaves what is in it and an up-to-date exclude list alone", () => {
		const home = project("custom\n/.yard/scratch/\n");
		mkdirSync(join(home, "app", ".yard", "scratch"), { recursive: true });
		writeFileSync(join(home, "app", ".yard", "scratch", "keep.txt"), "x");
		ensureScratch(accountAt(home), "app", owner);
		expect(readFileSync(join(home, "app", ".yard", "scratch", "keep.txt"), "utf8")).toBe("x");
		expect(readFileSync(join(home, "app", ".git", "info", "exclude"), "utf8")).toBe("custom\n/.yard/scratch/\n");
	});

	test("refuses a slug that is not one", () => {
		expect(() => ensureScratch(accountAt(project()), "../x", owner)).toThrow();
	});
});

/** A project whose scratch folder holds two members' CLI temp folders, as `ls -n` showed in a real one. */
function withAgentTmp(): { home: string; dir: string } {
	const home = project("");
	const dir = join(home, "app");
	for (const uid of ["40003", "40009"]) {
		mkdirSync(join(dir, ".yard", "scratch", `claude-${uid}`, "session", "scratchpad"), { recursive: true });
		writeFileSync(join(dir, ".yard", "scratch", `claude-${uid}`, "session", "scratchpad", "probe.txt"), "x");
	}
	return { home, dir };
}

describe("linking context into a project (applyPlan)", () => {
	test("chowns only what it wrote: never the project, nor anything under .yard/scratch", async () => {
		const { home, dir } = withAgentTmp();
		mkdirSync(join(home, "docs", "guide"), { recursive: true });
		writeFileSync(join(home, "docs", "guide", "a.md"), "a");
		writeFileSync(join(home, "notes.md"), "n");
		const chowned: string[] = [];
		const deps = { owner: () => owner, chown: (path: string) => chowned.push(path) } as unknown as Pick<ContainerDeps, "docs" | "owner" | "chown" | "conflicts">;
		const result = await applyPlan(deps, accountAt(home), "app", { blocks: [], files: ["docs/", "notes.md"], generated: [{ path: ".yard/run/stats/x.md", text: "s" }], manifest: [] });
		expect(result.files).toBe(3);
		expect(chowned.sort()).toEqual([join(dir, ".yard", "context.json"), join(dir, ".yard", "run", "stats", "x.md"), join(dir, "docs", "guide", "a.md"), join(dir, "notes.md")].sort());
		expect(chowned).not.toContain(dir);
		expect(chowned.some((path) => path.includes(`${join(".yard", "scratch")}`))).toBe(false);
		expect(readFileSync(join(dir, "docs", "guide", "a.md"), "utf8")).toBe("a");
		expect(readFileSync(join(dir, ".yard", "scratch", "claude-40009", "session", "scratchpad", "probe.txt"), "utf8")).toBe("x");
	});
});

describe("making a project again after a partial failure (createContainer)", () => {
	test("chowns only what it wrote, so the CLI temp folders already there keep their owners", async () => {
		const { home, dir } = withAgentTmp();
		writeFileSync(join(home, "upload.png"), "png");
		const chowned: string[] = [];
		const stop = new Error("box not started in this test");
		const deps = { owner: () => owner, chown: (path: string) => chowned.push(path), boxes: { spec: () => ({}), ensure: () => Promise.reject(stop) } } as unknown as ContainerDeps;
		await expect(createContainer(deps, accountAt(home), { slug: "app", repos: [], blockIds: [], attachments: ["upload.png"], spec: "# Spec" })).rejects.toBe(stop);
		expect(chowned.sort()).toEqual([join(dir, ".yard", "attachments", "upload.png"), join(dir, "spec.md")].sort());
		expect(readFileSync(join(dir, "spec.md"), "utf8")).toBe("# Spec");
	});
});

describe("a member's CLI temp folder before their turn (ensureAgentTmp)", () => {
	const me = process.getuid?.() ?? 0;
	const record = () => {
		const calls: { path: string; uid: number }[] = [];
		return { calls, chown: (path: string, uid: number) => calls.push({ path, uid }) };
	};

	test("one owned by another uid is given back with what is in it", () => {
		const { home, dir } = withAgentTmp();
		// The folder is owned by the test's uid: for member 40009, that is someone else.
		const { calls, chown } = record();
		ensureAgentTmp(accountAt(home), "app", { uid: 40009, gid: 61003, chown: true }, join(home, "trash"), chown);
		const tmp = join(dir, ".yard", "scratch", "claude-40009");
		expect(calls.map((c) => c.path)).toContain(tmp);
		expect(calls.map((c) => c.path)).toContain(join(tmp, "session", "scratchpad", "probe.txt"));
		expect(calls.every((c) => c.uid === 40009 && c.path.startsWith(tmp))).toBe(true);
	});

	test("one the member owns already is left alone", () => {
		const { home, dir } = withAgentTmp();
		mkdirSync(join(dir, ".yard", "scratch", `claude-${me}`), { recursive: true });
		const { calls, chown } = record();
		ensureAgentTmp(accountAt(home), "app", { uid: me, gid: 0, chown: true }, join(home, "trash"), chown);
		expect(calls).toEqual([]);
	});

	test("a symlink in its place is moved aside, never followed", () => {
		const { home, dir } = withAgentTmp();
		mkdirSync(join(home, "elsewhere"));
		writeFileSync(join(home, "elsewhere", "secret"), "s");
		const link = join(dir, ".yard", "scratch", "claude-4242");
		symlinkSync(join(home, "elsewhere"), link);
		const { calls, chown } = record();
		ensureAgentTmp(accountAt(home), "app", { uid: 4242, gid: 61003, chown: true }, join(home, "trash"), chown);
		expect(calls).toEqual([]);
		expect(existsSync(link)).toBe(false);
		const moved = readdirSync(join(home, "trash"));
		expect(moved.length).toBe(1);
		expect(lstatSync(join(home, "trash", moved[0]!)).isSymbolicLink()).toBe(true);
		expect(readFileSync(join(home, "elsewhere", "secret"), "utf8")).toBe("s");
	});

	test("a scratch folder swapped for a link out of the project is not touched", () => {
		const { home, dir } = withAgentTmp();
		const outside = mkdtempSync(join(tmpdir(), "yard-outside-"));
		homes.push(outside);
		mkdirSync(join(outside, "claude-4242"));
		rmSync(join(dir, ".yard", "scratch"), { recursive: true });
		symlinkSync(outside, join(dir, ".yard", "scratch"));
		const { calls, chown } = record();
		ensureAgentTmp(accountAt(home), "app", { uid: 4242, gid: 61003, chown: true }, join(home, "trash"), chown);
		expect(calls).toEqual([]);
		expect(existsSync(join(outside, "claude-4242"))).toBe(true);
	});

	test("a folder that is not there yet is left for the CLI to make", () => {
		const { home } = withAgentTmp();
		const { calls, chown } = record();
		ensureAgentTmp(accountAt(home), "app", { uid: 4242, gid: 61003, chown: true }, join(home, "trash"), chown);
		expect(calls).toEqual([]);
	});
});

describe("re-owning a tree (ownTree)", () => {
	test("gives the scratch folder but never descends into it", () => {
		const { home, dir } = withAgentTmp();
		writeFileSync(join(dir, "spec.md"), "s");
		const visited: string[] = [];
		ownTree(home, 1, 1, (path) => visited.push(path));
		expect(visited).toContain(join(dir, "spec.md"));
		expect(visited).toContain(join(dir, ".yard", "scratch"));
		expect(visited.some((path) => path.startsWith(join(dir, ".yard", "scratch") + "/"))).toBe(false);
	});

	test("started inside a CLI temp folder, re-owns it as asked", () => {
		const { dir } = withAgentTmp();
		const visited: string[] = [];
		ownTree(join(dir, ".yard", "scratch", "claude-40009"), 1, 1, (path) => visited.push(path));
		expect(visited).toContain(join(dir, ".yard", "scratch", "claude-40009", "session", "scratchpad", "probe.txt"));
	});
});
