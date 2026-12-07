import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ConversationDto, ConversationMessageDto } from "@yard/shared/contract";
import { runner, workspace } from "../../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../../testing/harness.ts";
import { resolveContext } from "@yard/shared/entity";
import { DocsHost } from "./context-host.ts";
import { conversationContext, conversationMarkdown, conversationSlug, type WrittenMessage } from "./conversation-context.ts";

const msg = (seq: number, author: string, body: string, extra: Partial<WrittenMessage> = {}): WrittenMessage => ({
	id: `m${seq}`,
	seq,
	threadRootId: null,
	createdAt: `2026-12-03T09:${String(seq).padStart(2, "0")}:00.000Z`,
	deletedAt: null,
	author,
	body,
	attachments: [],
	...extra,
});

describe("the conversation file", () => {
	test("author, time and text; replies indented under their message", () => {
		const text = conversationMarkdown("#design", { kind: "selected", seqs: [1] }, [
			{ message: msg(1, "Alex Kim", "Which font?\nInter or Geist"), depth: 0 },
			{ message: msg(2, "Mia Chen", "Inter", { threadRootId: "m1", attachments: ["files/a.png"] }), depth: 1 },
		]);
		expect(text).toContain("# #design");
		expect(text).toContain("- **Alex Kim** · 2026-12-03 09:01: Which font?\n  Inter or Geist");
		expect(text).toContain("    - **Mia Chen** · 2026-12-03 09:02 · reply: Inter\n      [file: files/a.png]");
	});

	test("a name as a file name", () => {
		expect(conversationSlug("#Design Review!")).toBe("design-review");
	});
});

describe("a conversation given as context", () => {
	let t: TestApp;
	let alex: TestUser;
	let mia: TestUser;
	let sam: TestUser;
	let wsId: string;
	let otherWsId: string;
	let channel: ConversationDto;
	const sent: ConversationMessageDto[] = [];

	const json = async <T>(res: Response | Promise<Response>) => (await (await res).json()) as T;

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
		const join = async (email: string, name: string) => {
			const created = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email, role: "member" })).json()) as { url: string };
			const person = await t.signUp(email, name);
			await person.post(`/v1/invites/${created.url.split("/invite/")[1]}/accept`, {});
			return person;
		};
		mia = await join("mia@northport.dev", "Mia Chen");
		sam = await join("sam@northport.dev", "Sam Ruiz");
		const [host] = await t.deps.db.insert(runner).values({ orgId, scope: "org", name: "northport-01", tokenHash: "hash", version: "0.23.0" }).returning();
		const [ws, other] = await t.deps.db
			.insert(workspace)
			.values([
				{ orgId, slug: "shop", name: "Shop", status: "ready", runnerId: host!.id, createdBy: alex.id },
				{ orgId, slug: "lab", name: "Lab", status: "ready", runnerId: host!.id, createdBy: alex.id },
			])
			.returning();
		wsId = ws!.id;
		otherWsId = other!.id;
		channel = await json<ConversationDto>(alex.post(`/v1/workspaces/${wsId}/conversations`, { kind: "dm", members: [mia.id] }));
		for (const body of ["one", "two", "three", "four"]) sent.push(await json<ConversationMessageDto>(alex.post(`/v1/conversations/${channel.id}/messages`, { body })));
		sent.push(await json<ConversationMessageDto>(mia.post(`/v1/conversations/${channel.id}/messages`, { body: "reply to two", threadRootId: sent[1]!.id })));
	});
	afterAll(() => t.close());

	const lines = (text: string) => text.split("\n").filter((l) => l.includes("**"));

	test("exactly the messages of the range, with the thread of each", async () => {
		const recent = await conversationContext(t.deps.db, { userId: mia.id, workspaceId: wsId }, { id: channel.id, range: { kind: "recent", count: 3 } });
		expect(lines(recent!.text).map((l) => l.split(": ").slice(1).join(": "))).toEqual(["two", "reply to two", "three", "four"]);
		expect(recent!.path).toStartWith("conversations/alex-kim-");

		const thread = await conversationContext(t.deps.db, { userId: alex.id, workspaceId: wsId }, { id: channel.id, range: { kind: "thread", seq: sent[4]!.seq } });
		expect(lines(thread!.text)).toHaveLength(2);
		expect(lines(thread!.text)[1]).toStartWith("    - **Mia Chen**");

		const picked = await conversationContext(t.deps.db, { userId: alex.id, workspaceId: wsId }, { id: channel.id, range: { kind: "selected", seqs: [sent[0]!.seq, sent[3]!.seq] } });
		expect(lines(picked!.text).map((l) => l.split(": ").at(-1))).toEqual(["one", "four"]);

		const from = await conversationContext(t.deps.db, { userId: alex.id, workspaceId: wsId }, { id: channel.id, range: { kind: "from", seq: sent[2]!.seq } });
		expect(lines(from!.text).map((l) => l.split(": ").at(-1))).toEqual(["three", "four"]);

		// No range chosen: the last 50.
		const all = await conversationContext(t.deps.db, { userId: alex.id, workspaceId: wsId }, { id: channel.id });
		expect(lines(all!.text)).toHaveLength(5);
	});

	test("resolved as context: the member's plan has its file; someone not in it gets it left out, unnamed", async () => {
		const plan = (userId: string) =>
			resolveContext([{ kind: "conversation", id: channel.id, label: "Alex Kim", range: { kind: "recent", count: 2 } }], new DocsHost(() => null, { home: null, generate: (ref) => conversationContext(t.deps.db, { userId, workspaceId: wsId }, ref) }));
		const mine = await plan(mia.id);
		expect(mine.generated).toHaveLength(1);
		expect(lines(mine.generated[0]!.text)).toHaveLength(2);
		const theirs = await plan(sam.id);
		expect(theirs.items).toEqual([]);
		expect(theirs.generated).toEqual([]);
		expect(theirs.leftOut.map((l) => l.reason)).toEqual(["missing"]);
	});

	test("someone not in it, or another workspace: nothing", async () => {
		expect(await conversationContext(t.deps.db, { userId: sam.id, workspaceId: wsId }, { id: channel.id })).toBeNull();
		expect(await conversationContext(t.deps.db, { userId: alex.id, workspaceId: otherWsId }, { id: channel.id })).toBeNull();
		expect(await conversationContext(t.deps.db, { userId: alex.id, workspaceId: wsId }, { id: "cnv_missing" })).toBeNull();
	});
});
