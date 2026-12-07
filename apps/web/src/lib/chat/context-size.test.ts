// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { chatContextRefs, chipSize, previewRequest } from "./context-size.svelte.ts";

describe("sizing the next message's chips", () => {
	test("each chip is asked as a send gives it, and two chips of one thing ask once", () => {
		const refs = chatContextRefs({
			context: [{ id: "blk_1", label: "Launch plan" }],
			monitors: [{ id: "flw_1" }],
			dropped: [
				{ kind: "entity", id: "chart:ent_1", label: "Signups" },
				{ kind: "entity", id: "chart:ent_1", label: "Signups again" },
			],
		});
		expect(refs.map((one) => one.chip)).toEqual(["blk_1", "flw_1", "chart:ent_1", "chart:ent_1"]);
		const { body, keyOf } = previewRequest(refs);
		expect(body.context.length + body.contextPaths.length).toBe(3);
		expect(new Set(keyOf.values()).size).toBe(3);
		expect(keyOf.get("blk_1")).toMatch(/^(context\[\d\]|path:)/);
	});

	test("nothing given asks for nothing", () => {
		expect(previewRequest([])).toEqual({ body: { context: [], contextPaths: [] }, keyOf: new Map() });
	});

	test("a chip says its tokens short, with + when some could not be read, and 0 struck when the agent gets none", () => {
		expect(chipSize({ key: "context[0]", title: "Spec", tokens: 3200, files: 2, partial: false, hidden: null, hiddenFields: 0 }).label).toBe("3.2k");
		expect(chipSize({ key: "context[0]", title: "Spec", tokens: 3200, files: 2, partial: true, hidden: null, hiddenFields: 0 }).label).toBe("3.2k+");
		const hidden = chipSize({ key: "context[1]", title: "Secret", tokens: 0, files: 0, partial: false, hidden: "no access", hiddenFields: 0 });
		expect(hidden).toMatchObject({ label: "0", hidden: true });
		expect(hidden.title).toContain("you may not open it");
		expect(chipSize({ key: "context[2]", title: "Issue", tokens: 900, files: 1, partial: false, hidden: null, hiddenFields: 2 }).title).toContain("2 personal fields left out");
	});
});
