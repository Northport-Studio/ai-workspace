// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { expect, test } from "bun:test";
import type { LiveDocument } from "#lib/realtime/live.ts";
import { DocPool } from "./doc-pool.ts";

function setup() {
	const made: string[] = [];
	const gone: string[] = [];
	const presence: Record<string, unknown> = {};
	let who = "usr_a";
	let state = "synced";
	const pool = new DocPool(
		(_ws, doc) => {
			made.push(doc);
			return { provider: { get state() { return state; }, awareness: { setLocalState: (s: unknown) => (presence[doc] = s) } }, destroy: () => gone.push(doc) } as unknown as LiveDocument;
		},
		() => who,
	);
	return { pool, made, gone, presence, as: (id: string) => (who = id), sync: (s: string) => (state = s) };
}

test("a doc left a moment ago is handed back, present again", () => {
	const { pool, made, gone, presence } = setup();
	const first = pool.open("ws", "a");
	first.destroy();
	first.destroy();
	expect(presence.a).toBeNull();
	expect(pool.open("ws", "a").provider).toBe(first.provider);
	expect(presence.a).toEqual({});
	expect(made).toEqual(["a"]);
	expect(gone).toEqual([]);
});

test("it keeps the last five, none that was not in step, and none for somebody else", () => {
	const { pool, made, gone, as, sync } = setup();
	for (const doc of ["a", "b", "c", "d", "e", "f"]) pool.open("ws", doc).destroy();
	expect(gone).toEqual(["a"]);
	as("usr_b");
	pool.open("ws", "f");
	expect(made.filter((d) => d === "f")).toHaveLength(2);
	const offline = pool.open("ws", "g");
	sync("connecting");
	offline.destroy();
	expect(gone).toEqual(["a", "g"]);
});
