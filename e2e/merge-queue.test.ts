import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, navSection, openCanvas, openNextStep, setRole, showProjects } from "./helpers.ts";

/**
 * The merge queue from the Projects page: two Done projects picked with Ctrl-click, queued from the selection bar, and
 * merged one after the other by the server; each row says where it is in the queue until the project is closed.
 */
let e2e: E2E;
let alex: Page;
let other: Page | undefined;
let watcher: Page | undefined;
let workspaceId: string;

beforeAll(async () => {
	e2e = await startE2E();
	workspaceId = e2e.seeded.workspace!.id;
	alex = await e2e.open("alex", "/:org/w/:workspace");
	// Projects are listed on the Projects page: its rows are what these journeys use.
	await showProjects(alex);
}, 120_000);
afterAll(() => e2e?.stop());

const T = { timeout: 20_000 };

interface Ctr {
	id: string;
	slug: string;
	status: string;
	closedAt: string | null;
	mergeQueue: { state: string; position: number } | null;
	repos: { pr: { number: number; state: string } | null }[];
}
const containerOf = (id: string) => e2e.api<Ctr>("alex", `/v1/containers/${id}`);
/** A project's row on the Projects page (projects are not rows of the sidebar). */
const rowOn = (page: Page, slug: string) => page.locator(`[data-view='projects'] [data-container-row='${slug}']`);
const row = (slug: string) => rowOn(alex, slug);

/** A Done project whose scripted agent wrote one file in atlas and committed it; nothing pushed yet. */
async function doneProject(title: string, file: string): Promise<Ctr> {
	const made = await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers`, {
		json: { title, flow: "direct", instructions: `${title}\n@@write atlas/${file}\n- ${title}\n@@end\n@@run cd atlas && git add -A && git commit -q -m '${title}'`, blockIds: [], repos: [{ repoId: e2e.seeded.repos!.atlas!.id, mode: "worktree" }] },
	});
	return until(`${title} to be done`, () => containerOf(made.id), (c) => c.status === "done", 60_000);
}

describe("the merge queue", () => {
	test(
		"Ctrl-click picks two Done projects; Queue for merge merges them one after the other and closes them",
		journey("merge-queue", () => [alex], async () => {
			const first = await doneProject("Queue first", "queue-first.md");
			const second = await doneProject("Queue second", "queue-second.md");
			await row(first.slug).waitFor(T);
			await row(second.slug).waitFor(T);

			// A plain click still opens a project; Ctrl-click picks rows instead.
			await row(first.slug).locator("button").first().click({ modifiers: ["Control"] });
			await row(second.slug).locator("button").first().click({ modifiers: ["Control"] });
			expect(alex.url()).not.toContain("/c/");
			const bar = alex.locator("[data-selection-bar]");
			await bar.waitFor(T);
			expect(await bar.getAttribute("data-selection-bar")).toBe("2");
			expect(await row(first.slug).getAttribute("data-selected")).toBe("true");
			// A right-click on a picked row offers the bar's actions where the pointer is.
			await row(second.slug).locator("button").first().click({ button: "right" });
			const menu = alex.locator("[data-selection-menu='2']");
			expect(await menu.locator("[data-bulk-action='queue']").innerText(T)).toBe("Merge 2");
			await alex.keyboard.press("Escape");
			await menu.waitFor({ state: "detached", ...T });

			await bar.locator("[data-queue-selected]").click();
			const dialog = alex.locator("[role='dialog']").filter({ has: alex.locator("[data-queue-dialog]") });
			await dialog.waitFor(T);
			expect(await dialog.locator("[data-queue-list]").innerText()).toMatch(/1\s*Queue first\s*2\s*Queue second/);
			expect(await dialog.getByRole("checkbox", { name: "Close projects after merging" }).getAttribute("aria-checked")).toBe("true");
			await dialog.getByRole("button", { name: "Queue for merge" }).click();
			await bar.waitFor({ state: "detached", ...T });

			// The rows say where they are in the queue, then leave the open projects once merged and closed.
			// The queue can merge both before the page looks: then the row is gone already.
			const placed = alex.locator(`[data-view='projects'] [data-container-row='${second.slug}'][data-merge-queue-state]`);
			await until("the second row to say its place in the queue, or to be merged and gone", async () => (await placed.count()) > 0 || (await row(second.slug).count()) === 0, Boolean, 20_000);
			await row(first.slug).waitFor({ state: "detached", timeout: 90_000 });
			await row(second.slug).waitFor({ state: "detached", timeout: 90_000 });
			const [a, b] = [await containerOf(first.id), await containerOf(second.id)];
			expect([a.closedAt, b.closedAt].every(Boolean)).toBe(true);
			expect([a.repos[0]!.pr?.state, b.repos[0]!.pr?.state]).toEqual(["merged", "merged"]);
			// One at a time, in the order they were queued.
			expect(a.repos[0]!.pr!.number).toBeLessThan(b.repos[0]!.pr!.number);
			const queue = await e2e.api<{ items: { containerId: string; state: string; finishedAt: string }[] }>("alex", `/v1/workspaces/${workspaceId}/merge-queue`);
			const done = (id: string) => queue.items.find((i) => i.containerId === id)!;
			expect([done(first.id).state, done(second.id).state]).toEqual(["merged", "merged"]);
			expect(done(first.id).finishedAt < done(second.id).finishedAt).toBe(true);
		}),
		180_000,
	);

	test(
		"Queue for merge on a project's Done bar shows at once on the bar, and on its row of the Projects page in another tab",
		journey("merge-queue-done-bar", () => [alex, other], async () => {
			const project = await doneProject("Queue from the bar", "queue-bar.md");
			// Paused, the queue holds the project at "queued": the fake GitHub would otherwise merge it before it can be seen.
			await e2e.api("alex", `/v1/workspaces/${workspaceId}/merge-queue/pause`, { method: "POST" });
			other = await openCanvas(e2e, "alex");
			await showProjects(other);
			const otherRow = rowOn(other, project.slug);
			await otherRow.waitFor(T);
			expect(await otherRow.getAttribute("data-merge-queue-state")).toBeNull();
			// The project's page: the Done bar is in the strip under the stage line. The page has no list of projects beside it any more:
			// here the bar itself says where the project is, and the row is read on the Projects page of the other tab.
			await alex.goto(e2e.baseUrl + e2e.path(`/:org/w/:workspace/c/${project.slug}`), { waitUntil: "domcontentloaded" });
			const doneBar = alex.locator("[data-spec-actions] [data-done-bar]");
			await doneBar.waitFor(T);
			expect(await doneBar.getAttribute("data-done-bar")).not.toBe("queued");

			// "Queue for merge" is one of the ways to finish beside "Push branch", behind the step's chevron.
			await openNextStep(alex);
			await alex.locator("[data-next-variants]").getByRole("button", { name: "Queue for merge" }).click(T);
			const dialog = alex.locator("[role='dialog']").filter({ has: alex.locator("[data-queue-dialog]") });
			await dialog.getByRole("button", { name: "Queue for merge" }).click(T);

			// No reload, and no waiting on a re-read: the action's own answer puts the project in the queue.
			await alex.locator("[data-spec-actions] [data-done-bar='queued']").waitFor({ timeout: 1_000 });
			// The other tab hears it from the workspace channel: its row and the strip under the list say so.
			await other.locator(`[data-view='projects'] [data-container-row='${project.slug}'][data-status='done'][data-merge-queue-state='queued']`).waitFor(T);
			await other.locator("[data-view='projects'] [data-merge-queue-strip]").waitFor(T);
			expect(await other.locator("[data-view='projects'] [data-merge-queue-strip]").innerText()).toContain("Merge queue paused");
			// Let the queue carry on and finish with it.
			await e2e.api("alex", `/v1/workspaces/${workspaceId}/merge-queue/resume`, { method: "POST" });
			await otherRow.waitFor({ state: "detached", timeout: 90_000 });
		}),
		180_000,
	);

	test(
		"another member sees the queued projects in merge order on the Projects page and in the sidebar, live",
		journey("merge-queue-list", () => [], async () => {
			const first = await doneProject("Listed first", "listed-first.md");
			const second = await doneProject("Listed second", "listed-second.md");
			// Paused, the queue holds both at "queued" so the order can be read before the fake GitHub merges them.
			await e2e.api("alex", `/v1/workspaces/${workspaceId}/merge-queue/pause`, { method: "POST" });
			await setRole(e2e, "hannah", "viewer");
			const hannah = await e2e.open("hannah", "/:org/w/:workspace/projects");
			try {
				await showProjects(hannah);
				// Queued in the opposite order to how they were made: the list follows the queue, not the projects.
				await e2e.api("alex", `/v1/workspaces/${workspaceId}/merge-queue`, { json: { containerIds: [second.id, first.id], method: "squash", closeAfter: true } });
				const queue = await e2e.api<{ items: { slug: string; state: string }[] }>("alex", `/v1/workspaces/${workspaceId}/merge-queue`);
				const order = queue.items.filter((item) => item.state === "queued").map((item) => item.slug);
				expect(order).toEqual([second.slug, first.slug]);

				// Unfolded without a click, in the queue's order, each line with its place and state; a viewer gets no buttons.
				const strip = hannah.locator("[data-view='projects'] [data-merge-queue-strip='paused']");
				await strip.waitFor(T);
				expect(await strip.locator("[data-merge-queue-fold]").getAttribute("aria-expanded")).toBe("true");
				const items = strip.locator("ol[data-merge-queue-list] [data-merge-queue-item]");
				await until("both projects listed", () => items.count(), (n) => n === 2);
				expect(await items.evaluateAll((lines) => lines.map((line) => line.getAttribute("data-merge-queue-item")))).toEqual(order);
				expect(await items.evaluateAll((lines) => lines.map((line) => line.getAttribute("data-merge-queue-position")))).toEqual(["1", "2"]);
				expect(await strip.locator("ol[data-merge-queue-list]").getAttribute("aria-label")).toBe("Merge queue, 2 projects");
				expect(await items.nth(1).innerText()).toContain("Listed first");
				expect(await strip.locator("[data-merge-queue-toggle], [data-merge-queue-retry], [data-merge-queue-remove]").count()).toBe(0);

				// The sidebar says the same at a glance, paused.
				await showProjects(hannah, "sidebar");
				const link = hannah.locator("[data-sidebar='left'] [data-place-list-link='merge-queue']");
				await link.waitFor(T);
				expect(await link.getAttribute("data-place-list-link-count")).toBe("2");
				expect(await link.innerText()).toContain("Merge queue paused");

				// Folded, it stays folded after a reload; the sidebar's link opens it again, in view.
				await strip.locator("[data-merge-queue-fold]").click(T);
				expect(await strip.locator("[data-merge-queue-fold]").getAttribute("aria-expanded")).toBe("false");
				await hannah.reload({ waitUntil: "domcontentloaded" });
				await strip.waitFor(T);
				expect(await strip.locator("[data-merge-queue-fold]").getAttribute("aria-expanded")).toBe("false");
				expect(await strip.locator("[data-merge-queue-list]").count()).toBe(0);
				await showProjects(hannah, "sidebar");
				await link.click(T);
				await until("the queue unfolded by the link", () => strip.locator("[data-merge-queue-fold]").getAttribute("aria-expanded"), (open) => open === "true");
				expect(new URL(hannah.url()).searchParams.has("queue")).toBe(true);
				expect(await strip.locator(`[data-merge-queue-item='${first.slug}']`).isVisible()).toBe(true);

				// Taken out by someone else: both drop it without a reload.
				await e2e.api("alex", `/v1/workspaces/${workspaceId}/merge-queue/${first.id}`, { method: "DELETE" });
				await strip.locator(`[data-merge-queue-item='${first.slug}']`).waitFor({ state: "detached", timeout: 20_000 });
				await until("the sidebar count to drop", () => link.getAttribute("data-place-list-link-count"), (n) => n === "1");

				// Resumed and merged: with nothing left the strip and the link go away.
				await e2e.api("alex", `/v1/workspaces/${workspaceId}/merge-queue/resume`, { method: "POST" });
				await strip.locator(`[data-merge-queue-item='${second.slug}']`).waitFor({ state: "detached", timeout: 90_000 });
				await hannah.locator("[data-view='projects'] [data-merge-queue-strip]").waitFor({ state: "detached", timeout: 20_000 });
				await link.waitFor({ state: "detached", timeout: 20_000 });
			} finally {
				await hannah.close();
				await setRole(e2e, "hannah", "editor");
				await e2e.api("alex", `/v1/workspaces/${workspaceId}/merge-queue/resume`, { method: "POST" }).catch(() => undefined);
			}
		}),
		180_000,
	);

	test(
		"a tab whose realtime connection dropped shows what was queued meanwhile once it is back, without a reload",
		journey("merge-queue-reconnect", () => [watcher], async () => {
			const project = await doneProject("Queue while away", "queue-away.md");
			await e2e.api("alex", `/v1/workspaces/${workspaceId}/merge-queue/pause`, { method: "POST" });
			const context = await e2e.context("alex");
			watcher = await context.newPage();
			// The hub socket goes through the test, which can cut it and refuse new ones for a while.
			let down = false;
			const open = new Set<{ close: () => Promise<void> }>();
			await watcher.routeWebSocket(/\/ws$/, (ws) => {
				if (down) return void ws.close();
				const server = ws.connectToServer();
				ws.onMessage((message) => server.send(message));
				server.onMessage((message) => ws.send(message));
				open.add(ws);
				ws.onClose(() => open.delete(ws));
			});
			await watcher.goto(e2e.baseUrl + e2e.path("/:org/w/:workspace/projects"), { waitUntil: "domcontentloaded" });
			await showProjects(watcher);
			const watched = rowOn(watcher, project.slug);
			await watched.waitFor(T);

			down = true;
			for (const ws of [...open]) await ws.close();
			await e2e.api("alex", `/v1/workspaces/${workspaceId}/merge-queue`, { json: { containerIds: [project.id], method: "squash", closeAfter: true } });
			await until("the project to be queued", () => containerOf(project.id), (c) => c.mergeQueue?.state === "queued");
			await new Promise((resolve) => setTimeout(resolve, 1_500));
			// Its event went out while this tab was not listening.
			expect(await watched.getAttribute("data-merge-queue-state")).toBeNull();

			down = false;
			await watcher.locator(`[data-view='projects'] [data-container-row='${project.slug}'][data-merge-queue-state='queued']`).waitFor(T);
			await watcher.locator("[data-view='projects'] [data-merge-queue-strip]").waitFor(T);
			await e2e.api("alex", `/v1/workspaces/${workspaceId}/merge-queue/resume`, { method: "POST" });
			await watched.waitFor({ state: "detached", timeout: 90_000 });
		}),
		180_000,
	);

	test(
		"in the sidebar, two Done projects picked with Ctrl-click are pushed, then closed, from the selection bar",
		journey("sidebar-bulk-actions", () => [alex], async () => {
			const first = await doneProject("Bulk first", "bulk-first.md");
			const second = await doneProject("Bulk second", "bulk-second.md");
			await alex.goto(e2e.baseUrl + e2e.path("/:org/w/:workspace"), { waitUntil: "domcontentloaded" });
			await navSection(alex, "projects");
			const sidebar = alex.locator("[data-sidebar='left']");
			const navRow = (title: string) => sidebar.locator("a[data-sidebar-nav='project']").filter({ hasText: title });
			await navRow("Bulk first").waitFor(T);
			await navRow("Bulk first").click({ modifiers: ["Control"] });
			await navRow("Bulk second").click({ modifiers: ["Control"] });
			expect(alex.url()).not.toContain("/c/");
			const bar = sidebar.locator("[data-selection-bar='2']");
			await bar.waitFor(T);
			// Both are Done with commits not on GitHub: the bar offers pushing them, queueing them and closing them.
			for (const id of ["queue", "push", "close"]) await bar.locator(`[data-bulk-action='${id}']`).waitFor(T);
			expect(await bar.locator("[data-bulk-action='stop']").count()).toBe(0);

			await bar.locator("[data-bulk-action='push']").click();
			await bar.waitFor({ state: "detached", ...T });
			await until("both branches to be on GitHub", async () => [await containerOf(first.id), await containerOf(second.id)], (both) => both.every((c) => (c.repos[0] as { pushed?: boolean }).pushed === true), 30_000);

			await navRow("Bulk first").click({ modifiers: ["Control"] });
			await navRow("Bulk second").click({ modifiers: ["Control"] });
			await sidebar.locator("[data-selection-bar='2'] [data-bulk-action='close']").click();
			const dialog = alex.locator("[role='dialog']").filter({ has: alex.locator("[data-close-list]") });
			await dialog.waitFor(T);
			expect(await dialog.locator("[data-close-list]").innerText()).toMatch(/Bulk first\s*Bulk second/);
			await dialog.getByRole("button", { name: "Close 2 projects" }).click();
			await navRow("Bulk first").waitFor({ state: "detached", ...T });
			await navRow("Bulk second").waitFor({ state: "detached", ...T });
			const [a, b] = [await containerOf(first.id), await containerOf(second.id)];
			expect([a.closedAt, b.closedAt].every(Boolean)).toBe(true);
		}),
		180_000,
	);

	test("the merge queue journey logged no errors", () => {
		expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
	});

	test(
		"open criteria keep a selected project out of the queue: the dialog names it and links to its criteria, and the ready one goes",
		journey("merge-queue-held", () => [alex], async () => {
			// Paused, the ready project stays queued where it can be read.
			await e2e.api("alex", `/v1/workspaces/${workspaceId}/merge-queue/pause`, { method: "POST" });
			try {
				const ready = await doneProject("Queue ready", "queue-ready.md");
				const made = await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers`, { json: { title: "Queue held", instructions: "A manual check of the wording.", blockIds: [], repos: [{ repoId: e2e.seeded.repos!.atlas!.id, mode: "worktree" }] } });
				await until("the draft", () => containerOf(made.id), (c) => c.status === "draft", 60_000);
				await e2e.api("alex", `/v1/containers/${made.id}/start`, { method: "POST", json: {} });
				await until("done with a criterion open", () => containerOf(made.id), (c) => c.status === "done", 60_000);
				const pick = (slug: string) => row(slug).locator("button").first().click({ modifiers: ["Control"] });
				await showProjects(alex);
				const dialog = alex.locator("[role='dialog']").filter({ has: alex.locator("[data-queue-dialog]") });
				const bar = alex.locator("[data-selection-bar]");

				// Only the held one: nothing can be confirmed, and the dialog says why.
				await row(made.slug).waitFor(T);
				await pick(made.slug);
				await bar.locator("[data-queue-selected]").click();
				await dialog.waitFor(T);
				await dialog.getByText("Nothing can be queued yet").waitFor(T);
				expect(await dialog.getByRole("button", { name: "Queue for merge" }).count()).toBe(0);
				await keepShot(alex, "queue-all-held");
				await dialog.getByRole("link", { name: "Review criteria of “Queue held”" }).waitFor(T);
				await dialog.getByRole("button", { name: "Close" }).click();

				// With a ready one: that one is queued, the other named and left out, and nothing is refused.
				await pick(ready.slug);
				await bar.locator("[data-queue-selected]").click();
				await dialog.waitFor(T);
				expect(await dialog.locator("[data-queue-list]").innerText()).toContain("Queue ready");
				const held = dialog.locator("[data-queue-held-item]");
				expect(await held.innerText()).toContain("Queue held");
				expect(await held.innerText()).toContain("open");
				await keepShot(alex, "queue-held");
				await dialog.getByRole("button", { name: "Queue for merge" }).click();
				await until("the ready one queued", () => containerOf(ready.id), (c) => !!c.mergeQueue, 20_000);
				expect((await containerOf(made.id)).mergeQueue).toBeNull();

				// The link leads to the criteria.
				await row(made.slug).locator("button").first().click({ modifiers: ["Control"] });
				await bar.locator("[data-queue-selected]").click();
				await dialog.getByRole("link", { name: "Review criteria of “Queue held”" }).click();
				await dialog.waitFor({ state: "detached", ...T });
				await until("Plan, narrowed", () => alex.url(), (url) => url.includes(`/c/${made.slug}`) && url.includes("criteria=must-open"));
				await alex.locator("[data-plan-tab] [data-criterion='open']").first().waitFor(T);
				await e2e.api("alex", `/v1/containers/${ready.id}?force=true`, { method: "DELETE" });
				await e2e.api("alex", `/v1/containers/${made.id}?force=true`, { method: "DELETE" });
			} finally {
				await e2e.api("alex", `/v1/workspaces/${workspaceId}/merge-queue/resume`, { method: "POST" });
			}
		}),
		180_000,
	);
});
