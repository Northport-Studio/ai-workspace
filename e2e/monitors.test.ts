import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Glob } from "bun";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, openCanvas, WIDE } from "./helpers.ts";

/**
 * Monitors in the web app, set up by hand: "New monitor", then the kind, makes an environment and a flow
 * that run at once. The flow is written in the editor (`{{env.HOST}}` completed from the environment) and run against
 * a stand-in server: it passes, the server goes down, it fails, and the one Monitors list says so under Running. Then
 * the flow on the board: an agent puts it and a second environment there (`yard-canvas monitor`) and connects them,
 * which sets the flow's environment; the block runs it. "Run now" on the flow's page runs a paused flow and leaves
 * its schedule alone, at 1440 and at 390 wide. A cron block shows when its job last ran. Old `?section=` addresses
 * open the matching section, and nothing overflows on a phone.
 */
let e2e: E2E;
let alex: Page;
let healthy = true;
const target = Bun.serve({
	port: 0,
	fetch(req) {
		const url = new URL(req.url);
		if (url.pathname === "/health") return healthy ? Response.json({ ok: true, version: "1.4.2" }) : Response.json({ ok: false, error: "database unreachable" }, { status: 503 });
		return new Response("not found", { status: 404 });
	},
});
const HOST = `http://127.0.0.1:${target.port}`;
let flowId = "";
let ws = "";

beforeAll(async () => {
	e2e = await startE2E();
	ws = e2e.seeded.workspace!.id;
	alex = await e2e.open("alex", "/:org/w/:workspace/monitors", WIDE);
	await alex.waitForSelector("[data-view='monitors'] [data-monitors-list] [data-monitors-state='empty']", { timeout: 20_000 });
}, 120_000);
afterAll(async () => {
	target.stop(true);
	await e2e?.stop();
});

const status = (page: Page) => page.locator("[data-view='flow-editor'] [data-monitors-row] [data-flow-status]");

/** What `yard-canvas` does in a box: leaves a request, then waits for the runner's answer. */
async function yardCanvas(home: string, request: Record<string, unknown>): Promise<{ ok: boolean; blockId?: string; error?: string }> {
	const dir = join(home, ".yard", "run", "canvas");
	mkdirSync(dir, { recursive: true });
	const name = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
	writeFileSync(join(dir, `.${name}.tmp`), JSON.stringify(request));
	renameSync(join(dir, `.${name}.tmp`), join(dir, `${name}.json`));
	return until(
		"the runner's answer",
		async () => {
			try {
				return JSON.parse(readFileSync(join(dir, `${name}.result.json`), "utf8"));
			} catch {
				return null;
			}
		},
		(answer) => !!answer,
		15_000,
	);
}

/** The workspace's home on the runner: where the seeded brief (a block of its board) is kept. */
async function homeOf(): Promise<string> {
	const brief = e2e.seeded.blocks!.brief;
	const meta = await until("the canvas on the runner", () => [...new Glob(`**/.yard/canvas/${brief}.json`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })][0] ?? null, (f) => !!f, 15_000);
	return dirname(dirname(dirname(meta!)));
}

/** "New monitor", then the kind: the dialogs that make a monitor that runs at once. */
async function byHand(page: Page, kind: "flow" | "cron" | "environment") {
	await page.getByRole("button", { name: "New monitor" }).click();
	await page.locator(`[data-by-hand='${kind}']`).click();
	await page.locator(`[data-monitor-dialog='${kind}']`).waitFor({ timeout: 10_000 });
}

describe("monitors", () => {
	test(
		"New monitor, by hand: an environment and a flow that run at once; the flow passes, then fails, and the list says so under Running",
		journey("monitors", () => [alex], async () => {
			// Two ways in: "New monitor" by hand, and the one primary button, "Set up monitors", for the agent. Then the three filters.
			await alex.locator("[data-view='monitors']").getByRole("button", { name: "Set up monitors" }).click();
			const setup = alex.locator("[data-draft-monitors-dialog]");
			await setup.getByRole("heading", { name: "Set up monitors from your repositories" }).waitFor({ timeout: 10_000 });
			await setup.getByRole("button", { name: "Cancel" }).click();
			await setup.waitFor({ state: "detached" });
			expect(await alex.locator("[data-monitors-filters]:visible [role='tab']").allInnerTexts()).toEqual(["Running 0", "Failing 0", "Drafts 0"]);

			// An environment with the stand-in's address.
			await byHand(alex, "environment");
			const dialog = alex.locator("[data-monitor-dialog='environment']");
			await dialog.getByLabel("Name").fill("production");
			await dialog.getByRole("button", { name: "Create environment" }).click();
			await alex.locator("[data-monitors-group='environments'] [data-list-section-toggle]").click();
			const production = alex.locator("[data-environment='production']");
			await production.waitFor({ timeout: 10_000 });
			await production.getByLabel("New variable name").fill("HOST");
			await production.getByLabel("New variable value").fill(HOST);
			await production.getByRole("button", { name: "Add", exact: true }).click();
			await until("HOST is stored", () => production.locator("[data-env-var='HOST'] input").inputValue().catch(() => ""), (v) => v === HOST);

			// A flow by hand opens in its editor: it has no steps yet.
			await byHand(alex, "flow");
			const create = alex.locator("[data-monitor-dialog='flow']");
			await create.getByLabel("Name").fill("Health check");
			await create.getByRole("button", { name: "Create flow" }).click();
			await alex.waitForURL(/\/monitors\/flows\/flw_[^/]+\/edit/, { timeout: 10_000 });
			flowId = alex.url().split("/").at(-2)!;
			await alex.locator("[data-view='flow-editor'] [data-flow-editor]").waitFor({ timeout: 10_000 });
			// Made by hand, it is live at once: not a draft.
			expect((await e2e.api<{ liveAt: string | null }>("alex", `/v1/monitors/flows/${flowId}`)).liveAt).not.toBeNull();

			// One step: {{env. offers the environment's variables.
			await alex.getByRole("button", { name: "Add step" }).click();
			const url = alex.getByRole("combobox", { name: "URL" });
			await url.fill("");
			await url.pressSequentially("{{env.");
			await alex.locator("[data-template-option='env.HOST']").waitFor({ timeout: 5000 });
			expect(await alex.locator("[data-template-option='env.HOST']").textContent()).toContain(HOST.replace("http://", ""));
			await url.press("Enter");
			await url.press("End");
			await url.pressSequentially("/health");
			expect(await url.inputValue()).toBe("{{env.HOST}}/health");

			// It passes.
			await alex.getByRole("button", { name: "Run flow" }).click();
			await until("the flow passes", () => status(alex).getAttribute("data-flow-status").catch(() => null), (s) => s === "Passing", 30_000);
			await alex.locator("[data-step-response]").filter({ hasText: "1.4.2" }).waitFor({ timeout: 5000 });
			const stored = await e2e.api<{ steps: { url: string }[]; environmentId: string | null }>("alex", `/v1/monitors/flows/${flowId}`);
			expect(stored.steps[0]!.url).toBe("{{env.HOST}}/health");
			expect(stored.environmentId).not.toBeNull();

			// The server goes down: it fails, and says why.
			healthy = false;
			await alex.getByRole("button", { name: "Run flow" }).click();
			await until("the flow fails", () => status(alex).getAttribute("data-flow-status").catch(() => null), (s) => s === "Failing", 30_000);
			await alex.locator("[data-run-step][data-step-status='failed']").filter({ hasText: "got 503" }).first().waitFor({ timeout: 5000 });

			// The list says so too: one row under Running, and the Failing filter keeps it.
			await alex.locator("[data-monitors-back]").click();
			const row = alex.locator(`[data-monitors-group='running'] [data-flow-row='${flowId}']`);
			await row.locator("[data-monitor-status='Failing']").waitFor({ timeout: 10_000 });
			await row.getByRole("button", { name: "Run now" }).waitFor();
			await alex.locator("[data-monitors-filters]:visible").getByText("Failing 1").click();
			await row.waitFor();
			expect(await alex.locator("[data-monitors-group]").evaluateAll((els) => els.map((el) => el.getAttribute("data-monitors-group")))).toEqual(["running"]);
		}),
		120_000,
	);

	test(
		"on the board: an agent puts the flow and an environment there and connects them, which sets the flow's environment; Run now from the block",
		journey("monitors-board", () => [alex], async () => {
			healthy = true;
			const staging = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/monitors/environments`, { json: { name: "staging" } });
			await e2e.api("alex", `/v1/monitors/environments/${staging.id}/vars/HOST`, { method: "PUT", json: { value: HOST, secret: false } });

			const board = await openCanvas(e2e, "alex", WIDE);
			try {
				// The workspace's home on the runner: where the seeded brief (a block of its board) is kept.
				const flow = await yardCanvas(await homeOf(), { op: "monitor", id: flowId, title: "Health check" });
				const env = await yardCanvas(await homeOf(), { op: "monitor", id: staging.id });
				expect(flow).toMatchObject({ ok: true });
				expect(env).toMatchObject({ ok: true });
				expect(await yardCanvas(await homeOf(), { op: "monitor", id: flowId })).toMatchObject({ ok: true, blockId: flow.blockId, existing: true });

				const block = board.locator(`[data-bid='${flow.blockId}'] [data-flow-block]`);
				await block.waitFor({ timeout: 15_000 });
				// A monitor made by hand is not a draft: no dashed block, and no line above the board.
				expect(await block.getAttribute("data-draft")).toBeNull();
				expect(await board.locator("[data-drafts-line]").count()).toBe(0);
				// The pipeline shows the last run: the step failed.
				await block.locator("[data-flow-step='0'] [data-status='danger']").waitFor({ timeout: 10_000 });
				await board.locator(`[data-bid='${env.blockId}'] [data-environment-block] [data-env-var='HOST']`).waitFor({ timeout: 10_000 });

				expect(await yardCanvas(await homeOf(), { op: "connect", from: env.blockId, to: flow.blockId })).toMatchObject({ ok: true });
				await until("the connector set the flow's environment", async () => (await e2e.api<{ environmentId: string | null }>("alex", `/v1/monitors/flows/${flowId}`)).environmentId, (id) => id === staging.id, 15_000);

				await block.getByRole("button", { name: "Run now" }).click();
				await block.locator("[data-flow-step='0'] [data-status='ok']").waitFor({ timeout: 30_000 });
			} finally {
				await board.close();
			}
		}),
		120_000,
	);

	test(
		"Run now on the flow's page runs a paused flow, shows its steps and leaves the schedule as it was, at 1440 and at 390 wide",
		journey("monitors-run-now", () => [alex], async () => {
			healthy = true;
			// On a schedule, and paused.
			await e2e.api("alex", `/v1/monitors/flows/${flowId}`, { method: "PATCH", json: { schedule: "5m", active: false } });
			const before = await e2e.api<{ active: boolean; schedule: string | null; nextRunAt: string | null; lastRun: { id: string } | null }>("alex", `/v1/monitors/flows/${flowId}`);
			expect(before).toMatchObject({ active: false, schedule: "5m" });

			const wide = await e2e.open("alex", `/:org/w/:workspace/monitors/flows/${flowId}`, { width: 1440, height: 900 });
			const phone = await e2e.open("alex", `/:org/w/:workspace/monitors/flows/${flowId}`, { width: 390, height: 844 }, { touch: true });
			try {
				for (const page of [wide, phone]) {
					const actions = page.locator("[data-view='flow'] [data-flow-actions]");
					await actions.getByRole("button", { name: "Run now" }).waitFor({ timeout: 20_000 });
					// Both are in the title bar, on screen, at this width.
					for (const name of ["Run now", "Edit steps"]) {
						const box = await actions.getByRole(name === "Run now" ? "button" : "link", { name }).boundingBox();
						expect(box).not.toBeNull();
						expect(box!.x).toBeGreaterThanOrEqual(0);
						expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
						expect(box!.y).toBeLessThan(140);
					}
					expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
					await page.locator("[data-flow-last-run]").waitFor();
					expect(await page.locator("[data-flow-schedule]").innerText()).toContain("Every 5 min, paused");
				}
				await keepShot(phone, "impl-monitors-flow-page-phone");
				// Run it by hand on the phone: the steps show as they finish, and the wide page follows.
				await phone.locator("[data-flow-actions]").getByRole("button", { name: "Run now" }).click();
				await phone.locator("[data-flow-step='0'][data-step-state='Passed']").waitFor({ timeout: 30_000 });
				await wide.locator("[data-flow-step='0'][data-step-state='Passed']").waitFor({ timeout: 15_000 });
				const after = await until("the run by hand", () => e2e.api<{ active: boolean; schedule: string | null; nextRunAt: string | null; lastRun: { id: string; triggeredBy?: string } | null }>("alex", `/v1/monitors/flows/${flowId}`), (f) => !!f.lastRun && f.lastRun.id !== before.lastRun?.id, 15_000);
				// Still paused, on the same schedule.
				expect({ active: after.active, schedule: after.schedule, nextRunAt: after.nextRunAt }).toEqual({ active: false, schedule: "5m", nextRunAt: before.nextRunAt });
				expect(await wide.locator("[data-flow-last-run]").innerText()).toMatch(/just now|1m ago/);
			} finally {
				await wide.close();
				await phone.close();
			}
		}),
		120_000,
	);

	test(
		"a running cron block says it has not run yet, then when its job last ran and how long it took; the Monitors list says the same",
		journey("monitors-cron-block", () => [alex], async () => {
			const cron = await e2e.api<{ id: string; pingUrl: string }>("alex", `/v1/workspaces/${ws}/monitors/cron`, { json: { name: "Nightly export", schedule: "1h" } });
			const board = await openCanvas(e2e, "alex", WIDE);
			try {
				const placed = await yardCanvas(await homeOf(), { op: "monitor", id: cron.id, title: "Nightly export" });
				expect(placed).toMatchObject({ ok: true });
				const line = board.locator(`[data-bid='${placed.blockId}'] [data-cron-block] [data-cron-last-run]`);
				await line.waitFor({ timeout: 15_000 });
				expect(await line.innerText()).toBe("Has not run yet");
				// The job reports: it took two minutes.
				const pinged = await fetch(cron.pingUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ durationMs: 120_000 }) });
				expect(pinged.ok).toBe(true);
				await until("the block's last run", () => line.innerText(), (text) => /^Last ran today \d\d:\d\d, 2 min$/.test(text), 15_000);
				// The same line on its row in the board's list view …
				await board.locator("[data-board-view-switch] [data-board-view='list']").click();
				await until("the row's last run", () => board.locator(`[data-list-row='${placed.blockId}'] [data-list-detail]`).innerText().catch(() => ""), (text) => /^Last ran today \d\d:\d\d, 2 min$/.test(text), 15_000);
				await board.locator("[data-board-view-switch] [data-board-view='canvas']").click();
			} finally {
				await board.close();
			}
			// … and on the Monitors page.
			await alex.goto(alex.url().replace(/\/monitors.*$/, "/monitors?section=cron"));
			const row = alex.locator(`[data-monitors-group='running'][data-open='true'] [data-cron-row='${cron.id}']`);
			await row.waitFor({ timeout: 15_000 });
			expect(await row.locator("[data-monitor-note]").innerText()).toMatch(/^Last ran today \d\d:\d\d, 2 min$/);
			await alex.setViewportSize({ width: 1440, height: 900 });
			await keepShot(alex, "impl-monitors-page-by-hand");
			await alex.setViewportSize(WIDE);
		}),
		90_000,
	);

	test(
		"old ?section= addresses open the matching section; at a phone's width nothing overflows",
		journey("monitors-phone", () => [], async () => {
			const phone = await e2e.open("alex", "/:org/w/:workspace/monitors?section=environments", { width: 390, height: 844 }, { touch: true });
			try {
				await phone.locator("[data-monitors-group='environments'][data-open='true'] [data-environment='production']").waitFor({ timeout: 20_000 });
				expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
				await phone.goto(phone.url().replace("section=environments", "section=alerts"));
				await phone.locator("[data-monitors-group='alerts'][data-open='true'] [data-monitors-part='alerts'] [data-monitors-alerts]").waitFor({ timeout: 20_000 });
				await phone.goto(phone.url().replace("section=alerts", "section=flows"));
				await phone.locator(`[data-monitors-group='running'][data-open='true'] [data-flow-row='${flowId}']`).waitFor({ timeout: 20_000 });
				await phone.getByRole("button", { name: "New monitor" }).waitFor();
				await keepShot(phone, "impl-monitors-page-phone");
				expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
			} finally {
				await phone.close();
			}
		}),
		60_000,
	);

	test(
		"Databases on the Monitors page: the old Insights address opens the section; a database is listed with its address and how many stats use it, renamed and removed",
		journey("monitors-databases", () => [alex], async () => {
			// Connected as the stat form does it: the address is sealed, only host, port and database are shown.
			const source = await e2e.api<{ id: string; display: string; stats: number }>("alex", `/v1/workspaces/${ws}/insights/sources`, { json: { name: "shop-replica", url: "postgres://reader:s3cret-pw@db.example.com:5432/shop", sslMode: "require", allowSelfSigned: false } });
			expect(source.stats).toBe(0);
			await alex.goto(`${alex.url().split("/w/")[0]}/w/${e2e.seeded.workspace!.slug}/monitors?section=insights`, { waitUntil: "domcontentloaded" });
			const section = alex.locator("[data-monitors-group='databases'][data-open='true']");
			const row = section.locator(`[data-database-row='${source.id}']`);
			await row.waitFor({ timeout: 20_000 });
			const detail = await row.locator("[data-monitor-detail]").innerText();
			expect(detail).toContain("db.example.com:5432/shop");
			expect(detail).toContain("No stat uses it");
			expect(await alex.locator("body").innerText()).not.toContain("s3cret-pw");
			await section.getByRole("button", { name: "Connect a database" }).waitFor();
			await keepShot(alex, "impl-monitors-databases");

			// Rename.
			await row.getByRole("button", { name: "Rename" }).click();
			const rename = alex.locator("[data-database-dialog='rename']");
			await rename.getByLabel("Name", { exact: true }).fill("shop-readonly");
			await rename.getByRole("button", { name: "Rename" }).click();
			await until("the new name", () => row.getAttribute("data-database-name"), (name) => name === "shop-readonly", 15_000);

			// Remove asks first, and says what goes with it.
			await row.getByRole("button", { name: "Remove…" }).click();
			const confirm = alex.getByRole("alertdialog").or(alex.getByRole("dialog")).filter({ hasText: 'Remove "shop-readonly"?' });
			await confirm.waitFor({ timeout: 10_000 });
			expect(await confirm.innerText()).toContain("No stat uses it.");
			await confirm.getByRole("button", { name: "Remove database" }).click();
			await row.waitFor({ state: "detached", timeout: 15_000 });
			expect((await e2e.api<{ sources: unknown[] }>("alex", `/v1/workspaces/${ws}/insights/sources`)).sources).toHaveLength(0);
		}),
		90_000,
	);
});
