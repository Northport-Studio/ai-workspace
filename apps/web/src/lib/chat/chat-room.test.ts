// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { inRoom, roomOf, sectionOf } from "./chat-room.ts";

const workspace = { name: "useyard.app", org: "Northport Studio" };

describe("roomOf", () => {
	test("with no place open what is asked starts a project", () => {
		const room = roomOf({ workspace });
		expect(room).toMatchObject({ kind: "project", id: null, tag: "New project" });
		expect(room.placeholder).toBe("Ask, and it starts a project…");
	});

	test("a project is its own room", () => {
		const project = { id: "ctr_1", title: "Fix invite emails", repos: 2, blocks: 1 };
		const room = roomOf({ workspace, project });
		expect(room).toMatchObject({ kind: "project", tag: "Project", id: "ctr_1", placeholder: "Message the Fix invite emails project…", back: false });
		expect(room.reads).toEqual({ what: "this project", after: ": 2 repositories, 1 block." });
		expect(room.path.map((p) => p.label)).toEqual(["useyard.app", "Projects", "Fix invite emails"]);
	});

	test("a canvas and a doc are rooms of their own", () => {
		expect(roomOf({ workspace, canvas: { id: "sht_1", name: "Dev" } })).toMatchObject({ kind: "canvas", tag: "Canvas", placeholder: "Message the Dev canvas…" });
		expect(roomOf({ workspace, doc: { id: "doc_1", title: "Pricing notes" } })).toMatchObject({ kind: "doc", tag: "Doc" });
	});

	test("a block's chat beats the place and goes back", () => {
		const prototype = roomOf({ workspace, canvas: { id: "sht_1", name: "Dev" }, log: { blockId: "b1", kind: "prototype", title: "Onboarding flow" } });
		expect(prototype).toMatchObject({ kind: "prototype", tag: "Prototype", back: true, placeholder: "Message the Onboarding flow prototype…" });
		expect(prototype.path.map((p) => p.label)).toEqual(["useyard.app", "Dev", "Onboarding flow"]);
		expect(roomOf({ workspace, log: { blockId: "b2", kind: "stat", title: "Runs" } })).toMatchObject({ kind: "canvas", tag: "Stat", back: true });
	});

	test("a goal's and an investigation's chat are pinned to their page: no back arrow", () => {
		expect(roomOf({ workspace, log: { blockId: "gol_1", kind: "goal", title: "Launch" } })).toMatchObject({ kind: "goal", tag: "Goal", back: false });
		expect(roomOf({ workspace, log: { blockId: "investigation:sht_2", kind: "investigation", title: "Why?" } })).toMatchObject({ tag: "Research project", back: false });
	});
});

describe("intro", () => {
	const canvas = { id: "sht_1", name: "Dev" };
	test("every room opens with its own line, naming the place", () => {
		expect(roomOf({ workspace, project: { id: "ctr_1", title: "Fix invite emails" } }).intro).toBe('Project agent for "Fix invite emails". I work only inside this project\'s worktrees.');
		expect(roomOf({ workspace, doc: { id: "doc_1", title: "Pricing notes" } }).intro).toBe('Doc agent for "Pricing notes". I read and edit this doc, and what you attach to the message.');
		expect(roomOf({ workspace, canvas }).intro).toBe('Canvas agent for "Dev". I read and arrange this canvas\'s blocks. Each project and block has its own agent and chat.');
		expect(roomOf({ workspace, canvas, log: { blockId: "b1", kind: "prototype", title: "Onboarding flow" } }).intro).toBe('The agent of "Onboarding flow". It works on this block only. What it does shows here.');
		expect(roomOf({ workspace, log: { blockId: "b2", kind: "stat", title: "Runs" } }).intro).toBe('The agent of "Runs". It works on this block only. What it does shows here.');
		expect(roomOf({ workspace, log: { blockId: "gol_1", kind: "goal", title: "Launch" } }).intro).toBe("This goal's agent. It asks one question at a time, writes every answer into goal.md and follows the stages. What you write here changes the plan.");
		expect(roomOf({ workspace, log: { blockId: "investigation:sht_2", kind: "investigation", title: "Why?" } }).intro).toBe("This project's agent. It reads the repositories, changes no code and posts what it finds to this tab. Ask a follow-up here.");
	});
});

describe("inRoom", () => {
	test("a project holds its linked blocks and repositories, nothing else", () => {
		const room = { kind: "project" as const, id: "ctr_1" };
		const has = { blocks: new Set(["b1"]), repos: new Set(["rep_1"]) };
		expect(inRoom(room, { kind: "block", id: "b1" }, has)).toBe(true);
		expect(inRoom(room, { kind: "doc", id: "doc_1" }, has)).toBe(false);
		expect(inRoom(room, { kind: "repo", id: "x", repoId: "rep_1" }, has)).toBe(true);
		expect(inRoom(room, { kind: "project", id: "ctr_2" }, has)).toBe(false);
	});

	test("a canvas holds the blocks of its sheet", () => {
		expect(inRoom({ kind: "canvas", id: "sht_1" }, { kind: "block", id: "b", sheetId: "sht_1" })).toBe(true);
		expect(inRoom({ kind: "canvas", id: "sht_1" }, { kind: "doc", id: "doc_1" })).toBe(false);
	});

	test("sections name where a linked thing comes from", () => {
		expect(sectionOf("doc")).toBe("Docs");
		expect(sectionOf("project")).toBe("Projects");
		expect(sectionOf("block")).toBe("Canvas");
	});
});
