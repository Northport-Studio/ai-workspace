// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { expect, test } from "bun:test";
import { FeedbackInbox, type FeedbackEntry } from "./inbox.svelte.ts";

const entry = (id: string, title: string) => ({ id, kind: "bug", source: "form", status: "new", title, body: "Steps to reproduce", name: null, email: null, page: "/exports", context: null, made: [], from: null, createdAt: "2026-03-01T00:00:00Z" }) as unknown as FeedbackEntry;

test("New item opens a draft per entry to change, and makes nothing by itself", async () => {
	const inbox = new FeedbackInbox({ workspaceId: "w1", workspaceName: "Yard", canEdit: () => true, toast: () => {} });
	inbox.draftItems([entry("a", "Export fails"), entry("b", "Dark mode")], "app.example.com", () => {});
	expect(inbox.itemDrafts?.map((d) => [d.entryId, d.title])).toEqual([["a", "Export fails"], ["b", "Dark mode"]]);
	expect(inbox.itemDrafts?.[0]?.body).toContain("Steps to reproduce");
	// Without a title there is no item: the dialog stays as it is.
	inbox.itemDrafts![0]!.title = " ";
	expect(await inbox.makeItems()).toBe(false);
	expect(inbox.itemDrafts).toHaveLength(2);
	inbox.closeItems();
	expect(inbox.itemDrafts).toBeNull();
	inbox.dispose();
});
