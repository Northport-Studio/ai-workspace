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

			/** Lets go of a drag on the ticket page, as the app's own drags carry things (`application/x-yard-item`). */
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
});
