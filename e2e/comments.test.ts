import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Locator, Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { gotoScope, journey, keepShot, makeItem, panelTab, seededProject } from "./helpers.ts";

/**
 * Comments on the objects of a project (`lib/comments`, `ObjectCommentsView`): on a doc and on an item from the right
 * panel's Comments tab, on a file from the Files inspector. Each comment is a thread; a thread is resolved (and
 * reopened) from its own Resolve button, and resolved threads hide behind "Show N resolved".
 */
let e2e: E2E;
let alex: Page;
let project: { id: string; key: string; name: string };
const T = { timeout: 20_000 };
const pages = () => [alex];

interface Threads {
	threads: { id: string; resolved: boolean; resolvedBy?: { name: string } | null; comments: { body: string }[] }[];
}
const threadsOf = (object: string) => e2e.api<Threads>("alex", `/v1/objects/${object}/comments`);

/** Writes a comment in a comments view's new-comment box and waits for its thread. */
async function comment(view: Locator, text: string): Promise<Locator> {
	const box = view.locator("[data-new-comment]");
	await box.locator("[data-comment-text]").first().fill(text);
	await box.locator("[data-comment-send]").click();
	const thread = view.locator("[data-thread-id]", { hasText: text });
	await thread.waitFor(T);
	await until("the box is empty again", () => box.locator("[data-comment-text]").first().inputValue(), (v) => v === "");
	return thread;
}

/** The doc page's Comments column, opened from its head when it is closed. */
async function docComments(page: Page): Promise<Locator> {
	const view = page.locator("[data-doc-aside] [data-object-comments]");
	await page.locator("button[data-object-comments]").waitFor(T);
	if (!(await view.count())) await page.locator("button[data-object-comments]").click();
	await view.waitFor(T);
	return view;
}

beforeAll(async () => {
	e2e = await startE2E();
	project = await seededProject(e2e);
	const context = await e2e.context("alex", undefined, { docs: true });
	alex = await context.newPage();
}, 180_000);

afterAll(async () => {
	await e2e?.stop();
});

describe("comments", () => {
	test(
		"on a doc: a new doc's Comments column takes a comment, which stays after a reload",
		journey("comments-doc", pages, async () => {
			// A doc's page is its own live document: the project's docs are moved to docs, then to live documents, first
			// (as an owner does once; no page of the app does it yet).
			await e2e.api("alex", `/v1/workspaces/${project.id}/migrate-docs`, { method: "POST" });
			await e2e.api("alex", `/v1/workspaces/${project.id}/docs/move-to-live`, { json: {} });
			await gotoScope(e2e, alex, project.key, "/docs");
			// The column's New doc (C): the page head, the project's list and its "+" offer the same.
			await alex.locator("[data-docs-new]").click();
			await alex.waitForURL((url) => /\/docs\/doc_[^/]+$/.test(url.pathname), T);
			const docId = new URL(alex.url()).pathname.split("/").pop()!;
			await alex.locator(`[data-doc-page='${docId}']`).waitFor(T);

			// A doc's comments are in the page's own column (A29), opened from the head's Comments toggle.
			const view = await docComments(alex);
			const text = "The intro should say who the library is for.";
			const thread = await comment(view, text);
			await expect(thread.locator("[data-comment-thread]").getAttribute("data-resolved")).resolves.toBe("false");

			await alex.reload({ waitUntil: "domcontentloaded" });
			const again = await docComments(alex);
			await again.locator("[data-thread-id]", { hasText: text }).waitFor(T);
			await keepShot(alex, "comments-doc");
		}),
		90_000,
	);

	test(
		"on a file: the Files inspector's comments, for the file picked in the list",
		journey("comments-file", pages, async () => {
			const folder = "notes";
			const path = `${folder}/shelf-labels.txt`;
			await e2e.api("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/fs/file?scope=workspace&path=${encodeURIComponent(path)}`, { method: "PUT", json: { content: "Shelf labels: A to F on the left, G to M on the right.\n" } });

			await gotoScope(e2e, alex, project.key, `/files/${folder}`);
			const list = alex.getByRole("radio", { name: "List" });
			await list.waitFor(T);
			if ((await list.getAttribute("aria-checked")) !== "true") await list.click();
			const row = alex.locator(`[data-files-table] tr[data-id='${path}']`);
			await row.waitFor(T);
			await row.click();

			const inspector = alex.locator("[data-files-inspector]");
			await inspector.waitFor(T);
			// The file's object is made the first time its comments are asked for; the box is there once it is.
			const view = inspector.locator("[data-files-comments] [data-object-comments]");
			await view.waitFor(T);
			const text = "Is G to M right? The new shelf starts at H.";
			await comment(view, text);
			await keepShot(alex, "comments-file");
		}),
		90_000,
	);

	test(
		"on an item: a comment from the right panel, resolved, hidden as resolved, shown and reopened",
		journey("comments-item", pages, async () => {
			const item = await makeItem(e2e, project.id, "Comments: tag filter forgets its value");
			await gotoScope(e2e, alex, project.key, `/items/${item.key}`);
			await alex.locator(`[data-item-page='${item.key}']`).waitFor(T);

			const panel = await panelTab(alex, "Comments");
			const view = panel.locator("[data-object-comments]");
			await view.waitFor(T);
			const text = "Seen on the tag filter after a reload too.";
			const thread = await comment(view, text);
			const saved = await until("the item has the thread", () => threadsOf(item.id), (r) => r.threads.some((t) => t.comments.some((c) => c.body.includes(text))));
			const id = saved.threads.find((t) => t.comments.some((c) => c.body.includes(text)))!.id;
			await expect(thread.getAttribute("data-thread-id")).resolves.toBe(id);

			// Resolve: the thread is put away, and the view says one is resolved.
			await thread.locator("[data-comment-resolve]").click();
			await until("the thread is resolved", () => threadsOf(item.id), (r) => r.threads.find((t) => t.id === id)?.resolved === true);
			await view.locator(`[data-thread-id='${id}']`).waitFor({ state: "detached", timeout: 10_000 });
			const show = view.getByRole("button", { name: "Show 1 resolved" });
			await show.waitFor(T);

			// Shown again: marked resolved, and Reopen opens it.
			await show.click();
			const resolved = view.locator(`[data-thread-id='${id}'] [data-comment-thread]`);
			await expect(resolved.getAttribute("data-resolved")).resolves.toBe("true");
			const reopen = resolved.locator("[data-comment-resolve]");
			await expect(reopen.innerText()).resolves.toBe("Reopen");
			await keepShot(alex, "comments-item-resolved");
			await reopen.click();
			await until("the thread is open again", () => threadsOf(item.id), (r) => r.threads.find((t) => t.id === id)?.resolved === false);
			await until("the view marks it open", () => resolved.getAttribute("data-resolved"), (v) => v === "false");
		}),
		90_000,
	);
});
