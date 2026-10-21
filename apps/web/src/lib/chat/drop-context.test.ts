// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { WorkRef } from "@yard/shared/ui";
import type { ChatController } from "./chat.svelte.ts";

/* What a chat composer does with a drop: blocks, prototypes, docs and canvases become context once each, other things are refused. */

async function chat(): Promise<ChatController> {
	const { ChatController } = await import("./chat.svelte.ts");
	return new ChatController({ user: () => ({ id: "u" }) } as never, "chat-1");
}
const ref = (kind: WorkRef["kind"], id: string, extra: Partial<WorkRef> = {}): WorkRef => ({ kind, id, label: id, ...extra });

describe("dropIntoChat", () => {
	test("a block, a doc and a canvas tab become chips; the same one twice is one chip", async () => {
		const { dropIntoChat } = await import("./drop-context.ts");
		const c = await chat();
		const refused = dropIntoChat(c, [ref("block", "b1", { sheetId: "s1" }), ref("block", "b1"), ref("doc", "d1"), ref("doc", "d1"), ref("canvas", "s2"), ref("monitor", "m1")]);
		expect(refused).toEqual([]);
		expect(c.context.map((b) => b.id)).toEqual(["b1"]);
		expect(c.context[0]!.sheetId).toBe("s1");
		expect(c.dropped.map((d) => `${d.kind}:${d.id}`)).toEqual(["doc:d1", "canvas:s2"]);
		expect(c.monitors.map((m) => m.id)).toEqual(["m1"]);
	});

	test("a prototype is a block: it becomes a chip, not a refusal", async () => {
		const { dropIntoChat } = await import("./drop-context.ts");
		const c = await chat();
		const refused = dropIntoChat(c, [ref("prototype", "p1", { sheetId: null, blockType: "prototype" })]);
		expect(refused).toEqual([]);
		expect(c.context.map((b) => `${b.id}:${b.sheetId}`)).toEqual(["p1:null"]);
	});

	test("removing a chip takes it out; other kinds are returned as refused", async () => {
		const { dropIntoChat } = await import("./drop-context.ts");
		const c = await chat();
		const refused = dropIntoChat(c, [ref("doc", "d1"), ref("block", "b1"), ref("project", "p1")]);
		expect(refused.map((r) => r.kind)).toEqual(["project"]);
		c.removeContext("d1");
		c.removeContext("b1");
		expect(c.dropped).toEqual([]);
		expect(c.context).toEqual([]);
	});

	test("a workspace file goes with the next message as an attachment, once", async () => {
		const { dropIntoChat } = await import("./drop-context.ts");
		const c = await chat();
		const refused = dropIntoChat(c, [ref("file", "uploads/brief.pdf", { label: "brief.pdf", path: "uploads/brief.pdf" }), ref("file", "uploads/brief.pdf", { label: "brief.pdf", path: "uploads/brief.pdf" })]);
		expect(refused).toEqual([]);
		expect(c.attachments.map((a) => `${a.name}:${a.path}`)).toEqual(["brief.pdf:~/workspace/uploads/brief.pdf"]);
	});

	test("a repository's file is read in the workspace's clone; one of a repository that is not mounted is refused", async () => {
		const { dropIntoChat } = await import("./drop-context.ts");
		const c = await chat();
		const slug = (repoId: string) => (repoId === "r1" ? "atlas" : undefined);
		const refused = dropIntoChat(c, [ref("file", "r1:src/a.ts", { label: "a.ts", repoId: "r1", path: "src/a.ts" }), ref("file", "r2:src/b.ts", { label: "b.ts", repoId: "r2", path: "src/b.ts" })], slug);
		expect(refused.map((r) => r.id)).toEqual(["r2:src/b.ts"]);
		expect(c.attachments.map((a) => a.path)).toEqual(["~/workspace/repos/atlas/src/a.ts"]);
	});
});
