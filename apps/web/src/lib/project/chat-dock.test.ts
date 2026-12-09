// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { readChatDock } from "./chat-dock.ts";

describe("the project chat column", () => {
	test("what was kept reads back, and nothing odd does", () => {
		expect(readChatDock(JSON.stringify({ folded: true }))).toEqual({ folded: true });
		expect(readChatDock(JSON.stringify({ height: 400, folded: "yes" }))).toEqual({ folded: false });
		expect(readChatDock("{")).toEqual({ folded: false });
	});
});
