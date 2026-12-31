// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { FilesClient } from "./client.ts";

const { FilesBulk } = await import("./bulk.svelte.ts");

describe("the Files selection bar", () => {
	test("Attach to item links the files, and the notice's Undo takes the links back", async () => {
		const calls: string[] = [];
		const notes: { text: string; undo?: () => void }[] = [];
		const client = {
			items: async () => [{ id: "itm_1", key: "SHED-12", title: "Hero" }],
			attach: async (_p: string, item: string, paths: string[]) => (calls.push(`attach ${item} ${paths.join(",")}`), { links: paths.map((p, i) => ({ id: `lnk_${i}`, path: p })) }),
			detach: async (_p: string, links: string[]) => (calls.push(`detach ${links.join(",")}`), { removed: links.length }),
		} as unknown as FilesClient;
		const bulk = new FilesBulk(() => "prj_1", { client, urlOf: () => "", notify: (text, _tone, undo) => notes.push({ text, undo }) });
		bulk.chooseItem(["a/hero.png", "a/hero-dark.png"]);
		expect(bulk.choosing).toBe(true);
		await bulk.search("");
		expect(bulk.choices.map((c) => c.key)).toEqual(["SHED-12"]);
		expect(await bulk.attach(bulk.choices[0]!)).toBe(true);
		expect(bulk.choosing).toBe(false);
		expect(notes[0]!.text).toBe("Attached 2 files to SHED-12");
		notes[0]!.undo!();
		await new Promise((r) => setTimeout(r, 0));
		expect(calls).toEqual(["attach itm_1 a/hero.png,a/hero-dark.png", "detach lnk_0,lnk_1"]);
		expect(notes.at(-1)!.text).toBe("Took 2 files off SHED-12");
	});

	test("files already attached make no links and offer no Undo", async () => {
		const notes: { text: string; undo?: () => void }[] = [];
		const client = { items: async () => [], attach: async () => ({ links: [] }), detach: async () => ({ removed: 0 }) } as unknown as FilesClient;
		const bulk = new FilesBulk(() => "prj_1", { client, urlOf: () => "", notify: (text, _tone, undo) => notes.push({ text, undo }) });
		bulk.chooseItem(["a/hero.png"]);
		await bulk.attach({ id: "itm_1", key: "SHED-12", title: "" });
		expect(notes).toEqual([{ text: "hero.png was already attached to SHED-12", undo: undefined }]);
	});

	test("files dropped on an item attach to it without the finder", async () => {
		const calls: string[] = [];
		const client = { items: async () => [], attach: async (_p: string, item: string, paths: string[]) => (calls.push(`${item} ${paths.join(",")}`), { links: [{ id: "lnk_1", path: paths[0] }] }), detach: async () => ({ removed: 0 }) } as unknown as FilesClient;
		const bulk = new FilesBulk(() => "prj_1", { client, urlOf: () => "", notify: () => {} });
		expect(await bulk.attachPaths({ id: "itm_9", key: "SHED-41", title: "" }, ["a/cut.mp4"])).toBe(true);
		expect(bulk.choosing).toBe(false);
		expect(calls).toEqual(["itm_9 a/cut.mp4"]);
		expect(await bulk.attachPaths({ id: "itm_9", key: "SHED-41", title: "" }, [])).toBe(false);
	});
});
