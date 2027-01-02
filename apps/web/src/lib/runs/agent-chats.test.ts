// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { AgentChatRow } from "@yard/shared/contract";
import { AgentChats, chatAbout } from "./agent-chats.svelte.ts";

const row = (over: Partial<AgentChatRow>): AgentChatRow => ({ id: "c1", projectId: "p1", title: "Weather", owner: { id: "u1", name: "Ada" }, mine: true, status: "idle", working: false, step: null, provider: "claude", model: null, item: null, attached: [], messages: 2, lastActivityAt: "2026-12-30T10:00:00.000Z", ...over }) as AgentChatRow;

test("the list narrows to working chats, mine, and words of what a chat is about", async () => {
	const rows = [
		row({ id: "a", working: true, step: "Reading schema.ts" }),
		row({ id: "b", mine: false, owner: { id: "u2", name: "Grace" }, item: { id: "i1", key: "SHED-4", title: "Login" } }),
		row({ id: "c", attached: [{ kind: "automation", objectId: "o1", id: "f1", key: null, title: "Backups", state: "draft" }] }),
	];
	const asked: unknown[] = [];
	const chats = new AgentChats(() => ({ org: "o", project: "p1", projects: ["p1"] }), { list: async (...a) => (asked.push(a), rows), follow: () => () => {} });
	await chats.load();
	expect(asked).toEqual([["o", { project: "p1", limit: 100 }]]);
	expect(chats.shown.map((c) => c.id)).toEqual(["a", "b", "c"]);
	chats.show = "working";
	expect(chats.shown.map((c) => c.id)).toEqual(["a"]);
	chats.show = "mine";
	expect(chats.shown.map((c) => c.id)).toEqual(["a", "c"]);
	chats.show = "all";
	chats.query = "shed-4";
	expect(chats.shown.map((c) => c.id)).toEqual(["b"]);
	expect(chatAbout(rows[2]!)[0]?.title).toBe("Backups");
});

test("a failed read says why and keeps what was there", async () => {
	let fail = false;
	const chats = new AgentChats(() => ({ org: "o", project: null, projects: [] }), { list: async () => (fail ? Promise.reject(new Error("Away")) : [row({})]), follow: () => () => {} });
	await chats.load();
	fail = true;
	await chats.load();
	expect(chats.rows).toHaveLength(1);
	expect(chats.error).toBe("Away");
});
