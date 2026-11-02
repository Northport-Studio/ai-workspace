// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { canvasEmbed } from "./canvas-embed.ts";

const ago = () => "5 min ago";

describe("a canvas placed in a doc", () => {
	test("is called by its sheet's name and says its blocks and when it changed, never the raw id", () => {
		const data = canvasEmbed({ kind: "canvas", target: "sht_abc", title: "Old label" }, { id: "sht_abc", name: "Checkout flow" }, { blocks: 4, updatedAt: "2026-10-16T09:00:00Z" }, ago);
		expect(data).toMatchObject({ kind: "canvas", title: "Checkout flow", label: "Canvas", meta: "Canvas · 4 blocks · updated 5 min ago" });
		expect([data.title, data.meta]).not.toContain("sht_abc");
		expect(canvasEmbed({ kind: "canvas", target: "sht_abc", title: "" }, { id: "sht_abc", name: "One" }, { blocks: 1, updatedAt: null }, ago).meta).toBe("Canvas · 1 block");
		// Not read yet: the row says what it is and nothing it does not know.
		expect(canvasEmbed({ kind: "canvas", target: "sht_abc", title: "" }, { id: "sht_abc", name: "One" }, undefined, ago).meta).toBe("Canvas");
	});

	test("one that was deleted, archived or closed to this person is not available, under the label it was placed with", () => {
		const data = canvasEmbed({ kind: "canvas", target: "sht_gone", title: "Evidence" }, undefined, undefined, ago);
		expect(data).toMatchObject({ kind: "missing", title: "Evidence", tag: "Canvas" });
		expect(data.meta).toStartWith("Not available");
		// The workspace canvas itself (no id) is not a canvas that can be placed.
		expect(canvasEmbed({ kind: "canvas", target: "x", title: "" }, { id: null, name: "Canvas" }, undefined, ago).kind).toBe("missing");
	});

	test("an investigation's tab reads as an investigation", () => {
		expect(canvasEmbed({ kind: "research", target: "sht_r", title: "" }, { id: "sht_r", name: "Why is checkout slow?" }, { blocks: 6, updatedAt: null }, ago)).toMatchObject({ kind: "canvas", label: "Research project", icon: "search", meta: "Research project · 6 blocks" });
	});
});
