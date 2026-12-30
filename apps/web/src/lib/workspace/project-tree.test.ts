// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { continueMessage, followUpText, madeFrom, subProjectOf } from "#lib/container/project-report.svelte.ts";

import { descendants, holds, projectLines, projectTree } from "./project-tree.ts";

type P = { id: string; parentId: string | null; title: string };
const p = (id: string, parentId: string | null = null): P => ({ id, parentId, title: id });

describe("projectTree", () => {
	const items = [p("review"), p("ssrf", "review"), p("sqli", "review"), p("deep", "ssrf"), p("billing"), p("orphan", "closed-one")];

	test("children go under their parent; one whose parent is not listed is at the top", () => {
		const tree = projectTree(items);
		expect(tree.map((n) => n.item.id)).toEqual(["review", "billing", "orphan"]);
		expect(tree[0]!.children.map((n) => n.item.id)).toEqual(["ssrf", "sqli"]);
		expect(descendants(tree[0]!).map((x) => x.id)).toEqual(["ssrf", "deep", "sqli"]);
		expect(holds(tree[0]!, "deep")).toBe(true);
		expect(holds(tree[1]!, "deep")).toBe(false);
	});

	test("a cycle in the data does not loop, and loses nothing", () => {
		const tree = projectTree([p("a", "b"), p("b", "a")]);
		expect(tree.flatMap((n) => [n.item.id, ...descendants(n).map((x) => x.id)]).sort()).toEqual(["a", "b"]);
	});

	test("lines unfold only what is open, with depth and counts; urgency is the most urgent under a node", () => {
		const tree = projectTree(items);
		const folded = projectLines(tree, () => false);
		expect(folded.map((l) => [l.item.id, l.depth, l.count, l.open])).toEqual([
			["review", 0, 3, false],
			["billing", 0, 0, false],
			["orphan", 0, 0, false],
		]);
		const open = projectLines(tree, () => true);
		expect(open.map((l) => `${"-".repeat(l.depth)}${l.item.id}`)).toEqual(["review", "-ssrf", "--deep", "-sqli", "billing", "orphan"]);
	});
});

describe("report follow-ups as sub-projects", () => {
	const item = { title: "Critical: SSRF in the image proxy", detail: "The proxy fetches any URL." };

	test("an item becomes a sub-project with its text, and is found again among the children after a reload", () => {
		const made = subProjectOf(item);
		expect(made).toEqual({ title: item.title, instructions: followUpText(item) });
		expect(subProjectOf({ title: "x".repeat(100), detail: "y" }).title).toHaveLength(80);
		const children = [{ slug: "other", instructions: "Something else" }, { slug: "ssrf", instructions: `${made.instructions}\n\nWith the spec the agent wrote under it.` }];
		expect(madeFrom(children, item)?.slug).toBe("ssrf");
		expect(madeFrom(children, { title: "Low: verbose errors", detail: "Stack traces" })).toBeNull();
	});

	test("Continue here on several items is one message naming each", () => {
		const text = continueMessage([item, { title: "High: CSRF", detail: "Billing hooks" }]);
		expect(text).toContain("these follow-ups");
		expect(text).toContain("> - Critical: SSRF in the image proxy: The proxy fetches any URL.");
		expect(text).toContain("> - High: CSRF: Billing hooks");
	});
});
