// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { Block } from "@yard/shared/canvas";
import { blockShown, blockTarget } from "./doc-blocks.svelte.ts";

const look = { lines: () => ["Bulk select in the asset library", "Teams with big libraries delete assets one at a time."], fileUrl: (path: string) => `/files/${path}` };
const base = { id: "b1", x: 0, y: 0, w: 300 };

describe("a canvas block embedded in a doc", () => {
	test("a note shows its first line as its title and the next ones as its preview, never as a bare Block", () => {
		const shown = blockShown({ ...base, type: "note", title: "" } as unknown as Block, look);
		expect(shown).toMatchObject({ kind: "note", label: "Note", title: "Bulk select in the asset library", text: "Teams with big libraries delete assets one at a time." });
	});

	test("a link shows its site and description, and opens its page", () => {
		const link = { ...base, type: "link", title: "Support thread #4471", url: "https://support.northport.dev/t/4471", description: "Customers ask for bulk delete." } as unknown as Block;
		expect(blockShown(link, look)).toMatchObject({ kind: "link", title: "Support thread #4471", meta: "support.northport.dev/t/4471", text: "Customers ask for bulk delete." });
		expect(blockTarget(link, look, "/acme/AL/canvas")).toEqual({ href: "https://support.northport.dev/t/4471", external: true });
	});

	test("a picture shows itself; anything else opens the canvas it is on", () => {
		const image = { ...base, type: "image", title: "Sketch", file: "uploads/sketch.png" } as unknown as Block;
		expect(blockShown(image, look)).toMatchObject({ kind: "image", src: "/files/uploads/sketch.png" });
		const repo = { ...base, type: "repo", title: "northport/atlas", repoId: "r", slug: "atlas", branch: "main", highlights: [] } as unknown as Block;
		expect(blockShown(repo, look)).toMatchObject({ kind: "repo", label: "Repository", meta: "Branch main" });
		expect(blockTarget(repo, look, "/acme/AL/canvas")).toEqual({ href: "/acme/AL/canvas", external: false });
	});
});
