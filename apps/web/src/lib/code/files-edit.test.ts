// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { editQuery, editTarget, readOnlyReason, refBanner } from "./files-edit.ts";

describe("the editor in Files", () => {
	test("a repository's files are read from its reference clone, the rest from the project", () => {
		expect(editTarget(".yard/repos/web/src/app.ts")).toEqual({ root: { scope: "repo", repo: "web" }, path: "src/app.ts" });
		expect(editTarget("repos/web/README.md")).toEqual({ root: { scope: "repo", repo: "web" }, path: "README.md" });
		expect(editTarget("notes/plan.md")).toEqual({ root: { scope: "workspace" }, path: "notes/plan.md" });
		expect(editTarget(".yard/repos/web")).toEqual({ root: { scope: "workspace" }, path: ".yard/repos/web" });
	});

	test("the address: ?edit, ?ref (which implies edit mode) and ?line", () => {
		expect(editQuery(new URLSearchParams("edit&line=12"))).toEqual({ edit: true, ref: null, line: 12 });
		expect(editQuery(new URLSearchParams("ref=main"))).toEqual({ edit: true, ref: "main", line: null });
		expect(editQuery(new URLSearchParams("line=-3"))).toEqual({ edit: false, ref: null, line: null });
		// What an old `/repos/web/file?path=…&at=branch:main&line=12` link redirects to.
		expect(editQuery(new URLSearchParams("edit&ref=branch:main"), "#L12")).toEqual({ edit: true, ref: "main", line: 12 });
	});

	test("what may be written", () => {
		const ws = { scope: "workspace" as const };
		expect(readOnlyReason({ root: ws, ref: null, branch: "main", canWrite: true, phone: false })).toBeNull();
		expect(readOnlyReason({ root: ws, ref: "main", branch: "main", canWrite: true, phone: false })).toBeNull();
		expect(readOnlyReason({ root: ws, ref: "release", branch: "main", canWrite: true, phone: false })).toBe("ref");
		expect(readOnlyReason({ root: ws, ref: "main", branch: "main", canWrite: false, phone: false })).toBe("ref");
		expect(readOnlyReason({ root: ws, ref: null, branch: null, canWrite: true, phone: true })).toBe("phone");
		expect(readOnlyReason({ root: { scope: "repo", repo: "web" }, ref: null, branch: "main", canWrite: true, phone: false })).toBe("reference");
		expect(readOnlyReason({ root: { scope: "repo", repo: "web" }, ref: "main", branch: "main", canWrite: true, phone: false })).toBe("ref");
	});

	test("the banner names the ref and its short sha", () => {
		expect(refBanner("main", "1f0c2ab9d")).toBe("Viewing main at 1f0c2ab · read only");
		expect(refBanner("v2", null)).toBe("Viewing v2 · read only");
	});
});
