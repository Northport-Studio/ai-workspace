// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { ConversationDto, ConversationMessageDto } from "@yard/shared/contract";
import { pullRefs } from "./message-cards.ts";
import { chatSections, composerPlaceholder, conversationProject, dayLabel, editLastKey, flatRows, headTitle, pinnedOf, repliesLabel, stepRow, streamLines, threadRoots } from "./chat-model.ts";

const ME = "u-me";
const conv = (over: Partial<ConversationDto> & { linkedRefs?: string[] }): ConversationDto =>
	({ id: "c", workspaceId: "p1", kind: "channel", name: "shed", containerId: null, members: [{ id: ME, name: "Me", image: null }], lastSeq: 0, lastReadSeq: 0, unread: 0, muted: false, lastMessageAt: null, createdAt: "2026-12-01T10:00:00Z", visibility: "members", ...over }) as ConversationDto;
const msg = (over: Partial<ConversationMessageDto>): ConversationMessageDto => ({
	id: "m",
	conversationId: "c",
	seq: 1,
	author: { id: "u-a", name: "Alex", image: null },
	body: "hi",
	attachments: [],
	threadRootId: null,
	alsoInChannel: false,
	replies: 0,
	reactions: [],
	byAgent: false,
	agent: null,
	proposal: null,
	pinnedAt: null,
	editedAt: null,
	deletedAt: null,
	createdAt: "2026-12-30T09:00:00Z",
	...over,
});

describe("chatSections", () => {
	const conversations = [
		conv({ id: "org1", name: "general", visibility: "org" }),
		conv({ id: "proj1", name: "engine", visibility: "project", linkedRefs: ["project:p2"] }),
		conv({ id: "client1", name: "fjord", visibility: "client_shared", unread: 3 }),
		conv({ id: "dm1", kind: "dm", name: "Hannah Lee", members: [{ id: ME, name: "Me", image: null }, { id: "u-h", name: "Hannah Lee", image: null }] }),
		conv({ id: "agentdm", kind: "dm", name: "Claude", agents: [{ agentAccountId: "acc1", agentId: null, name: "Claude", provider: "claude" }] }),
		conv({ id: "item1", kind: "item", name: "item" }),
	];
	const projects = [
		{ id: "p1", key: "YRD", name: "Yard", hue: 3 },
		{ id: "p2", key: "ENG", name: "Engine", hue: 5 },
	];
	const agents = [
		{ accountId: "acc1", provider: "claude", label: "Claude · Alex's Max" },
		{ accountId: "acc2", provider: "codex", label: "Codex · Alex's" },
	];

	test("sorts conversations into the sidebar's sections", () => {
		const sections = chatSections({ conversations, projects, agents, me: ME, peopleOn: true });
		expect(sections.map((s) => s.title)).toEqual(["Org channels", "Project channels", "Direct messages", "Agents"]);
		expect(sections[0]!.rows.map((r) => r.id)).toEqual(["org1"]);
		const project = sections[1]!.rows;
		expect(project.map((r) => r.id)).toEqual(["proj1", "client1"]);
		expect(project[0]!.hue).toBe(5);
		expect(project[1]!).toMatchObject({ hue: 3, client: true, unread: 3 });
		expect(sections[2]!.rows.map((r) => r.id)).toEqual(["dm1"]);
		expect(sections[2]!.rows[0]!.people).toEqual([{ id: "u-h", name: "Hannah Lee" }]);
		expect(sections[3]!.rows.map((r) => r.key)).toEqual(["agentdm", "agent-acc2"]);
	});

	test("with the messages mod off only Agents are listed", () => {
		const sections = chatSections({ conversations, projects, agents, me: ME, peopleOn: false });
		expect(sections.map((s) => s.id)).toEqual(["agents"]);
	});

	test("⌥↑/⌥↓ walk the rows and wrap", () => {
		const rows = flatRows(chatSections({ conversations, projects, agents, me: ME, peopleOn: true }));
		expect(stepRow(rows, "org1", 1)?.key).toBe("proj1");
		expect(stepRow(rows, "org1", -1)?.key).toBe("agent-acc2");
		expect(stepRow(rows, null, 1)?.key).toBe("org1");
		expect(stepRow(rows, "org1", 1, true)?.key).toBe("client1");
	});
});

describe("stream", () => {
	const now = new Date("2026-12-30T12:00:00Z");
	test("day dividers and grouped messages", () => {
		const lines = streamLines(
			[
				msg({ id: "a", createdAt: "2026-12-29T09:00:00Z" }),
				msg({ id: "b", createdAt: "2026-12-30T09:00:00Z" }),
				msg({ id: "c", createdAt: "2026-12-30T09:02:00Z" }),
				msg({ id: "d", createdAt: "2026-12-30T09:03:00Z", author: { id: "u-b", name: "Bo", image: null } }),
				msg({ id: "e", createdAt: "2026-12-30T09:30:00Z", author: { id: "u-b", name: "Bo", image: null } }),
			],
			now,
		);
		expect(lines.map((l) => (l.kind === "day" ? l.label : `${l.key}${l.cont ? "+" : ""}`))).toEqual(["Yesterday", "a", "Today", "b", "c+", "d", "e"]);
	});

	test("labels", () => {
		expect(dayLabel("2026-12-20T10:00:00Z", now)).toBe("Sun 20 Dec");
		expect(repliesLabel(1)).toBe("1 reply");
		expect(repliesLabel(4)).toBe("4 replies");
		expect(headTitle({ kind: "channel", name: "shed" })).toBe("# shed");
		expect(composerPlaceholder({ kind: "channel", name: "shed" })).toBe("Message #shed");
		expect(composerPlaceholder({ kind: "dm", name: "Hannah Lee" })).toBe("Message Hannah Lee");
	});

	test("pinned and thread roots", () => {
		const list = [msg({ id: "a", pinnedAt: "2026-12-29T00:00:00Z" }), msg({ id: "b", pinnedAt: "2026-12-30T00:00:00Z" }), msg({ id: "c", replies: 2 })];
		expect(pinnedOf(list).map((m) => m.id)).toEqual(["b", "a"]);
		expect(threadRoots([{ conversation: conv({}), messages: list }], ME).map((t) => t.message.id)).toEqual(["c"]);
	});

	test("Up in an empty composer edits your last message; anything else leaves the key alone", () => {
		let edited = 0;
		let prevented = 0;
		const key = (over: Partial<{ key: string; altKey: boolean; shiftKey: boolean }> = {}) => ({ key: "ArrowUp", altKey: false, shiftKey: false, preventDefault: () => void prevented++, ...over });
		const edit = () => void edited++;
		editLastKey(key(), "", edit);
		expect([edited, prevented]).toEqual([1, 1]);
		editLastKey(key(), "draft", edit);
		editLastKey(key({ shiftKey: true }), "", edit);
		editLastKey(key({ altKey: true }), "", edit);
		editLastKey(key({ key: "ArrowDown" }), "", edit);
		editLastKey(key(), "", undefined);
		expect([edited, prevented]).toEqual([1, 1]);
	});
});

describe("conversationProject", () => {
	test("the linked project, else a project channel's own, else none", () => {
		expect(conversationProject(conv({ linkedRefs: ["project:p2"] }))).toBe("p2");
		expect(conversationProject(conv({ visibility: "project" }))).toBe("p1");
		expect(conversationProject(conv({}))).toBeNull();
	});
});

describe("pullRefs", () => {
	test("pull references and GitHub pull links, once each, in order", () => {
		const body = "See https://github.com/holm/shed-plans/pull/4 and [[pr:shed-plans::12]](#12 Roof) and again https://github.com/holm/shed-plans/pull/4";
		expect(pullRefs(body).map((p) => [p.key, p.label])).toEqual([
			["shed-plans#4", null],
			["shed-plans#12", "#12 Roof"],
		]);
		expect(pullRefs("no pulls here")).toEqual([]);
	});
});
