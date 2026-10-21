// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { Block } from "@yard/shared/canvas";
import { collapsePinned, pinnedRefs } from "./pinned-refs.ts";

const block = (input: Record<string, unknown>): Block => Block.parse({ x: 0, y: 0, w: 200, ...input });
const repo = (id: string, repoId: string, extra: Record<string, unknown> = {}) => ({ block: block({ id, type: "repo", repoId, slug: repoId, title: `northport/${repoId}`, ...extra }), title: `northport/${repoId}` });
const note = (id: string) => ({ block: block({ id, type: "note" }), title: id });

describe("pinned refs", () => {
	test("one repository pinned on two tabs is one ref that names both blocks", () => {
		const refs = pinnedRefs([repo("a", "atlas"), note("n"), repo("b", "atlas")]);
		expect(refs).toEqual([
			{ id: "a", ids: ["a", "b"], label: "northport/atlas", repoId: "atlas" },
			{ id: "n", ids: ["n"], label: "n" },
		]);
	});
	test("a block without a branch is at main", () => {
		expect(pinnedRefs([repo("a", "atlas"), repo("b", "atlas", { branch: "main" })]).map((ref) => ref.ids)).toEqual([["a", "b"]]);
	});
	test("two branches of one repository are two refs", () => {
		expect(pinnedRefs([repo("a", "atlas"), repo("b", "atlas", { branch: "next" })]).map((ref) => ref.id)).toEqual(["a", "b"]);
	});
	test("different repositories and other blocks are never collapsed", () => {
		expect(pinnedRefs([repo("a", "atlas"), repo("b", "harbor"), note("n1"), note("n2")]).map((ref) => ref.id)).toEqual(["a", "b", "n1", "n2"]);
	});
	test("each block keeps its highlights; the extra pins are listed in order", () => {
		const first = repo("a", "atlas", { highlights: [{ id: "h1", kind: "file", path: "src/a.ts" }] });
		const second = repo("b", "atlas", { highlights: [{ id: "h2", kind: "file", path: "src/b.ts" }] });
		const third = repo("c", "atlas");
		const [group] = collapsePinned([first, second, third]);
		expect(group!.head).toBe(first);
		expect(group!.also).toEqual([second, third]);
		expect(group!.ids).toEqual(["a", "b", "c"]);
		expect(second.block.type === "repo" && second.block.highlights.map((h) => h.path)).toEqual(["src/b.ts"]);
	});
});
