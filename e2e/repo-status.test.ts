import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, openCanvas, TOP } from "./helpers.ts";

/**
 * The repository block on the canvas says what is true now: the runner going
 * away shows within seconds, and a fetch that failed because of it is tried
 * again when the runner is back, so the error goes without anyone reloading.
 */
let e2e: E2E;
let page: Page;
/** When the canvas opened: its repository block asked for a fetch then. */
let openedAt = 0;

beforeAll(async () => {
	e2e = await startE2E();
	openedAt = Date.now();
	page = await openCanvas(e2e, "alex");
}, 120_000);
afterAll(() => e2e?.stop());

type Mounted = { status: string; state: string; error: string | null };

describe("the repository block", () => {
	test(
		"a fetch cut off by the runner going away shows the runner offline, and clears by itself when the runner is back",
		journey("repo-status", () => [page], async () => {
			const block = page.locator(TOP).filter({ has: page.getByText("Repository", { exact: true }) }).filter({ hasText: "northport/atlas" }).first();
			await block.waitFor({ timeout: 15_000 });
			expect(await block.locator("[data-repo-error]").count()).toBe(0);
			const atlas = async () => (await e2e.api<{ repos: (Mounted & { repo: { slug: string } })[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/repos`)).repos.find((r) => r.repo.slug === "atlas")!;

			// The block on screen fetched when the canvas opened, and the API skips another fetch for 30 s after one: wait that out.
			await new Promise((resolve) => setTimeout(resolve, Math.max(0, openedAt + 31_000 - Date.now())));
			// A fetch is under way when the runner goes: it stops answering, then its connection drops.
			e2e.stack.runner.freeze();
			const fetching = e2e.api("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/repos/${e2e.seeded.repos!.atlas!.id}/fetch`, { method: "POST" }).catch(() => null);
			await until("the fetch is running", atlas, (r) => r.state === "fetching");
			await e2e.stack.runner.stop();
			await fetching;
			expect(await atlas()).toMatchObject({ status: "error", state: "offline", error: "The runner disconnected." });

			// The block says the runner is offline, and since when, without a reload.
			await until("the block says the runner is offline", () => block.locator("[data-repo-error]").innerText().catch(() => ""), (t) => t.includes("The runner is offline."), 10_000);
			expect(await block.locator("[data-repo-error-detail]").innerText()).toMatch(/since (just now|\dm ago)/);

			// The runner is back: the failed fetch is tried again by itself and the error goes.
			await e2e.stack.runner.start();
			await until("the fetch was tried again", atlas, (r) => r.state === "ready" && r.error === null, 30_000);
			await until("the block shows its branch again", () => block.innerText(), (t) => t.includes("main") && !t.includes("The runner") && !t.includes("fetching"), 15_000);
			expect(await block.locator("[data-repo-error]").count()).toBe(0);
		}),
		120_000,
	);
});
