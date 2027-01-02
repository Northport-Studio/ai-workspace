// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { WorkRef } from "@yard/shared/ui";

/* What a chat composer does with a drop: nothing is refused; what is not part of the chat's place is attached as a link. */

/** A fresh chat, and the drop into it. */
async function chat() {
	const [{ ChatController }, { dropIntoChat }] = await Promise.all([import("./chat.svelte.ts"), import("./drop-context.ts")]);
	return { c: new ChatController({ user: () => ({ id: "u" }) } as never, "chat-1"), dropIntoChat };
}
const ref = (kind: WorkRef["kind"], id: string, extra: Partial<WorkRef> = {}): WorkRef => ({ kind, id, label: id, ...extra });

describe("dropIntoChat", () => {
	test("a block, a doc and a canvas tab become chips; the same one twice is one chip; a prototype is a block", async () => {
		const { c, dropIntoChat } = await chat();
		dropIntoChat(c, [ref("block", "b1", { sheetId: "s1" }), ref("block", "b1"), ref("doc", "d1"), ref("doc", "d1"), ref("canvas", "s2"), ref("monitor", "m1")]);
		expect(c.context.map((b) => b.id)).toEqual(["b1"]);
		expect(c.context[0]!.sheetId).toBe("s1");
		expect(c.dropped.map((d) => `${d.kind}:${d.id}`)).toEqual(["doc:d1", "canvas:s2"]);
		expect(c.monitors.map((m) => m.id)).toEqual(["m1"]);
		dropIntoChat(c, [ref("prototype", "p1", { sheetId: null, blockType: "prototype" })]);
		expect(c.context.map((b) => `${b.id}:${b.sheetId}`)).toEqual(["b1:s1", "p1:null"]);
	});

	test("nothing is refused: a project, a goal and a repository are attached as links", async () => {
		const { c, dropIntoChat } = await chat();
		dropIntoChat(c, [ref("project", "ctr_1"), ref("goal", "gol_1"), ref("repo", "x", { repoId: "rep_1" })]);
		expect(c.dropped.map((d) => `${d.kind}:${d.id}`)).toEqual(["project:ctr_1", "goal:gol_1", "repo:rep_1"]);
	});

	test("in a project's room, what the project holds is its own and the rest is marked as from elsewhere", async () => {
		const { c, dropIntoChat } = await chat();
		const room = { kind: "project" as const, id: "ctr_1" };
		dropIntoChat(c, [ref("block", "b1", { sheetId: null }), ref("block", "b2", { sheetId: null }), ref("doc", "d1"), ref("prototype", "p1", { sheetId: null })], room, { blocks: new Set(["b1"]) });
		expect(c.context.map((b) => `${b.id}:${b.from ?? "own"}`)).toEqual(["b1:own", "b2:the workspace", "p1:Prototypes"]);
		expect(c.dropped.map((d) => `${d.id}:${d.from}`)).toEqual(["d1:Docs"]);
	});

	test("removing a chip takes it out", async () => {
		const { c, dropIntoChat } = await chat();
		dropIntoChat(c, [ref("doc", "d1"), ref("block", "b1"), ref("project", "p1")]);
		c.removeContext("d1");
		c.removeContext("b1");
		c.removeContext("p1");
		expect(c.dropped).toEqual([]);
		expect(c.context).toEqual([]);
	});

	test("a workspace file goes with the next message as an attachment, once", async () => {
		const { c, dropIntoChat } = await chat();
		const refused = dropIntoChat(c, [ref("file", "uploads/brief.pdf", { label: "brief.pdf", path: "uploads/brief.pdf" }), ref("file", "uploads/brief.pdf", { label: "brief.pdf", path: "uploads/brief.pdf" })]);
		expect(refused).toEqual([]);
		expect(c.attachments.map((a) => `${a.name}:${a.path}`)).toEqual(["brief.pdf:~/workspace/uploads/brief.pdf"]);
	});

	test("a repository's file is read in the workspace's clone; one of a repository that is not mounted is refused", async () => {
		const { c, dropIntoChat } = await chat();
		const slug = (repoId: string) => (repoId === "r1" ? "atlas" : undefined);
		const refused = dropIntoChat(c, [ref("file", "r1:src/a.ts", { label: "a.ts", repoId: "r1", path: "src/a.ts" }), ref("file", "r2:src/b.ts", { label: "b.ts", repoId: "r2", path: "src/b.ts" })], null, {}, slug);
		expect(refused.map((r) => r.id)).toEqual(["r2:src/b.ts"]);
		expect(c.attachments.map((a) => a.path)).toEqual(["~/workspace/repos/atlas/src/a.ts"]);
	});
});
