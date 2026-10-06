import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, openCanvas } from "./helpers.ts";

/**
 * The merge queue from the sidebar: two Done projects picked with Ctrl-click, queued from the selection bar, and
 * merged one after the other by the server; each row says where it is in the queue until the project is closed.
 */
let e2e: E2E;
let alex: Page;
let workspaceId: string;

beforeAll(async () => {
	e2e = await startE2E();
	workspaceId = e2e.seeded.workspace!.id;
	alex = await openCanvas(e2e, "alex");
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
const row = (slug: string) => alex.locator(`[data-sidebar='left'] [data-container-row='${slug}']`);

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

			await bar.locator("[data-queue-selected]").click();
			const dialog = alex.locator("[role='dialog']").filter({ has: alex.locator("[data-queue-dialog]") });
			await dialog.waitFor(T);
			expect(await dialog.locator("[data-queue-list]").innerText()).toMatch(/1\s*Queue first\s*2\s*Queue second/);
			expect(await dialog.getByRole("checkbox", { name: "Close projects after merging" }).getAttribute("aria-checked")).toBe("true");
			await dialog.getByRole("button", { name: "Queue for merge" }).click();
			await bar.waitFor({ state: "detached", ...T });

			// The rows say where they are in the queue, then leave the sidebar once merged and closed.
			// The queue can merge both before the page looks: then the row is gone already.
			const placed = alex.locator(`[data-sidebar='left'] [data-container-row='${second.slug}'][data-merge-queue-state]`);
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

	test("the merge queue journey logged no errors", () => {
		expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
	});
});
