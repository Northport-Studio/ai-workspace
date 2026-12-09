// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { tabOf } from "#lib/workspace/tabs.svelte.ts";
import { conversationDragItem, projectDragItem, workspaceBase } from "./chat-drag.ts";

describe("a chat dragged from the dock", () => {
	const base = workspaceBase("acme", "site");

	test("a conversation carries its own tab's address", () => {
		const item = conversationDragItem(base, "cnv_1", "Sam");
		expect(item.data?.href).toBe("/acme/w/site/inbox?c=cnv_1");
		expect(tabOf(String(item.data?.href).slice(base.length))?.key).toBe("conversation:cnv_1");
	});

	test("an open project carries its project tab", () => {
		const item = projectDragItem(base, "landing page", "Landing page");
		expect(tabOf(String(item.data?.href).slice(base.length))?.key).toBe("project:landing page");
	});
});
