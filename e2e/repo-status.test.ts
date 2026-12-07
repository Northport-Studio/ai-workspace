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
			expect(await atlas()).toMatchObject({ status: "error", state: "offline", error: "The computer disconnected." });

			// The block says the runner is offline, and since when, without a reload.
			await until("the block says the computer is offline", () => block.locator("[data-repo-error]").innerText().catch(() => ""), (t) => t.includes("The computer is offline."), 10_000);
			expect(await block.locator("[data-repo-error-detail]").innerText()).toMatch(/since (just now|\dm ago)/);

			// The runner is back: the failed fetch is tried again by itself and the error goes.
			await e2e.stack.runner.start();
			await until("the fetch was tried again", atlas, (r) => r.state === "ready" && r.error === null, 30_000);
			await until("the block shows its branch again", () => block.innerText(), (t) => t.includes("main") && !t.includes("The computer") && !t.includes("fetching"), 15_000);
			expect(await block.locator("[data-repo-error]").count()).toBe(0);
		}),
		120_000,
	);

	test(
		"a repository is added to and removed from a board: the workspace's copy comes and goes with its block, and undo brings both back",
		journey("repo-board", () => [page], async () => {
			const name = "northport/design-system";
			const copies = async () => (await e2e.api<{ repos: { repo: { fullName: string } }[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/repos`)).repos.map((r) => r.repo.fullName);
			const block = page.locator(TOP).filter({ has: page.getByText("Repository", { exact: true }) }).filter({ hasText: name });
			// Connected to the organization, on no board: the workspace has no copy of it.
			expect(await copies()).not.toContain(name);

			await page.locator("[aria-label='Canvas tools'] [data-tool='add']").click();
			await page.locator("[data-add-menu] [data-add='repo']").click();
			await page.locator(`[data-repo-option='${name}']`).click();
			await block.first().waitFor({ timeout: 15_000 });
			await until("the workspace has a copy", copies, (names) => names.includes(name), 15_000);

			// Its block goes: the confirmation says the repository itself stays, and the copy is given back a moment later.
			await page.keyboard.press("Delete");
			const dialog = page.getByRole("dialog").filter({ hasText: "Delete" });
			expect(await dialog.innerText()).toContain("it stays connected to the organization");
			await dialog.getByRole("button", { name: "Delete", exact: true }).click();
			await until("the block is gone", () => block.count(), (n) => n === 0);
			await until("the copy is given back", copies, (names) => !names.includes(name), 30_000);
			// atlas is still on the board: nothing else went.
			expect(await copies()).toContain("northport/atlas");

			// Undo: the block is back, and so is the copy, without anyone adding it again.
			await page.keyboard.press("Control+z");
			await block.first().waitFor({ timeout: 10_000 });
			await until("the copy is back", copies, (names) => names.includes(name), 20_000);
		}),
		120_000,
	);
});
