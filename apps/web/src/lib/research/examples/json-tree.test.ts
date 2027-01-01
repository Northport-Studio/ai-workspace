// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { JSON_MAX_CHILDREN, JSON_MAX_NODES, jsonTree, parseJsonTree } from "./json-tree.ts";

describe("jsonTree", () => {
	test("objects and arrays are folders, values are leaves", () => {
		const t = jsonTree({ run: { loss: 0.5, tags: ["a", null], ok: true } });
		expect(t.nodes).toEqual([
			{
				id: "$/run",
				label: "run {3}",
				icon: "braces",
				children: [
					{ id: "$/run/loss", label: "loss: 0.5", icon: "hash" },
					{ id: "$/run/tags", label: "tags [2]", icon: "braces", children: [{ id: "$/run/tags/0", label: '0: "a"', icon: "quote" }, { id: "$/run/tags/1", label: "1: null", icon: "circle-slash" }] },
					{ id: "$/run/ok", label: "ok: true", icon: "type" },
				],
			},
		]);
		// A single top-level folder starts open.
		expect(t.expanded).toEqual(["$/run"]);
		expect(t.more).toBe(0);
	});
	test("a bare value, and slashes in keys", () => {
		expect(jsonTree(4).nodes).toEqual([{ id: "$", label: "root: 4", icon: "hash" }]);
		expect(jsonTree({ "a/b": 1 }).nodes[0]!.id).toBe("$/a~1b");
	});
	test("caps", () => {
		const wide = jsonTree({ list: Array.from({ length: JSON_MAX_CHILDREN + 7 }, (_, i) => i) });
		const list = wide.nodes[0]!.children!;
		expect(list.length).toBe(JSON_MAX_CHILDREN + 1);
		expect(list.at(-1)!.label).toBe("… 7 more");
		const deep = jsonTree(Array.from({ length: 100 }, () => Array.from({ length: 100 }, () => 1)));
		expect(deep.more).toBeGreaterThan(0);
		const count = (ns: { children?: unknown[] }[]): number => ns.reduce((n, x) => n + 1 + count((x.children ?? []) as { children?: unknown[] }[]), 0);
		expect(count(deep.nodes)).toBeLessThanOrEqual(JSON_MAX_NODES + 200);
	});
	test("parse errors", () => {
		expect(parseJsonTree("{nope").ok).toBe(false);
		expect(parseJsonTree("[1]").ok).toBe(true);
	});
});
