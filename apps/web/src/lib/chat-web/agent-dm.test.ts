// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { ChatSummaryDto } from "#lib/chat/chat.svelte.ts";
import { agentDmsOf, forkText } from "./agent-dm-model.ts";
import { agentDmKey, chatSections } from "./chat-model.ts";


const now = Date.parse("2026-12-12T12:00:00Z");
function chat(id: string, over: Partial<ChatSummaryDto> = {}): ChatSummaryDto {
	return { id, workspaceId: "ws", containerId: null, owner: { id: "me", name: "Me" }, kind: "main", forkedFrom: null, blockId: null, sheetId: null, blockTitle: null, docId: null, scope: "workspace", title: `Chat ${id}`, status: "idle", messages: 2, lastActivityAt: "2026-12-12T11:00:00Z", createdAt: "2026-12-12T10:00:00Z", ...over } as ChatSummaryDto;
}

describe("agent DMs (W37)", () => {
	test("the old workspace chats of mine are the agent DMs, in place, with their project", () => {
		const rows = agentDmsOf([chat("a"), chat("b", { owner: { id: "you", name: "You" } }), chat("c", { containerId: "ctr_1" }), chat("d", { status: "running", lastActivityAt: "2026-12-12T11:30:00Z" })], "me", { id: "ws", name: "North" }, now);
		expect(rows.map((r) => r.id)).toEqual(["d", "a"]);
		expect(rows[0]).toMatchObject({ workspaceId: "ws", working: true });
		expect(rows[1]!.detail).toContain("North");
	});

	test("a fork quotes what was said, then asks the next thing", () => {
		const text = forkText([{ role: "user", text: "Fix the login" }, { role: "agent", text: "Done:\nsee PR" }, { role: "system", text: "Cleared" }], "Now the tests");
		expect(text).toContain("> Me: Fix the login");
		expect(text).toContain("> Agent: Done:\n> see PR");
		expect(text).not.toContain("Cleared");
		expect(text.endsWith("Now the tests")).toBe(true);
		expect(forkText([], "")).toBe("Take that in, then wait for my next message.");
	});

	test("the sidebar lists them under Agents, at /chat/agent/<chat>", () => {
		const sections = chatSections({ conversations: [], projects: [], agents: [], me: "me", peopleOn: true, agentDms: [{ id: "cht_1", title: "Login bug", working: true }] });
		const agents = sections.find((s) => s.id === "agents")!;
		expect(agents.rows).toEqual([expect.objectContaining({ key: "agent/cht_1", label: "Login bug", kind: "agent", working: true })]);
		expect(agentDmKey("cht_1")).toBe("agent/cht_1");

	});
});
