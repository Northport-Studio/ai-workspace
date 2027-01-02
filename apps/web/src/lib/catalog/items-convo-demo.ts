/**
 * Demo systems for the item page's wave-8 parts (W7–W19), for the catalog: the item conversation with an agent on a
 * live turn, a composer holding attachments, the Plan tab waiting for approval, the next step bar held by a blocker,
 * prototypes and the Raw view's files. Fake deps only: nothing here reaches the API.
 */
import type { ConversationDto, ConversationMessageDto } from "@yard/shared/contract";
import { ComposerState } from "#lib/composer/composer.svelte.ts";
import { ItemConversation, type ItemAgentChat } from "#lib/items/conversation.svelte.ts";
import type { ItemContainer } from "#lib/items/item.svelte.ts";
import { ItemPlan } from "#lib/items/plan.svelte.ts";
import type { NextStepView } from "#lib/items/pr.svelte.ts";
import type { RawFile } from "#lib/items/raw.svelte.ts";
import type { ScreenProto } from "#lib/items/ItemScreens.svelte";
import { ITEMS_NOW } from "./items-demo.ts";

const ago = (min: number) => new Date(ITEMS_NOW - min * 60_000).toISOString();
const MIA = { id: "u-mia", name: "Mia Lund", image: null };
const SAM = { id: "u-sam", name: "Sam Okafor", image: null };

const CONVERSATION = { id: "cv-demo", workspaceId: "w-demo", kind: "project", name: "Bulk select", containerId: "c-demo", members: [], lastSeq: 3, lastReadSeq: 3, unread: 0, muted: false, lastMessageAt: ago(30), createdAt: ago(300) } as unknown as ConversationDto;

const message = (id: string, min: number, author: typeof MIA, body: string, attachments: string[] = []) =>
	({ id, conversationId: CONVERSATION.id, seq: 1, author, body, attachments, createdAt: ago(min), editedAt: null, deletedAt: null, threadRootId: null, agent: null, reactions: [], replies: 0 }) as unknown as ConversationMessageDto;

const MESSAGES = [
	message("m1", 180, MIA, "Users keep asking for bulk archive. Can we get select-all and a bulk bar into the users table this week?"),
	message("m2", 170, SAM, "Yes. Keep the bar in the table's footer, like in the [[doc:doc_users01]](Users table spec).", ["uploads/bulk-bar-sketch.png"]),
];

/** The agent's finished turn as a run card (W11): what it read, edited and ran. */
const DEMO_ACTIVITY = [
	{ id: "a1", kind: "read", label: "Read UsersTable.svelte", detail: "src/lib/users/UsersTable.svelte", done: true, ok: true },
	{ id: "a2", kind: "edit", label: "Edited UsersTable.svelte", detail: "src/lib/users/UsersTable.svelte", done: true, ok: true, input: JSON.stringify({ file_path: "src/lib/users/UsersTable.svelte", old_string: "<th>Name</th>", new_string: "<th><Checkbox /></th>\n<th>Name</th>\n" }) },
	{ id: "a3", kind: "edit", label: "Wrote selection.ts", detail: "src/lib/users/selection.ts", done: true, ok: true, input: JSON.stringify({ file_path: "src/lib/users/selection.ts", content: "export class Selection {\n\tids = new Set<string>();\n\ttoggle(id: string) {}\n}\n" }) },
	{ id: "a4", kind: "run", label: "Ran bun test src/lib/users", detail: "bun test src/lib/users", done: true, ok: true, output: " 18 pass\n 0 fail\nRan 18 tests" },
];

const AGENT: ItemAgentChat = {
	chatId: "chat-demo",
	messages: [
		{ id: "t1", chatId: "chat-demo", role: "user", author: MIA, text: "Plan it from the spec, then start with the checkbox column.", attachments: [], createdAt: ago(120) },
		{ id: "t2", chatId: "chat-demo", role: "agent", author: null, text: "The plan has two phases: **Selection** (checkbox column, selection state) and **Bulk actions** (shift-click, ⌘A, the bar). The checkbox column and the selection state are in. I am on shift-click ranges now.", attachments: [], createdAt: ago(60), activity: DEMO_ACTIVITY },
		{ id: "t3", chatId: "chat-demo", role: "user", author: MIA, text: "Make shift-click work across pages too.", attachments: [], createdAt: ago(4) },
	],
	live: { text: "Shift-click now keeps the anchor row when the page changes, so a range can span pages. Writing the tests for", step: "Editing src/lib/users/selection.ts" },
	send: async () => true,
};

/** The item conversation: the team's messages, the agent's turns and a turn running. */
export function demoConversation(): ItemConversation {
	const conv = new ItemConversation(
		{
			open: async () => CONVERSATION,
			messages: async () => MESSAGES,
			post: async (_id, body) => message(`m${Date.now()}`, 0, MIA, body.body, body.attachments),
			summaries: async () => [],
		},
		() => AGENT,
		() => "Claude",
	);
	void conv.load({ itemId: "i-demo", containerId: "c-demo" });
	return conv;
}

/** A composer with an image upload in flight, a file from Files, a linked doc and a pasted link. */
export function demoComposer(text = "Here is the sketch and the spec. Keep the bar in the footer.", attach = true): ComposerState {
	const c = new ComposerState({ upload: () => new Promise(() => {}), preview: () => null });
	c.input(text, null);
	if (!attach) return c;
	if (typeof File !== "undefined") c.addFiles([new File([new Uint8Array(48_000)], "bulk-bar-sketch.png", { type: "image/png" })]);
	c.addPath("src/lib/users/UsersTable.svelte");
	c.link({ type: "doc", ref: "doc:doc_users01", title: "Users table spec" });
	c.link({ type: "link", ref: "https://example.invalid/design/bulk", title: "example.invalid/design/bulk", href: "https://example.invalid/design/bulk" });
	return c;
}

const DEMO_SPEC = "# Bulk select in the users table\n\nPeople pick rows with checkboxes, shift-click and ⌘A, then Assign, Archive or Delete them at once.\n\n## Approach\n\n`UsersTable.svelte` keeps the picked ids; the bar in the footer shows once one is picked.\n\n## Acceptance criteria\n\n### Picking rows\n\n- [x] (must) Every row has a checkbox #table\n- [x] (must) The header checkbox selects the page #table\n- [ ] (must) Shift-click selects a range of rows #keyboard\n- [ ] (should) ⌘A selects every row on the page #keyboard\n\n### The bar\n\n- [ ] (must) The bulk bar shows Assign, Archive and Delete #bar\n\n## Out of scope\n\nPicking rows across pages.\n";

/** The Plan tab, waiting for approval, on the demo box. */
export function demoPlan(container: () => ItemContainer | null): ItemPlan {
	const wait = async () => ({ itemId: "i-demo", outcome: "started", containerId: "c-demo", queueEntry: null }) as never;
	return new ItemPlan({ approve: wait, requestChanges: wait, skip: async () => {}, restore: async () => {}, spec: async () => DEMO_SPEC }, () => ({ id: "i-demo", statusReason: "plan_approval" }), container);
}

/** The next step bar on a reviewed box whose merge waits for an item in another project. */
export function demoNextStep(): NextStepView {
	const blocked = "The merge waits for INF-7 to be done: it blocks this merge.";
	return {
		bar: { kind: "review", head: "Ready for review", text: "northport/web#482 is open and its checks passed." },
		actions: [
			{ id: "merge", label: "Merge", primary: true, reason: blocked },
			{ id: "queue", label: "Add to merge queue" },
			{ id: "view-prs", label: "View pull request" },
			{ id: "close", label: "Close" },
		],
		blocked,
		blockers: [{ key: "INF-7", title: "Rotate the users API keys", href: "#" }],
		busy: null,
		error: null,
		dialog: null,
		closed: false,
		act: () => {},
		queue: () => {},
		confirmClose: () => {},
		cancel: () => {},
	};
}

export const DEMO_PROTOS: ScreenProto[] = [
	{ id: "bulk-bar", title: "Bulk bar prototype", href: "#", thumb: null, screens: 3, pins: 2 },
	{ id: "select-all", title: "Select all, empty and full", href: "#", thumb: null, screens: 2, pins: 0 },
];

export const DEMO_RAW: RawFile[] = [
	{ path: ".yard/items/NORTH-122/item.md", text: "---\nkey: NORTH-122\nstatus: agents_working\npriority: high\n---\n# Bulk select in the users table\n\nPeople pick rows with checkboxes, shift-click and ⌘A, then Assign, Archive or Delete them at once.\n\n## Done criteria\n\n- [x] Every row has a checkbox\n- [x] The header checkbox selects the page\n- [ ] Shift-click selects a range of rows\n- [ ] The bulk bar shows Assign, Archive and Delete\n- [ ] ⌘A selects every row on the page (should)\n" },
	{ path: ".yard/items/NORTH-122/.meta/item.json", text: '{\n  "id": "i-demo",\n  "key": "NORTH-122",\n  "project": "northport-web"\n}\n' },
];
