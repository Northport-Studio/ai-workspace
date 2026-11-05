// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, describe, expect, mock, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { SpecReferenceHost, SpecReferences as SpecReferencesType } from "./spec-refs.svelte.ts";

/*
 * A project's spec shows a prototype it references as the prototype's kept screens, and a pressed screen opens the
 * project's Screens tab on it. The canvas is faked: only what `SpecReferences` reads of it.
 */

mock.module("$app/navigation", () => ({ goto: async () => {} }));
// The canvas module pulls in the whole board; the spec only needs its three formatters.
mock.module("#lib/canvas/canvas.svelte.ts", () => ({ displayUrl: (url: string) => url, fileKind: () => "File", formatBytes: (n: number) => `${n} B` }));

let SpecReferences: typeof SpecReferencesType;
beforeAll(async () => {
	({ SpecReferences } = await import("./spec-refs.svelte.ts"));
});

const screen = (id: string, extra: Record<string, unknown> = {}) => ({ id, name: `Screen ${id}`, image: `prototypes/bulk/round-2/shots/${id}.png`, ...extra });
const prototype = {
	id: "blk_proto",
	type: "prototype",
	origin: "blk_ws_proto",
	title: "Bulk select",
	dir: "prototypes/bulk",
	round: 2,
	screens: [screen("today", { capture: true }), screen("grid"), screen("bar"), screen("old", { kept: false })],
	comments: [],
};

function setup() {
	const opened: { screens: [string, string | undefined][]; prototypes: string[]; toasts: string[] } = { screens: [], prototypes: [], toasts: [] };
	const blocks = [prototype];
	const canvas = {
		blocks,
		byId: new Map(blocks.map((b) => [b.id, b])),
		titleOf: (block: { title: string }) => block.title,
		host: { fileUrl: (path: string) => `/file?path=${path}`, toast: (text: string) => opened.toasts.push(text) },
	};
	const host = {
		canvas,
		container: () => ({ repos: [] }),
		link: async () => {},
		showCanvas: () => {},
		openFile: () => {},
		openScreens: (blockId: string, screenId?: string) => opened.screens.push([blockId, screenId]),
		openPrototype: (id: string) => opened.prototypes.push(id),
	} as unknown as SpecReferenceHost;
	return { refs: new SpecReferences(host), opened };
}

describe("a prototype in a project's spec", () => {
	test("shows its kept screens, without the capture of today or the screens not kept", () => {
		const { refs } = setup();
		const shown = refs.show({ kind: "block", target: "blk_proto", title: "Proposed: bulk bar" });
		expect(shown.kind).toBe("prototype");
		expect(shown.missing).toBeUndefined();
		expect(shown.title).toBe("Bulk select");
		expect(shown.meta).toBe("round 2 · 2 screens");
		expect(shown.screens?.map((s) => s.id)).toEqual(["grid", "bar"]);
		expect(shown.screens?.[0]).toEqual({ id: "grid", name: "Screen grid", src: "/file?path=prototypes/bulk/round-2/shots/grid.png" });
		expect(shown.src).toBe("/file?path=prototypes/bulk/round-2/shots/grid.png");
	});

	test("is found by the workspace id it was linked from, and as a prototype reference", () => {
		const { refs } = setup();
		expect(refs.show({ kind: "block", target: "blk_ws_proto", title: "" }).screens).toHaveLength(2);
		expect(refs.show({ kind: "prototype", target: "blk_ws_proto", title: "" }).screens).toHaveLength(2);
	});

	test("a prototype that is gone is missing and keeps its label", () => {
		const { refs } = setup();
		const shown = refs.show({ kind: "block", target: "blk_gone", title: "Proposed: bulk bar" });
		expect(shown).toMatchObject({ missing: true, title: "Proposed: bulk bar" });
		expect(shown.screens).toBeUndefined();
	});

	test("a pressed screen opens the Screens tab on it; the card opens the prototype there", () => {
		const { refs, opened } = setup();
		refs.openScreen({ kind: "block", target: "blk_ws_proto", title: "" }, "bar");
		refs.open({ kind: "block", target: "blk_proto", title: "" });
		expect(opened.screens).toEqual([
			["blk_proto", "bar"],
			["blk_proto", undefined],
		]);
		expect(opened.toasts).toEqual([]);
	});

	test("a prototype of the workspace, not on this canvas, opens at its own page", () => {
		const { refs, opened } = setup();
		const shown = refs.show({ kind: "prototype", target: "blk_elsewhere", title: "Onboarding" });
		expect(shown).toMatchObject({ kind: "prototype", title: "Onboarding" });
		expect(shown.missing).toBeUndefined();
		refs.open({ kind: "prototype", target: "blk_elsewhere", title: "Onboarding" });
		expect(opened.prototypes).toEqual(["blk_elsewhere"]);
		expect(opened.toasts).toEqual([]);
	});
});
