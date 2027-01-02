// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { expect, test } from "bun:test";
import { benchOf } from "./benches.ts";

const root = (repo: string) => ({ scope: "repo" as const, repo });

test("a root keeps its workbench, per person", () => {
	const mine = benchOf("usr_a", "ws_1", root("web"));
	expect(benchOf("usr_a", "ws_1", root("web"))).toBe(mine);
	expect(benchOf("usr_b", "ws_1", root("web"))).not.toBe(mine);
	expect(benchOf("usr_a", "ws_2", root("web"))).not.toBe(mine);
});

test("the oldest workbenches go, but not one with unsaved text", () => {
	const dirty = benchOf("usr_c", "ws_1", root("dirty"));
	dirty.file = { path: "a.ts", kind: "text", saved: "a", size: 1 };
	dirty.draft = "ab";
	const clean = benchOf("usr_c", "ws_1", root("clean"));
	for (let i = 0; i < 10; i++) benchOf("usr_c", "ws_1", root(`r${i}`));
	expect(benchOf("usr_c", "ws_1", root("dirty"))).toBe(dirty);
	expect(benchOf("usr_c", "ws_1", root("clean"))).not.toBe(clean);
});
