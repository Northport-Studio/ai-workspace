import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ConversationDto, ConversationMessageDto, ConversationMessages, InboxDto, LinksDto, MessageFiles, SearchResults } from "@yard/shared/contract";
import { createTestApp, json, type TestApp, type TestUser } from "../testing/harness.ts";

describe("messages between people", () => {
	let t: TestApp;
	let alex: TestUser;
	let mia: TestUser;
	let sam: TestUser;
	let wsId: string;
	const events: Record<string, { name: string; payload: unknown }[]> = {};

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		const orgId = await t.createOrg(alex, "Northport");
		mia = await t.addMember(alex, orgId, "mia@northport.dev", "Mia Chen");
		sam = await t.addMember(alex, orgId, "sam@northport.dev", "Sam Ruiz");
		wsId = await t.addWorkspace(orgId, alex, { slug: "shop", name: "Shop", runnerId: await t.addRunner(orgId, { name: "northport-01" }) });
		for (const person of [alex, mia, sam]) {
			events[person.id] = [];
			t.deps.broker.subscribe(`user:${person.id}`, { send: (text) => events[person.id]!.push(JSON.parse(text)) });
		}
	});
	afterAll(() => t.close());

	test("a direct message: the other person sees it live with an unread count; someone outside never sees it", async () => {
		const dm = await json<ConversationDto>(alex.post(`/v1/workspaces/${wsId}/conversations`, { kind: "dm", members: [mia.id] }));
		expect(dm.name).toBe("Mia Chen");
		// The same people again: the same conversation.
		expect((await json<ConversationDto>(alex.post(`/v1/workspaces/${wsId}/conversations`, { kind: "dm", members: [mia.id] }))).id).toBe(dm.id);

		const sent = await json<ConversationMessageDto>(alex.post(`/v1/conversations/${dm.id}/messages`, { body: `Look at [[doc:doc_0123456789abcdefghjkmnpqrs]](Brief), [[person:${mia.id}]](Mia)` }));
		expect(sent.seq).toBe(1);
		expect(events[mia.id]!.some((e) => e.name === "conversation.message")).toBe(true);
		expect(events[sam.id]!.some((e) => e.name === "conversation.message")).toBe(false);

		const mine = await json<ConversationDto[]>(mia.get(`/v1/workspaces/${wsId}/conversations`));
		expect(mine.find((c) => c.id === dm.id)?.unread).toBe(1);
		expect((await sam.get(`/v1/conversations/${dm.id}`)).status).toBe(404);
		expect((await sam.get(`/v1/conversations/${dm.id}/messages`)).status).toBe(404);
		expect((await sam.post(`/v1/conversations/${dm.id}/messages`, { body: "hi" })).status).toBe(404);
		expect(await json<ConversationDto[]>(sam.get(`/v1/workspaces/${wsId}/conversations`))).toEqual([]);

		await mia.post(`/v1/conversations/${dm.id}/read`, { seq: 1 });
		expect((await json<ConversationDto[]>(mia.get(`/v1/workspaces/${wsId}/conversations`))).find((c) => c.id === dm.id)?.unread).toBe(0);

		// Its links: from the message to the doc and to Mia, seen only by its members.
		const asAlex = await json<LinksDto>(alex.get(`/v1/workspaces/${wsId}/links?ref=doc:doc_0123456789abcdefghjkmnpqrs`));
		expect(asAlex.incoming.map((l) => l.from.key)).toEqual([`conversation-message:${sent.id}`]);
		const asSam = await json<LinksDto>(sam.get(`/v1/workspaces/${wsId}/links?ref=doc:doc_0123456789abcdefghjkmnpqrs`));
		expect(asSam.incoming).toEqual([]);

		// Search: Mia finds it, Sam does not.
		const found = (person: TestUser) => json<SearchResults>(person.get(`/v1/workspaces/${wsId}/search?q=look`));
		expect((await found(mia)).results.map((r) => r.ref)).toContain(`conversation-message:${sent.id}`);
		expect((await found(sam)).results.map((r) => r.ref)).not.toContain(`conversation-message:${sent.id}`);

		// Mia's Inbox has the mention once (not again as a plain message); Sam's has nothing.
		const inbox = await json<InboxDto>(mia.get(`/v1/workspaces/${wsId}/inbox`));
		expect(inbox.items.filter((i) => i.ref === `conversation-message:${sent.id}`).map((i) => i.kind)).toEqual(["mention"]);
		expect((await json<InboxDto>(sam.get(`/v1/workspaces/${wsId}/inbox`))).items).toEqual([]);
	});

	test("only the author edits or deletes a message; a deleted one leaves search and links", async () => {
		const channel = await json<ConversationDto>(alex.post(`/v1/workspaces/${wsId}/conversations`, { kind: "channel", name: "#launch", members: [mia.id] }));
		expect(channel.name).toBe("launch");
		const sent = await json<ConversationMessageDto>(alex.post(`/v1/conversations/${channel.id}/messages`, { body: "Ship [[task:tsk_0123456789abcdefghjkmnpqrs]](T-1) friday" }));
		expect((await mia.patch(`/v1/conversation-messages/${sent.id}`, { body: "changed" })).status).toBe(403);
		expect((await mia.delete(`/v1/conversation-messages/${sent.id}`)).status).toBe(403);
		// Pinning is for any member.
		expect((await json<ConversationMessageDto>(mia.patch(`/v1/conversation-messages/${sent.id}`, { pinned: true }))).pinnedAt).not.toBeNull();
		const edited = await json<ConversationMessageDto>(alex.patch(`/v1/conversation-messages/${sent.id}`, { body: "Ship it monday" }));
		expect(edited.editedAt).not.toBeNull();
		expect((await json<LinksDto>(alex.get(`/v1/workspaces/${wsId}/links?ref=task:tsk_0123456789abcdefghjkmnpqrs`))).incoming).toEqual([]);
		expect((await json<SearchResults>(alex.get(`/v1/workspaces/${wsId}/search?q=monday`))).results.map((r) => r.ref)).toEqual([`conversation-message:${sent.id}`]);
		expect((await alex.delete(`/v1/conversation-messages/${sent.id}`)).status).toBe(200);
		const page = await json<ConversationMessages>(mia.get(`/v1/conversations/${channel.id}/messages`));
		expect(page.messages.map((m) => [m.body, !!m.deletedAt])).toEqual([["", true]]);
		expect((await json<SearchResults>(alex.get(`/v1/workspaces/${wsId}/search?q=monday`))).results).toEqual([]);

		// Sam joins the channel: from then on they read it and find its messages.
		const later = await json<ConversationMessageDto>(mia.post(`/v1/conversations/${channel.id}/messages`, { body: "Welcome aboard" }));
		expect((await json<SearchResults>(sam.get(`/v1/workspaces/${wsId}/search?q=welcome`))).results).toEqual([]);
		await alex.post(`/v1/conversations/${channel.id}/members`, { members: [sam.id] });
		expect((await json<SearchResults>(sam.get(`/v1/workspaces/${wsId}/search?q=welcome`))).results.map((r) => r.ref)).toEqual([`conversation-message:${later.id}`]);
	});

	test("a message quoting a doc passage links to the doc with that passage; one message is read by its members only", async () => {
		const doc = "doc:doc_quoted0123456789abcdefgh";
		const channel = await json<ConversationDto>(alex.post(`/v1/workspaces/${wsId}/conversations`, { kind: "channel", name: "#quotes", members: [mia.id] }));
		const sent = await json<ConversationMessageDto>(alex.post(`/v1/conversations/${channel.id}/messages`, { body: `> Ship the export queue\n> before the freeze\n\n[[${doc}]](Launch plan)\n\nCan we?` }));
		const quoteOf = async () => (await json<LinksDto>(alex.get(`/v1/workspaces/${wsId}/links?ref=${doc}`))).incoming.map((l) => [l.from.key, l.quote]);
		expect(await quoteOf()).toEqual([[`conversation-message:${sent.id}`, "Ship the export queue before the freeze"]]);
		// Edited to quote another passage: the link keeps the new one.
		await alex.patch(`/v1/conversation-messages/${sent.id}`, { body: `> Only the freeze\n\n[[${doc}]](Launch plan)` });
		expect(await quoteOf()).toEqual([[`conversation-message:${sent.id}`, "Only the freeze"]]);

		const one = await json<ConversationMessageDto>(mia.get(`/v1/conversation-messages/${sent.id}`));
		expect([one.id, one.conversationId]).toEqual([sent.id, channel.id]);
		expect((await sam.get(`/v1/conversation-messages/${sent.id}`)).status).toBe(404);
	});

	test("threads and reactions", async () => {
		const channel = await json<ConversationDto>(alex.post(`/v1/workspaces/${wsId}/conversations`, { kind: "channel", name: "frontend", members: [mia.id] }));
		const root = await json<ConversationMessageDto>(alex.post(`/v1/conversations/${channel.id}/messages`, { body: "Which font?" }));
		await mia.post(`/v1/conversations/${channel.id}/messages`, { body: "Inter", threadRootId: root.id });
		await mia.post(`/v1/conversations/${channel.id}/messages`, { body: "Inter, decided", threadRootId: root.id, alsoInChannel: true });
		const main = await json<ConversationMessages>(alex.get(`/v1/conversations/${channel.id}/messages`));
		expect(main.messages.map((m) => m.body)).toEqual(["Which font?", "Inter, decided"]);
		expect(main.messages[0]!.replies).toBe(2);
		const thread = await json<ConversationMessages>(alex.get(`/v1/conversations/${channel.id}/messages?thread=${root.id}`));
		expect(thread.messages.map((m) => m.body)).toEqual(["Which font?", "Inter", "Inter, decided"]);
		const reacted = await json<ConversationMessageDto>(mia.post(`/v1/conversation-messages/${root.id}/reactions`, { emoji: "👍" }));
		expect(reacted.reactions).toEqual([{ emoji: "👍", count: 1, mine: true }]);
		expect((await json<ConversationMessageDto>(mia.post(`/v1/conversation-messages/${root.id}/reactions`, { emoji: "👍" }))).reactions).toEqual([]);
		// A file outside the conversation's folder is refused.
		expect((await alex.post(`/v1/conversations/${channel.id}/messages`, { body: "", attachments: ["uploads/other.png"] })).status).toBe(400);
		expect((await alex.post(`/v1/conversations/${channel.id}/messages`, { body: "", attachments: [`uploads/messages/${channel.id}/shot.png`] })).status).toBe(200);
		// Files lists it under Messages for the channel's members only.
		const listed = (person: TestUser) => json<MessageFiles>(person.get(`/v1/workspaces/${wsId}/message-files`));
		expect((await listed(mia)).files.map((f) => [f.path, f.conversation.name, f.by.name])).toEqual([[`uploads/messages/${channel.id}/shot.png`, "frontend", "Alex Kim"]]);
		expect((await listed(sam)).files).toEqual([]);
	});

	test("pins of the whole channel and search in it, for its members only", async () => {
		const channel = await json<ConversationDto>(alex.post(`/v1/workspaces/${wsId}/conversations`, { kind: "channel", name: "release", members: [mia.id] }));
		const first = await json<ConversationMessageDto>(alex.post(`/v1/conversations/${channel.id}/messages`, { body: "Release notes 100% ready" }));
		for (let i = 0; i < 5; i++) await mia.post(`/v1/conversations/${channel.id}/messages`, { body: `filler ${i}` });
		const reply = await json<ConversationMessageDto>(mia.post(`/v1/conversations/${channel.id}/messages`, { body: "Release date: Friday", threadRootId: first.id }));
		const gone = await json<ConversationMessageDto>(alex.post(`/v1/conversations/${channel.id}/messages`, { body: "Release is cancelled" }));
		await mia.patch(`/v1/conversation-messages/${first.id}`, { pinned: true });
		await mia.patch(`/v1/conversation-messages/${reply.id}`, { pinned: true });
		await alex.patch(`/v1/conversation-messages/${gone.id}`, { pinned: true });
		await alex.delete(`/v1/conversation-messages/${gone.id}`);

		// The first message is not on a page of 2, but its pin is listed; the deleted one is not.
		expect((await json<ConversationMessages>(alex.get(`/v1/conversations/${channel.id}/messages?limit=2`))).messages.map((m) => m.id)).not.toContain(first.id);
		const pins = await json<ConversationMessages>(alex.get(`/v1/conversations/${channel.id}/pins`));
		expect(pins.messages.map((m) => m.id)).toEqual([reply.id, first.id]);

		const search = (person: TestUser, q: string) => person.get(`/v1/conversations/${channel.id}/search?q=${encodeURIComponent(q)}`);
		expect((await json<ConversationMessages>(search(alex, "release"))).messages.map((m) => m.id)).toEqual([reply.id, first.id]);
		// `%` is matched as itself.
		expect((await json<ConversationMessages>(search(alex, "100%"))).messages.map((m) => m.id)).toEqual([first.id]);
		expect((await json<ConversationMessages>(search(alex, "%"))).messages.map((m) => m.id)).toEqual([first.id]);
		expect((await search(alex, " ")).status).toBe(400);
		expect((await search(sam, "release")).status).toBe(404);
		expect((await sam.get(`/v1/conversations/${channel.id}/pins`)).status).toBe(404);
	});
});

describe("an item's conversation (W10)", () => {
	let t: TestApp;
	let alex: TestUser;
	let mia: TestUser;
	let outsider: TestUser;
	let wsId: string;

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		const orgId = await t.createOrg(alex, "Northport");
		mia = await t.addMember(alex, orgId, "mia@northport.dev", "Mia Chen");
		outsider = await t.signUp("out@elsewhere.dev");
		await t.createOrg(outsider, "Elsewhere");
		wsId = await t.addWorkspace(orgId, alex, { slug: "shop", name: "Shop", key: "SHOP" });
	});
	afterAll(() => t.close());

	test("is made once, named after the item, open to the project and hidden from other orgs", async () => {
		const made = await json<{ id: string }>(alex.post(`/v1/projects/${wsId}/items`, { title: "Checkout copy" }));
		const conv = await json<ConversationDto>(alex.get(`/v1/items/${made.id}/conversation`));
		expect(conv.kind).toBe("item");
		expect(conv.name).toBe("Checkout copy");
		expect((await json<ConversationDto>(mia.get(`/v1/items/${made.id}/conversation`))).id).toBe(conv.id);

		const sent = await json<ConversationMessageDto>(alex.post(`/v1/conversations/${conv.id}/messages`, { body: "Copy is in the brief" }));
		const page = await json<ConversationMessages>(mia.get(`/v1/conversations/${conv.id}/messages`));
		expect(page.messages.map((m) => m.id)).toEqual([sent.id]);

		expect((await outsider.get(`/v1/items/${made.id}/conversation`)).status).toBe(404);
		expect((await outsider.get(`/v1/conversations/${conv.id}/messages`)).status).toBe(404);
	});
});
