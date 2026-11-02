// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { refOfHref } from "./pane-ref.ts";

const base = "/o/w/ws";
const of = (href: string, here: string | null = "mine") => refOfHref(href, base, here);

describe("what a link in a pane points at", () => {
	test("the things of a workspace", () => {
		expect(of(`${base}/docs/d1?sheet=s`)).toEqual({ kind: "doc", id: "d1" });
		expect(of(`${base}/canvases/s1`)).toEqual({ kind: "canvas", id: "s1" });
		expect(of(`${base}/prototypes/b1`)).toEqual({ kind: "prototype", id: "b1" });
		expect(of(`${base}/g/g1`)).toEqual({ kind: "goal", id: "g1" });
		expect(of(`${base}/monitors/cron/m1`)).toEqual({ kind: "monitor", id: "m1" });
		expect(of(`${base}/c/other`)).toEqual({ kind: "project", id: "other" });
	});
	test("a file, at its line, in a project or the workspace", () => {
		expect(of(`${base}/c/mine?tab=files&path=src%2Fa.ts&line=12`)).toEqual({ kind: "file", id: "src/a.ts", scope: { containerId: "mine" }, repo: { repoId: "", path: "src/a.ts", lines: { from: 12 } } });
		expect(of(`${base}/files?path=a.md`)).toEqual({ kind: "file", id: "a.md" });
	});
	test("a commit and a report, also of the project the pane is in", () => {
		expect(of(`${base}/c/mine?tab=changes&commit=abc&repo=atlas`)).toEqual({ kind: "repo-commit", id: "abc", scope: { containerId: "mine" }, repo: { repoId: "atlas" } });
		expect(of(`${base}/c/mine?tab=changes#report`)).toEqual({ kind: "block", blockType: "report", id: "mine", scope: { containerId: "mine" } });
	});
	test("navigation is followed: this project's tabs, lists, editors, other places", () => {
		for (const href of [`${base}/c/mine?tab=plan`, `${base}/docs`, `${base}/monitors/flows/f1/edit`, `${base}/monitors`, "/o/w/other/docs/d1", "/account", "https://example.com/o/w/ws/docs/d1"]) expect(of(href)).toBeNull();
	});
});
