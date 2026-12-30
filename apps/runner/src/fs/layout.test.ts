import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	canvasBundlePath,
	docBundlePath,
	flowBundlePath,
	forgetLayoutVersion,
	isValidBundleName,
	itemBundlePath,
	layoutVersion,
	protoBundlePath,
	resolveBundle,
	runtimeDir,
	runtimePath,
	USER_HOME_DIR,
	userHomeDir,
	WORKSPACE_EXCLUDE,
	WORKSPACE_EXCLUDE_V2,
	workspaceExclude,
	worktreePath,
} from "./layout.ts";

let home: string;
beforeEach(() => {
	home = mkdtempSync(join(tmpdir(), "yard-layout-"));
	mkdirSync(join(home, ".yard"));
});
afterEach(() => {
	forgetLayoutVersion(home);
	rmSync(home, { recursive: true, force: true });
});

const markV2 = () => {
	writeFileSync(join(home, ".yard", "layout.json"), JSON.stringify({ v: 2, migratedAt: "2026-12-29T00:00:00Z", from: 1 }));
	forgetLayoutVersion(home);
};

describe("layout versions", () => {
	it("v1 and v2 both resolve their runtime paths", () => {
		expect(layoutVersion(home)).toBe(1);
		expect(runtimeDir(home)).toBe(".yard");
		expect(runtimePath(home, "docs", "canvas.ybin")).toBe(".yard/docs/canvas.ybin");
		expect(userHomeDir(home)).toBe(USER_HOME_DIR);
		expect(workspaceExclude(layoutVersion(home))).toBe(WORKSPACE_EXCLUDE);
		markV2();
		expect(layoutVersion(home)).toBe(2);
		expect(runtimePath(home, "docs", "canvas.ybin")).toBe(".yard/runtime/docs/canvas.ybin");
		expect(runtimePath(home, "conflicts")).toBe(".yard/runtime/conflicts");
		expect(userHomeDir(home)).toBe(".yard/runtime/userhome");
		expect(workspaceExclude(layoutVersion(home))).toBe(WORKSPACE_EXCLUDE_V2);
	});

	it("a broken or foreign marker is v1; a marker that is a link out of the home is not read", () => {
		writeFileSync(join(home, ".yard", "layout.json"), "{nope");
		expect(layoutVersion(home)).toBe(1);
		rmSync(join(home, ".yard", "layout.json"));
		const outside = mkdtempSync(join(tmpdir(), "yard-layout-out-"));
		writeFileSync(join(outside, "layout.json"), JSON.stringify({ v: 2 }));
		symlinkSync(join(outside, "layout.json"), join(home, ".yard", "layout.json"));
		forgetLayoutVersion(home);
		expect(layoutVersion(home)).toBe(1);
		rmSync(outside, { recursive: true, force: true });
	});

	it("v2 history keeps .meta and bundles, and leaves runtime, repos and worktrees out", () => {
		expect(WORKSPACE_EXCLUDE_V2.split("\n")).toEqual(expect.arrayContaining(["/.yard/runtime/", "/.yard/repos/", "/.yard/worktrees/", "!/files"]));
		expect(WORKSPACE_EXCLUDE_V2).not.toContain(".meta");
		expect(WORKSPACE_EXCLUDE_V2.split("\n")).not.toContain("/.yard/docs/");
	});
});

describe("bundle names", () => {
	it("builds bundle paths", () => {
		expect(itemBundlePath("SHED", 41)).toBe(".yard/items/SHED-41.item");
		expect(docBundlePath("launch-plan")).toBe(".yard/docs/launch-plan.ydoc");
		expect(protoBundlePath("onboarding")).toBe(".yard/prototypes/onboarding.yproto");
		expect(canvasBundlePath("main")).toBe(".yard/canvas/main.ycanvas");
		expect(flowBundlePath("nightly")).toBe(".yard/automations/nightly.flow");
		expect(worktreePath("SHED", 41, "app")).toBe(".yard/worktrees/SHED-41--app");
		expect(worktreePath("SHED", 41, "app", 2)).toBe(".yard/worktrees/SHED-41--app--f2");
	});

	it("refuses .., separators, NUL, a missing kind and bad keys", () => {
		for (const bad of ["..ydoc", "a/b.ydoc", "../x.ydoc", "x..ydoc", "a\0.ydoc", ".hidden.ydoc", "plain", "x.zip", `${"a".repeat(101)}.ydoc`]) expect(isValidBundleName(bad)).toBe(false);
		expect(isValidBundleName("a.b-c_d.ydoc")).toBe(true);
		expect(() => docBundlePath("../etc")).toThrow();
		expect(() => itemBundlePath("shed", 1)).toThrow();
		expect(() => itemBundlePath("SHED", 0)).toThrow();
		expect(() => worktreePath("SHED", 1, "../x")).toThrow();
	});

	it("resolves a bundle through the jail, refusing a symlinked parent that leaves the home", () => {
		mkdirSync(join(home, ".yard", "docs", "a.ydoc"), { recursive: true });
		expect(resolveBundle(home, ".yard/docs/a.ydoc")).toEndWith("/.yard/docs/a.ydoc");
		const outside = mkdtempSync(join(tmpdir(), "yard-layout-out-"));
		mkdirSync(join(outside, "b.ydoc"));
		symlinkSync(outside, join(home, ".yard", "prototypes"));
		expect(() => resolveBundle(home, ".yard/prototypes/b.ydoc")).toThrow();
		expect(() => resolveBundle(home, ".yard/docs/a\0.ydoc")).toThrow();
		expect(() => resolveBundle(home, ".yard/docs/..")).toThrow();
		rmSync(outside, { recursive: true, force: true });
	});
});
