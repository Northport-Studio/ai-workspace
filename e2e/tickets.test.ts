import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { FrameLocator, Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, openDoc, WIDE } from "./helpers.ts";

/**
 * The Tickets board: a ticket opens as a page of its own (`#/T-1`) with its description as a doc in the Docs editor
 * (made and linked on the first edit), its context list (attach by drop or "+ Add context", remove), and Start work,
 * which opens the start box on a draft of the ticket and links the project it makes.
 */
let e2e: E2E;
let alex: Page;
let ws = "";

const T = { timeout: 20_000 };
const board = (): FrameLocator => alex.frameLocator("[data-view-frame]").first();
const tickets = () => `${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/tickets`;

interface TaskDto {
	id: string;
	number: number;
	title: string;
	docId: string | null;
	project: { id: string } | null;
	status: string;
	assignee: { id: string; name: string } | null;
	repoIds: string[];
	agent: { agentId?: string; ruleId?: string; model?: string; runnerId?: string } | null;
}
const task = (n: number) => e2e.api<TaskDto>("alex", `/v1/workspaces/${ws}/tasks/${n}`);
const attached = async (n: number) => {
	const t = await task(n);
	const found = await e2e.api<{ entities: { components: Record<string, { data: unknown }> }[] }>("alex", `/v1/workspaces/${ws}/entities?kind=task&limit=200`);
	const own = found.entities.find((e) => (e.components.Status?.data as { label?: string } | undefined)?.label === `T-${t.number}`);
	return ((own?.components.Attached?.data as { items?: { ref: string }[] } | undefined)?.items ?? []).map((i) => i.ref);
};

/** The task's `Text`, as the entity (and so `yard.query`, search and agents) reads it. */
const textOf = async (title: string) => {
	const found = await e2e.api<{ entities: { components: Record<string, { data: unknown }> }[] }>("alex", `/v1/workspaces/${ws}/entities?kind=task&limit=200`);
	const own = found.entities.find((e) => (e.components.Title?.data as { text?: string } | undefined)?.text === title);
	return (own?.components.Text?.data as { markdown?: string } | undefined)?.markdown ?? "";
};

/** Opens a ticket from its card on the board (the frame keeps its own `#/T-1`). */
async function openTicket(title: string) {
	await alex.goto(tickets());
	await alex.locator("[data-view-frame][data-frame-ready]").first().waitFor(T);
	await board().locator("[data-ticket]", { hasText: title }).first().click();
	await board().locator("[data-start-work]").waitFor(T);
}

/** Lets go of a drag on the open ticket's page, as the app's own drags carry things (`application/x-yard-item`). */
const drop = (what: { items?: unknown[]; raw?: string; uris?: string; file?: string }) =>
	board()
		.locator("#ticket")
		.evaluate((page, what) => {
			const data = new DataTransfer();
			if (what.items || what.raw) data.setData("application/x-yard-item", what.raw ?? JSON.stringify(what.items));
			if (what.uris) data.setData("text/uri-list", what.uris);
			if (what.file) data.items.add(new File(["name,tags\nhero.png,launch\n"], what.file, { type: "text/csv" }));
			const init = { dataTransfer: data, bubbles: true, cancelable: true };
			page.dispatchEvent(new DragEvent("dragenter", init));
			page.dispatchEvent(new DragEvent("dragover", init));
			page.dispatchEvent(new DragEvent("drop", init));
		}, what);
const rows = () => board().locator("[data-context] li.ctx");

beforeAll(async () => {
	e2e = await startE2E();
	ws = e2e.seeded.workspace!.id;
	alex = await e2e.open("alex", "/:org/w/:workspace/tickets", WIDE);
	await alex.locator("[data-view-frame][data-frame-ready]").first().waitFor(T);
}, 120_000);
afterAll(() => e2e?.stop());

describe("Tickets", () => {
	test(
		"a ticket's description is a doc: the first edit makes it from the old details and links it",
		journey("tickets-doc", () => [alex], async () => {
			const made = await e2e.api<TaskDto>("alex", `/v1/workspaces/${ws}/tasks`, { json: { title: "Bulk select assets", body: "Select many assets at once." } });
			await openTicket("Bulk select assets");
			// Before the first edit the ticket shows the old details; that click makes the doc from them and links it,
			// and the app draws the Docs editor over the frame's slot.
			await board().getByText("Select many assets at once.").waitFor(T);
			expect((await task(made.number)).docId).toBeNull();
			await board().locator("[data-edit-description]").click();
			const doc = alex.locator("[data-frame-doc]").first();
			await doc.waitFor(T);
			await doc.getByText("Select many assets at once.").waitFor(T);
			await until("the doc is linked", () => task(made.number), (t) => !!t.docId, 20_000);
			const editor = doc.locator("[contenteditable='true']").first();
			await editor.click();
			await alex.keyboard.press("End");
			await alex.keyboard.type(" And move them.");
			// The task's Text follows the doc, and the ticket opens on the doc from then on.
			await until("the task reads the edit", () => textOf("Bulk select assets"), (t) => t.includes("And move them."), 30_000);
			await openTicket("Bulk select assets");
			await alex.locator("[data-frame-doc]").first().getByText("And move them.").waitFor(T);
			await keepShot(alex, "tickets-doc");
		}),
		90_000,
	);

	test(
		"context: drops attach once each, survive a reload, come off again; + Add context takes the same kinds",
		journey("tickets-context", () => [alex], async () => {
			const made = await e2e.api<TaskDto>("alex", `/v1/workspaces/${ws}/tasks`, { json: { title: "Tag assets in bulk" } });
			const fb = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/feedback`, { json: { kind: "feature", title: "Tags on many assets" } });
			const fb2 = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/feedback`, { json: { kind: "bug", title: "Tag list is slow" } });
			await openTicket("Tag assets in bulk");
			// The sidebar's "Main" doc, as its own drag carries it.
			const mainDoc = await alex
				.locator("[draggable='true']", { hasText: /^\s*Main\s*$/ })
				.first()
				.evaluate((row) => {
					const data = new DataTransfer();
					row.dispatchEvent(new DragEvent("dragstart", { dataTransfer: data, bubbles: true, cancelable: true }));
					row.dispatchEvent(new DragEvent("dragend", { bubbles: true }));
					return data.getData("application/x-yard-item");
				});
			const docItem = (JSON.parse(mainDoc) as { type: string; id: string }[])[0]!;
			expect(docItem.type).toBe("doc");
			const docId = docItem.id;


			await drop({ raw: mainDoc });
			await drop({ items: [{ type: "entity", id: `feedback:${fb.id}`, label: "Tags on many assets", source: {} }] });
			await drop({ uris: "https://example.com/tagging-spec" });
			await drop({ file: "tags.csv" });
			await until("four things are attached", () => attached(made.number), (refs) => refs.length === 4, 20_000);
			// The same things again keep one each.
			await drop({ items: [{ type: "doc", id: docId, label: "Main", source: {} }, { type: "entity", id: `feedback:${fb.id}`, label: "Tags on many assets", source: {} }] });
			await drop({ uris: "https://example.com/tagging-spec" });
			await board().locator("[data-context] h3", { hasText: "Context · 4" }).waitFor(T);
			expect((await attached(made.number)).length).toBe(4);
			const refs = await attached(made.number);
			expect(refs).toContain(`doc:${docId}`);
			expect(refs).toContain(`feedback:${fb.id}`);
			expect(refs).toContain("url:https://example.com/tagging-spec");
			expect(refs.some((r) => r.startsWith("file:"))).toBe(true);
			// Each shows with its mark and its name, and stays after a reload.
			await rows().filter({ hasText: "Tags on many assets" }).locator(".k.feedback").waitFor(T);
			await rows().filter({ hasText: "tags.csv" }).waitFor(T);
			await openTicket("Tag assets in bulk");
			await until("4 context rows", () => rows().count(), (n) => n === 4, 20_000);
			await keepShot(alex, "tickets-context");
			// Removed, it is gone from the list and the task.
			await rows().filter({ hasText: "Tags on many assets" }).getByRole("button", { name: /Remove/ }).click();
			await until("the feedback is off", () => attached(made.number), (r) => !r.includes(`feedback:${fb.id}`) && r.length === 3, 20_000);
			await until("3 context rows", () => rows().count(), (n) => n === 3, 20_000);

			// "+ Add context": the app's picker, with feedback and a pasted link as well as docs and files.
			await board().getByRole("button", { name: "+ Add context" }).click();
			const dialog = alex.locator("[data-dialog='context-selector']");
			await dialog.waitFor(T);
			await dialog.locator("[data-selector-category='feedback']").click();
			await dialog.locator(`[data-selector-row='feedback:${fb.id}']`).click();
			await dialog.locator(`[data-selector-row='feedback:${fb2.id}']`).click();
			await dialog.getByPlaceholder("Search by name, canvas or path").fill("https://example.com/tag-colors");
			await dialog.locator("[data-selector-row='url:https://example.com/tag-colors']").click();
			await keepShot(alex, "tickets-add-context");
			await dialog.locator("[data-selector-confirm] button").click();
			await until("the picks are attached", () => attached(made.number), (r) => r.includes(`feedback:${fb.id}`) && r.includes(`feedback:${fb2.id}`) && r.includes("url:https://example.com/tag-colors"), 20_000);
			await until("6 context rows", () => rows().count(), (n) => n === 6, 20_000);
		}),
		120_000,
	);

	test(
		"Start work opens the start box on the ticket; leaving it makes nothing, sending makes the ticket's project",
		journey("tickets-start", () => [alex], async () => {
			const made = await e2e.api<TaskDto>("alex", `/v1/workspaces/${ws}/tasks`, { json: { title: "Rename assets in bulk", body: "Rename many assets with a pattern." } });
			const fb = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/feedback`, { json: { kind: "feature", title: "Renaming one by one is slow" } });
			await openTicket("Rename assets in bulk");
			await drop({ items: [{ type: "entity", id: `feedback:${fb.id}`, label: "Renaming one by one is slow", source: {} }] });
			await drop({ uris: "https://example.com/rename-rules" });
			await until("two things are attached", () => rows().count(), (n) => n === 2, 20_000);

			// Start work: Home's start box, on the ticket's title, its description and its context as chips,
			// with who works on it and where it runs.
			await board().locator("[data-start-work]").click();
			const box = alex.locator("[data-view='home'] [data-composer='start']").first();
			await box.waitFor(T);
			const text = box.locator("[data-composer-text]").first();
			await until("the draft is the ticket's", () => text.inputValue(), (v) => v.includes("Rename assets in bulk") && v.includes("Rename many assets with a pattern."), 20_000);
			await until("its context is there as chips", () => box.locator("[data-composer-chip]").allInnerTexts(), (chips) => chips.some((c) => c.includes("Renaming one by one is slow")) && chips.some((c) => c.includes("example.com")), 20_000);
			expect(await box.locator("[data-composer-model]").count()).toBeGreaterThan(0);
			expect(await box.locator("[data-composer-machine]").count()).toBeGreaterThan(0);
			expect(await box.locator("[data-composer-mode-now]").getAttribute("data-composer-mode-now")).toBe("work");
			await keepShot(alex, "tickets-start-box");

			// Left without sending: no project, and the ticket is where it was.
			await openTicket("Rename assets in bulk");
			expect((await task(made.number)).project).toBeNull();
			await board().locator("[data-start-work]").waitFor(T);

			// Sent: the project is made and linked, and the board moves the ticket on: In progress while it runs (the tests' scripted
			// agent finishes at once, so it may already be in review or done), never back in Todo.
			await board().locator("[data-start-work]").click();
			await box.waitFor(T);
			await until("the draft is the ticket's again", () => text.inputValue(), (v) => v.includes("Rename assets in bulk"), 20_000);
			await box.locator("[data-composer-submit]").click();
			const started = await until("the ticket's project is made", () => task(made.number), (t) => !!t.project, 60_000);
			expect(started.status).not.toBe("todo");
			expect(started.status).not.toBe("backlog");
			await alex.goto(tickets());
			await alex.locator("[data-view-frame][data-frame-ready]").first().waitFor(T);
			const card = board().locator(":is([data-column='progress'], [data-column='review'], [data-column='done']) [data-ticket]", { hasText: "Rename assets in bulk" }).first();
			await card.waitFor(T);
			// The board draws again as the project moves on: a click on a card drawn over is clicked again.
			const open = board().getByRole("button", { name: "Open project" });
			await until(
				"the ticket's page, with Open project",
				async () => {
					if (!(await open.isVisible())) await card.click({ timeout: 2_000 }).catch(() => undefined);
					return open.isVisible();
				},
				(shown) => shown,
				20_000,
			);
			expect(await board().locator("[data-start-work]").count()).toBe(0);
			await keepShot(alex, "tickets-started");
		}),
		120_000,
	);

	test(
		"Works on it is a person or an agent with its model, from one menu beside Runs on; the start box gets both",
		journey("tickets-works-on", () => [alex], async () => {
			const made = await e2e.api<TaskDto>("alex", `/v1/workspaces/${ws}/tasks`, { json: { title: "Sort the asset tags" } });
			await openTicket("Sort the asset tags");
			const works = board().locator("select[name='works-on']");
			const groups = await works.locator("optgroup").evaluateAll((gs) => gs.map((g) => [g.getAttribute("label"), Array.from(g.querySelectorAll("option")).map((o) => [o.value, o.textContent])]));
			const people = groups.find((g) => g[0] === "People")?.[1] as string[][] | undefined;
			const agents = groups.find((g) => g[0] === "Agents")?.[1] as string[][] | undefined;
			expect(people?.length ?? 0).toBeGreaterThan(0);
			const [personKey, personName] = people![0]! as [string, string];
			expect(agents?.length ?? 0).toBeGreaterThan(0);
			expect(await board().locator("select[name='runs-on'] option").first().innerText()).toBe("The workspace's machine");

			// A person: the ticket is handed to them, not to an agent, and it is picked (Todo).
			await works.selectOption(personKey);
			const handed = await until("the ticket is the person's", () => task(made.number), (t) => `person:${t.assignee?.id}` === personKey, 20_000);
			expect(handed.assignee?.name).toBe(personName);
			expect(handed.agent?.agentId).toBeUndefined();
			await alex.goto(tickets());
			await alex.locator("[data-view-frame][data-frame-ready]").first().waitFor(T);
			await board().locator("[data-column='todo'] [data-ticket]", { hasText: "Sort the asset tags" }).locator(`.who[title='${personName}']`).waitFor(T);

			// An agent: it replaces the person, and its model shows beside it.
			await openTicket("Sort the asset tags");
			await works.selectOption(agents![0]![0]!);
			const agentId = agents![0]![0]!.replace(/^agent:/, "");
			const picked = await until("the ticket is the agent's", () => task(made.number), (t) => !t.assignee && (t.agent?.agentId === agentId || t.agent?.ruleId === agentId), 20_000);
			expect(picked.assignee).toBeNull();
			await board().locator("select[name='works-on']").waitFor(T);
			expect(await board().locator("select[name='works-on']").inputValue()).toBe(agents![0]![0]!);
			await keepShot(alex, "tickets-works-on");

			// Start work: the start box has who works and where it runs.
			await board().locator("[data-start-work]").click();
			const box = alex.locator("[data-view='home'] [data-composer='start']").first();
			await box.waitFor(T);
			await box.locator("[data-composer-model]").first().waitFor(T);
			await box.locator("[data-composer-machine]").first().waitFor(T);

			// The workspace chat's composer has the same two pickers.
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/chat`);
			await alex.locator("[data-composer-model]").first().waitFor(T);
			await alex.locator("[data-composer-machine]").first().waitFor(T);
		}),
		120_000,
	);

	test(
		"Sidebar peeks: resting on Feedback or Tickets opens its peek as a bar; a row opens on click and attaches when dragged onto a ticket; the card mode is kept per peek",
		journey("tickets-peek", () => [alex], async () => {
			const fb = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/feedback`, { json: { kind: "bug", title: "Peeked thumbnails are blurry" } });
			const made = await e2e.api<TaskDto>("alex", `/v1/workspaces/${ws}/tasks`, { json: { title: "Sharpen the thumbnails" } });
			await openTicket("Sharpen the thumbnails");
			const navRow = (label: string) => alex.locator("[data-sidebar-nav]", { hasText: new RegExp(`^\\s*${label}`) }).first();
			const peek = alex.locator("[data-nav-hover]");

			// Resting on Feedback: its peek, a bar over the page by default, with its rows.
			await navRow("Feedback").hover();
			await peek.waitFor(T);
			expect(await peek.getAttribute("data-peek-mode")).toBe("bar");
			const row = peek.locator("[data-view-row]", { hasText: "Peeked thumbnails are blurry" }).first();
			await row.hover();
			await row.waitFor(T);
			await keepShot(alex, "tickets-peek-bar");

			// A row drags as the thing it is: let go on the open ticket, it is attached.
			const raw = await row.evaluate((el) => {
				const data = new DataTransfer();
				el.dispatchEvent(new DragEvent("dragstart", { dataTransfer: data, bubbles: true, cancelable: true }));
				el.dispatchEvent(new DragEvent("dragend", { dataTransfer: data, bubbles: true }));
				return data.getData("application/x-yard-item");
			});
			expect(raw).toContain(`feedback:${fb.id}`);
			// The board may draw again while it settles (back to its columns, the ticket closed): open the ticket again
			// and let go again until it lands.
			await until(
				"the feedback is attached",
				async () => {
					const now = await attached(made.number);
					if (!now.includes(`feedback:${fb.id}`)) {
						if (!(await board().locator("[data-start-work]").isVisible().catch(() => false))) await openTicket("Sharpen the thumbnails").catch(() => {});
						await drop({ raw }).catch(() => {});
					}
					return now;
				},
				(r) => r.includes(`feedback:${fb.id}`),
				20_000,
			);
			await rows().filter({ hasText: "Peeked thumbnails are blurry" }).waitFor(T);

			// Card mode, picked in the peek's head, is kept for Feedback across a reload; Tickets' stays a bar.
			await navRow("Feedback").hover();
			await peek.waitFor(T);
			await peek.locator("[data-peek-switch] [role='radio'][aria-label='Card']").click();
			await alex.locator("[data-nav-hover][data-peek-mode='card']").waitFor(T);
			await alex.reload();
			await navRow("Feedback").hover();
			await alex.locator("[data-nav-hover][data-peek-mode='card']").waitFor(T);
			await keepShot(alex, "tickets-peek-card");
			await navRow("Tickets").hover();
			await until("Tickets' peek", () => peek.getAttribute("data-nav-hover").catch(() => null), (v) => !!v && v.startsWith("tickets"), 20_000);
			expect(await peek.getAttribute("data-peek-mode")).toBe("bar");
			await peek.getByRole("tab", { name: /Backlog/ }).click();
			await peek.locator("[data-view-row]", { hasText: "Sharpen the thumbnails" }).first().waitFor(T);

			// A click on a row opens what it is, and the peek closes.
			await navRow("Feedback").hover();
			await until("Feedback's peek", () => peek.getAttribute("data-nav-hover").catch(() => null), (v) => !!v && v.startsWith("feedback"), 20_000);
			const fbRow = peek.locator("[data-view-row]", { hasText: "Peeked thumbnails are blurry" }).first();
			await fbRow.hover();
			await fbRow.click();
			await until("the feedback opens", () => alex.url(), (u) => u.includes("/feedback"), 20_000);
			await peek.waitFor({ state: "detached", ...T });
		}),
		120_000,
	);

	test(
		"Round 1's board: quick add, a live card In progress, a running ticket's overview with Open project first; Ask is gone from the start box, workspace chat has a composer",
		journey("tickets-round1", () => [alex], async () => {
			await alex.goto(tickets());
			await alex.locator("[data-view-frame][data-frame-ready]").first().waitFor(T);
			for (const col of ["backlog", "todo", "progress", "review", "done"]) await board().locator(`[data-column='${col}']`).waitFor(T);

			// Quick add: one line with # a label and ! a priority is one ticket; nobody works on it, so it is in Backlog.
			await board().locator("#quick-text").fill("Retry failed webhooks #api !high");
			await until("the line is read", () => board().locator("#quick-parsed").innerText(), (t) => /api/.test(t) && /high/i.test(t), 10_000);
			await board().locator("#quick-add").click();
			const quick = await until("the ticket is made", () => e2e.api<{ tasks: TaskDto[] }>("alex", `/v1/workspaces/${ws}/tasks`).then((r) => r.tasks.find((t) => t.title === "Retry failed webhooks")), (t) => !!t, 20_000);
			expect(quick!.agent ?? quick!.assignee ?? null).toBeNull();
			await board().locator("[data-column='backlog'] [data-ticket]", { hasText: "Retry failed webhooks" }).waitFor(T);
			expect(await board().locator("#quick-text").inputValue()).toBe("");

			// Started with a scripted agent that keeps working: its card is In progress and live, its page is its project's overview.
			await e2e.api<TaskDto>("alex", `/v1/workspaces/${ws}/tasks`, { json: { title: "Keep the sync running", body: "@@say Reading the sync code\n@@sleep 25000" } });
			await openTicket("Keep the sync running");
			// The tests' scripted agent works on it (the start box would otherwise take the agent last used here).
			const works = board().locator("select[name='works-on']");
			const scripted = await works.locator("optgroup[label='Agents'] option").evaluateAll((os) => os.find((o) => /Scripted/i.test(o.textContent ?? ""))?.getAttribute("value") ?? null);
			expect(scripted).toBeTruthy();
			await works.selectOption(scripted!);
			const scriptedId = scripted!.replace(/^agent:/, "");
			await until("the ticket is the scripted agent's", () => e2e.api<{ tasks: TaskDto[] }>("alex", `/v1/workspaces/${ws}/tasks`).then((r) => r.tasks.find((t) => t.title === "Keep the sync running")), (t) => t?.agent?.agentId === scriptedId || t?.agent?.ruleId === scriptedId, 20_000);
			// Saved and drawn again: the page now knows who works on it.
			await until("the page has it", async () => (await board().locator("select[name='works-on']").isEnabled().catch(() => false)) && (await board().locator(".works-on .model").count()) > 0, (ok) => ok, 20_000);
			await board().locator("[data-start-work]").click();
			const box = alex.locator("[data-view='home'] [data-composer='start']").first();
			await box.waitFor(T);
			// Ask is not a mode any more: questions go to the workspace chat.
			await box.locator("[data-composer-modes]").click();
			await alex.locator("[data-composer-mode='work']").waitFor(T);
			expect(await alex.locator("[data-composer-mode='ask']").count()).toBe(0);
			await alex.keyboard.press("Escape");
			await until("the draft is the ticket's", () => box.locator("[data-composer-text]").first().inputValue(), (v) => v.includes("@@sleep 25000"), 20_000);
			await box.locator("[data-composer-submit]").click();
			await until("the ticket's project is made", () => e2e.api<{ tasks: TaskDto[] }>("alex", `/v1/workspaces/${ws}/tasks`).then((r) => r.tasks.find((t) => t.title === "Keep the sync running")), (t) => !!t?.project, 60_000);
			await alex.goto(tickets());
			await alex.locator("[data-view-frame][data-frame-ready]").first().waitFor(T);
			const card = board().locator("[data-column='progress'] [data-ticket]", { hasText: "Keep the sync running" }).first();
			await card.waitFor({ timeout: 40_000 });
			// Live: the card says what the agent is doing (its last step, or what it said, or its state).
			await until("the card is live", () => card.locator("[data-card-live]").innerText().catch(() => ""), (t) => t.trim().length > 0, 40_000);
			await keepShot(alex, "tickets-round1-board");
			const open = board().getByRole("button", { name: "Open project" });
			await until(
				"the running ticket's overview",
				async () => {
					if (!(await open.isVisible())) await card.click({ timeout: 2_000 }).catch(() => undefined);
					return open.isVisible();
				},
				(shown) => shown,
				20_000,
			);
			await until("its state, in words", () => board().locator(".overview-state").innerText(), (t) => /The agent is working|Waits for you|Idle|Done/.test(t), 20_000);
			const chat = board().locator("[data-chat]");
			await chat.waitFor({ timeout: 40_000 });
			// The agent's words are in its chat once its turn ends (it may be done by then, and the ticket with it); the
			// overview is read again when the ticket is opened again.
			const anyCard = board().locator("[data-ticket]", { hasText: "Keep the sync running" }).first();
			await until(
				"the chat shows the agent's words",
				async () => {
					const said = await chat.locator("li.msg.agent").allInnerTexts().catch(() => [] as string[]);
					if (!said.some((t) => t.includes("Reading the sync code"))) {
						await alex.goto(tickets());
						await alex.locator("[data-view-frame][data-frame-ready]").first().waitFor(T);
						await anyCard.waitFor(T);
						await until("the overview again", async () => {
							if (!(await open.isVisible())) await anyCard.click({ timeout: 2_000 }).catch(() => undefined);
							return open.isVisible();
						}, (shown) => shown, 20_000);
						await chat.waitFor(T).catch(() => undefined);
					}
					return said;
				},
				(said) => said.some((t) => t.includes("Reading the sync code")),
				60_000,
			);
			// Reply to the agent: the app's composer laid over the frame's slot, with its tools, saying who reads it.
			const replyBox = alex.locator("[data-frame-reply]");
			await replyBox.waitFor(T);
			await replyBox.locator("[data-frame-reply-to]").waitFor(T);
			for (const tool of ["data-comment-attach", "data-comment-mention", "data-comment-commands"]) expect(await replyBox.locator(`[${tool}]`).count()).toBeGreaterThan(0);
			expect(await board().locator("[data-start-work]").count()).toBe(0);
			await keepShot(alex, "tickets-round1-overview");

			// The workspace chat is a page of its own, with the composer.
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/chat`);
			await alex.locator("[data-composer]").first().waitFor(T);
		}),
		180_000,
	);

	test(
		"One composer everywhere: the workspace chat, the start box and a doc's comments offer @, attach, / and a screenshot, and take a drop",
		journey("tickets-composer-tools", () => [alex], async () => {
			const canShoot = await alex.evaluate(() => typeof navigator.mediaDevices?.getDisplayMedia === "function");
			const slashOffers = async (tool: string) => {
				await alex.locator(tool).first().click();
				const list = alex.locator("[data-composer-suggest]").first();
				await list.waitFor(T);
				const text = await list.innerText();
				if (canShoot) expect(text).toContain("screenshot");
				await alex.keyboard.press("Escape");
			};

			// The workspace chat and the start box: the composer's own row.
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/chat`);
			const chat = alex.locator("[data-composer]").first();
			await chat.waitFor(T);
			for (const tool of ["data-composer-attach", "data-composer-mention", "data-composer-slash"]) await chat.locator(`[${tool}]`).first().waitFor(T);
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`);
			await alex.locator("[data-sidebar='left']").getByRole("link", { name: "Home", exact: true }).or(alex.locator("[data-sidebar='left']").getByRole("button", { name: "Home", exact: true })).first().click();
			const start = alex.locator("[data-view='home'] [data-composer='start']").first();
			await start.waitFor(T);
			for (const tool of ["data-composer-attach", "data-composer-mention", "data-composer-slash"]) await start.locator(`[${tool}]`).first().waitFor(T);
			await slashOffers("[data-view='home'] [data-composer='start'] [data-composer-slash]");

			// A doc's comments (boards open on their docs): the same field, its @ and search offering the workspace's
			// things as well as people.
			const writer = await e2e.open("alex", "/:org/w/:workspace", WIDE, { docs: true });
			await openDoc(writer, "Main");
			// The sidebar's "Main" doc, as its row drags it.
			const mainDoc = await writer
				.locator("[draggable='true']", { hasText: /^\s*Main\s*$/ })
				.first()
				.evaluate((row) => {
					const data = new DataTransfer();
					row.dispatchEvent(new DragEvent("dragstart", { dataTransfer: data, bubbles: true, cancelable: true }));
					row.dispatchEvent(new DragEvent("dragend", { bubbles: true }));
					return JSON.stringify(Object.fromEntries([...data.types].map((t) => [t, data.getData(t)])));
				});
			const comments = writer.locator("section[aria-label='Comments']").last();
			await comments.waitFor(T);
			await comments.locator("[data-doc-comment]").click();
			for (const tool of ["data-comment-attach", "data-comment-mention", "data-comment-commands"]) await comments.locator(`[${tool}]`).first().waitFor({ state: "attached", ...T });
			await comments.locator("[data-comment-attach] button").click();
			await writer.locator("[data-attach-item]").first().waitFor(T);
			if (canShoot) await writer.locator("[data-attach-from='screenshot']").waitFor(T);
			await writer.locator("[data-attach-item]").first().click();
			await until("the thing is attached", () => comments.locator("[data-comment-attachment]").count(), (n) => n === 1, 10_000);
			// Dropped on it, a doc goes in as well.
			await comments.locator("textarea").first().evaluate((el, raw) => {
				const data = new DataTransfer();
				for (const [type, value] of Object.entries(JSON.parse(raw) as Record<string, string>)) data.setData(type, value);
				const init = { dataTransfer: data, bubbles: true, cancelable: true };
				el.dispatchEvent(new DragEvent("dragenter", init));
				el.dispatchEvent(new DragEvent("dragover", init));
				el.dispatchEvent(new DragEvent("drop", init));
			}, mainDoc);
			await until("the dropped doc is attached", () => comments.locator("[data-comment-attachment]").count(), (n) => n === 2, 10_000);
			await keepShot(writer, "tickets-composer-tools-comment");
			await writer.close();
			// The live view's reply box is checked in Round 1's journey.
		}),
		120_000,
	);

	test(
		"Repositories: none picked, Start work fills the ones the ticket names and offers the others; picked, they are what it starts with",
		journey("tickets-repos", () => [alex], async () => {
			// A second repository on the workspace, so there is one to offer.
			const ds = e2e.seeded.repos!.designSystem!;
			await e2e.api("alex", `/v1/workspaces/${ws}/repos`, { json: { repoId: ds.id } });
			const { repos } = await e2e.api<{ repos: { repo: { id: string; slug: string; fullName: string } }[] }>("alex", `/v1/workspaces/${ws}/repos`);
			expect(repos.length).toBeGreaterThan(1);
			const named = repos.find((r) => r.repo.slug === "atlas")!.repo;
			const others = repos.filter((r) => r.repo.id !== named.id).slice(0, 4).map((r) => r.repo);
			const made = await e2e.api<TaskDto>("alex", `/v1/workspaces/${ws}/tasks`, { json: { title: "Speed up the asset grid", body: `The grid in ${named.fullName} scrolls slowly.` } });
			await openTicket("Speed up the asset grid");
			await board().locator("[data-repos] .auto-note").waitFor(T);

			// None picked: the one the description names is a chip, the others are offered; one taken becomes a chip.
			await board().locator("[data-start-work]").click();
			const box = alex.locator("[data-view='home'] [data-composer='start']").first();
			await box.waitFor(T);
			await box.locator(`[data-composer-chip='repo:${named.id}']`).waitFor(T);
			expect((await box.locator("[data-composer-suggest]").evaluateAll((els) => els.map((e) => e.getAttribute("data-composer-suggest")))).sort()).toEqual(others.map((r) => `repo:${r.id}`).sort());
			await keepShot(alex, "tickets-repos-start");
			if (others[0]) {
				await box.locator(`[data-composer-suggest='repo:${others[0].id}']`).click();
				await box.locator(`[data-composer-chip='repo:${others[0].id}']`).waitFor(T);
				expect(await box.locator(`[data-composer-suggest='repo:${others[0].id}']`).count()).toBe(0);
			}

			// "+ Pick": the app's picker, its Repositories; the ticket keeps them.
			await openTicket("Speed up the asset grid");
			await board().locator("[data-repos]").getByRole("button", { name: "+ Pick" }).click();
			const dialog = alex.locator("[data-dialog='context-selector']");
			await dialog.waitFor(T);
			await dialog.locator("[data-selector-category='repositories']").click();
			await dialog.locator(`[data-selector-row='${named.id}']`).click();
			await dialog.locator("[data-selector-confirm] button").click();
			await until("the ticket has the repository", () => task(made.number), (t) => t.repoIds.includes(named.id), 20_000);
			await board().locator("[data-repos]", { hasText: named.slug }).waitFor(T);
			await keepShot(alex, "tickets-repos-picked");

			// Picked: Start work starts with those, nothing offered.
			await board().locator("[data-start-work]").click();
			await box.waitFor(T);
			await box.locator(`[data-composer-chip='repo:${named.id}']`).waitFor(T);
			expect(await box.locator("[data-composer-suggest]").count()).toBe(0);
		}),
		120_000,
	);
});
