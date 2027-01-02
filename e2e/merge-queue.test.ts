import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, seededProject } from "./helpers.ts";

/**
 * The merge queue from Items › Ready to ship (W22): two Done projects (an agent's work) wait there, Queue all puts them
 * in the project's merge queue, and the server merges them one after the other and closes them. Runs › Merge queue
 * (W44) is the same queue's page. The queue's rules (order, conflicts, CI, pause, criteria) are unit tests of the
 * runner and the API.
 */
let e2e: E2E;
let alex: Page;
let project: { id: string; key: string };

beforeAll(async () => {
	e2e = await startE2E();
	project = await seededProject(e2e);
	alex = await e2e.open("alex", `/:org/${project.key}/items`);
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

/** A Done project whose scripted agent wrote one file in atlas and committed it; nothing pushed yet. */
async function doneProject(title: string, file: string): Promise<Ctr> {
	const made = await e2e.api<Ctr>("alex", `/v1/workspaces/${project.id}/containers`, {
		json: { title, flow: "direct", instructions: `${title}\n@@write atlas/${file}\n- ${title}\n@@end\n@@run cd atlas && git add -A && git commit -q -m '${title}'`, blockIds: [], repos: [{ repoId: e2e.seeded.repos!.atlas!.id, mode: "worktree" }] },
	});
	return until(`${title} to be done`, () => containerOf(made.id), (c) => c.status === "done", 60_000);
}

describe("the merge queue", () => {
	test(
		"Ready to ship lists two Done projects; Queue all merges them one after the other and closes them",
		journey("merge-queue", () => [alex], async () => {
			const first = await doneProject("Queue first", "queue-first.md");
			const second = await doneProject("Queue second", "queue-second.md");

			await alex.goto(`${e2e.baseUrl}/${e2e.seeded.org.slug}/${project.key}/items?view=ready`, { waitUntil: "domcontentloaded" });
			const ship = alex.locator("[data-ready-to-ship]");
			await ship.locator(`[data-ship-row='${first.id}']`).waitFor(T);
			await ship.locator(`[data-ship-row='${second.id}']`).waitFor(T);
			expect(await ship.locator(`[data-ship-row='${first.id}']`).innerText()).toContain("Queue first");

			await ship.locator("[data-ship-all]").click();
			// The rows leave Ready to ship once queued, and the server merges and closes both.
			await ship.locator(`[data-ship-row='${first.id}']`).waitFor({ state: "detached", ...T });
			await until("both projects to be merged and closed", async () => [await containerOf(first.id), await containerOf(second.id)], (both) => both.every((c) => c.closedAt), 90_000);
			const [a, b] = [await containerOf(first.id), await containerOf(second.id)];
			expect([a.repos[0]!.pr?.state, b.repos[0]!.pr?.state]).toEqual(["merged", "merged"]);
			// One at a time, in the order they were queued.
			expect(a.repos[0]!.pr!.number).toBeLessThan(b.repos[0]!.pr!.number);
		}),
		180_000,
	);

	test(
		"Runs › Merge queue is the project's queue: the tab is current and the queue is read",
		journey("merge-queue-runs", () => [alex], async () => {
			await alex.goto(`${e2e.baseUrl}/${e2e.seeded.org.slug}/${project.key}/runs/merge-queue`, { waitUntil: "domcontentloaded" });
			await alex.locator("nav[aria-label='Runs'] a.p-tab[aria-current='page']", { hasText: "Merge queue" }).waitFor(T);
			// The queue merged everything already, or still shows it: either way the page reads the queue.
			await alex.locator("[data-merge-queue]").or(alex.getByText("Nothing is queued to merge")).first().waitFor(T);
		}),
		60_000,
	);

	test("the merge queue journey logged no errors", () => {
		expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
	});
});
