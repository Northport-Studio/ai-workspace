// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { itemActionCommands, NOTES_DRAFT } from "./item-actions.ts";

describe("the tickets actions as ⌘K commands (W24)", () => {
	test("each goes where the tickets action went", () => {
		const went: string[] = [];
		const asked: string[] = [];
		const list = itemActionCommands({ itemsHref: () => "/north/ACME/items", settingsHref: (s) => `/north/ACME/settings/${s}`, goto: (h) => went.push(h), ask: (d) => asked.push(d) });
		expect(list.map((c) => c.id)).toEqual(["item.add", "item.from-notes", "item.find-agent"]);
		for (const command of list) void command.run?.({} as never);
		expect(went).toEqual(["/north/ACME/items?new=1", "/north/ACME/settings/agents"]);
		expect(asked).toEqual([NOTES_DRAFT]);
	});

	test("none without a project", () => {
		expect(itemActionCommands({ itemsHref: () => null, settingsHref: () => null, goto: () => {}, ask: () => {} })).toEqual([]);
	});
});
