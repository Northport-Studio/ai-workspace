import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { gotoScope, journey, keepShot, seededProject, WIDE } from "./helpers.ts";

/**
 * Runs (plan W40–W46): the scripted agent's turn on a project is a run in the org's runs index. Runs › Overview at
 * `/<org>/all/runs` lists it under Recent runs; a click opens its page (`/runs/<id>`) with its number and title. The
 * tabs Running, Tests and Merge queue are pages of their own, and a project's scope shows its own runs. On a phone
 * the overview fits the 390px screen.
 */
let e2e: E2E;
let desk: Page | undefined;
let phone: Page | undefined;
let project: { id: string; key: string; name: string };
let run: { id: string; number: number; title: string };

const T = { timeout: 20_000 };
const stamp = Date.now().toString(36).slice(-5);

interface RunDto {
	id: string;
	number: number;
	title: string;
	status: string;
	projectId: string | null;
}

beforeAll(async () => {
	e2e = await startE2E();
	project = await seededProject(e2e);
	// A project whose scripted agent writes one file: its turn is a run.
	const title = `Runs journey ${stamp}`;
	await e2e.api("alex", `/v1/workspaces/${project.id}/containers`, {
		json: { title, flow: "direct", instructions: `${title}\n@@write atlas/runs-${stamp}.md\n- ${title}\n@@end`, blockIds: [], repos: [{ repoId: e2e.seeded.repos!.atlas!.id, mode: "worktree" }] },
	});
	const list = await until(
		"the agent's turn in the runs index",
		() => e2e.api<{ runs: RunDto[] }>("alex", `/v1/orgs/${e2e.seeded.org.id}/runs`),
		(l) => l.runs.some((r) => r.projectId === project.id && r.status !== "running" && r.status !== "queued"),
		90_000,
	);
	run = list.runs.find((r) => r.projectId === project.id)!;
}, 240_000);

afterAll(async () => {
	await e2e?.stop();
});

describe("runs", () => {
	test(
		"the overview lists the agent's run, and a click opens its page",
		journey("runs-overview", () => [desk], async () => {
			desk = await e2e.open("alex", "/:org/all/runs", WIDE);
			const row = desk.locator(`[aria-label='Recent runs'] [data-run='${run.number}']`);
			await row.waitFor(T);
			await keepShot(desk, "runs-overview");
			await row.locator("a").first().click();
			await desk.waitForURL(new RegExp(`/runs/${run.id}(\\?|$)`), T);
			const detail = desk.locator(`.y-run[data-run='${run.number}']`);
			await detail.waitFor(T);
			await until("the run's title", () => detail.textContent(), (text) => !!text?.includes(run.title), 20_000);
			await keepShot(desk, "runs-detail");
		}),
		120_000,
	);

	test(
		"Running, Tests and Merge queue are tabs of their own, and a project's scope has its runs",
		journey("runs-tabs", () => [desk], async () => {
			desk ??= await e2e.open("alex", "/:org/all/runs", WIDE);
			for (const [label, path] of [
				["Running", "/runs/running"],
				["Tests", "/runs/tests"],
				["Merge queue", "/runs/merge-queue"],
			] as const) {
				await gotoScope(e2e, desk, "all", path);
				await desk.locator(`nav[aria-label='Runs'] a.p-tab[aria-current='page']`, { hasText: label }).waitFor(T);
				await keepShot(desk, `runs-${label.toLowerCase().replace(" ", "-")}`);
			}
			await gotoScope(e2e, desk, project.key, "/runs");
			await desk.locator(`[aria-label='Recent runs'] [data-run='${run.number}']`).waitFor(T);
		}),
		120_000,
	);

	test(
		"on a phone the overview fits the screen",
		journey("runs-phone", () => [phone], async () => {
			phone = await e2e.open("alex", "/:org/all/runs", { width: 390, height: 844 }, { touch: true });
			await phone.locator("section[aria-label='Recent runs']").waitFor(T);
			expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
			await keepShot(phone, "runs-phone");
		}),
		90_000,
	);
});
