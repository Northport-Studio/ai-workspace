// @ts-expect-error The web app's TypeScript program does not load bun's types; bun runs this file.
import { describe, expect, test } from "bun:test";
import type { AskChip } from "#lib/ask/ask-context.svelte.ts";
import { askAboutBlocks, askAboutText, blockChips, CANVAS_ASK_SOURCE } from "./ask-about.ts";

function fakes(withPanel: boolean) {
	const set: [string, readonly AskChip[]][] = [];
	const asked: string[] = [];
	const ran: string[] = [];
	return {
		set,
		asked,
		ran,
		deps: {
			context: { set: (source: string, chips: readonly AskChip[]) => set.push([source, chips]) },
			panel: withPanel ? { askAbout: (text: string) => asked.push(text) } : null,
			run: (id: string) => (ran.push(id), true),
		},
	};
}

describe("Ask about on the canvas", () => {
	test("the blocks become Looking at chips and the panel's Ask opens about them", () => {
		const f = fakes(true);
		askAboutBlocks(
			[
				{ id: "b1", title: "Plan" },
				{ id: "b2", title: "" },
				{ id: "b1", title: "Plan" },
			],
			f.deps,
		);
		expect(f.set).toEqual([
			[
				CANVAS_ASK_SOURCE,
				[
					{ ref: "block:b1", label: "Plan", icon: "shapes" },
					{ ref: "block:b2", label: "Untitled", icon: "shapes" },
				],
			],
		]);
		expect(f.asked).toEqual(['About "Plan", "Untitled": ']);
		expect(f.ran).toEqual([]);
	});

	test("without a panel the Ask command runs", () => {
		const f = fakes(false);
		askAboutBlocks([{ id: "b1", title: "Plan" }], f.deps);
		expect(f.set.length).toBe(1);
		expect(f.ran).toEqual(["ask"]);
	});

	test("the text and chips on their own", () => {
		expect(askAboutText([])).toBe("About this: ");
		expect(askAboutText(["Plan"])).toBe('About "Plan": ');
		expect(blockChips([{ id: "x", title: "X" }])[0]!.ref).toBe("block:x");
	});
});
