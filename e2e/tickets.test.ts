import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { FrameLocator, Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, WIDE } from "./helpers.ts";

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
	docId: string | null;
	containerId: string | null;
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
});
