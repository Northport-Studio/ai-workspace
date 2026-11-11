import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Glob } from "bun";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, openCanvas, WIDE } from "./helpers.ts";

/**
 * Monitors in the web app, set up by hand: "New check", then "Write one by hand", makes a health check, a flow
 * or a cron monitor in one dialog, and the environment editor at the right makes an environment; they run at once.
 * "Draft from the repositories" under "New check" opens the agent's dialog. The flow is written in the editor (`{{env.HOST}}` completed from the environment) and run against
 * a stand-in server: it passes, the server goes down, it fails, and the one Monitors list says so under Running. Then
 * the flow on the board: an agent puts it and a second environment there (`yard-canvas monitor`) and connects them,
 * which sets the flow's environment; the block runs it. "Run now" on the flow's page runs a paused flow and leaves
 * its schedule alone, at 1440 and at 390 wide. A cron block shows when its job last ran. Old `?section=` addresses
 * open the matching section, and nothing overflows on a phone.
 *
 * The Checks list: a health check added by hand is a live flow of one step and its row is tagged "Health check"; a
 * check is read from an OpenAPI file; "Run with" runs the listed flows once with another environment and changes
 * nothing about them; the environment editor adds, changes and removes a variable and never shows (or is sent) a
 * saved secret; a failing flow's row says at which step, lists its steps, since when, links its last run, and
 * "Investigate" opens an investigation's tab.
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

/** One of the ways in under "New check": by hand, from an OpenAPI file, or drafted by the agent from the repositories. */
async function newCheck(page: Page, way: "hand" | "openapi" | "repository") {
	await page.locator("[data-add-check] button").click();
	await page.locator(`[data-add-check-way='${way}']`).click();
}

/** "Write one by hand", then the kind: the one dialog that makes a health check, a flow or a cron monitor that runs at once. */
async function byHand(page: Page, kind: "health" | "flow" | "cron") {
	await newCheck(page, "hand");
	const dialog = page.locator("[data-monitor-dialog='hand']");
	await dialog.waitFor({ timeout: 10_000 });
	await dialog.getByRole("tab", { name: { health: "Health check", flow: "API flow", cron: "Cron" }[kind], exact: true }).click();
	await page.locator(`[data-monitor-dialog='hand'][data-hand-kind='${kind}']`).waitFor({ timeout: 10_000 });
	return dialog;
}

type FlowItem = { id: string; name: string; liveAt: string | null; stepCount: number; environmentId: string | null; schedule: string | null; lastRun: { id: string; status: string; failedStep: number | null } | null };
const flows = async () => (await e2e.api<{ flows: FlowItem[] }>("alex", `/v1/workspaces/${ws}/monitors/flows`)).flows;
const checkRow = (page: Page, name: string) => page.locator(`[data-checks] [data-check-row][data-flow-name="${name}"]`);

describe("monitors", () => {
	test(
		"by hand: an environment and a flow that run at once; the flow passes, then fails, and its row in the list says at which step, since when, and links the run",
		journey("monitors", () => [alex], async () => {
			// With nothing there the page says so: no list and no filters. The one primary button, "New check", is a menu of the three ways in: by hand, from an OpenAPI file, or drafted by the agent.
			expect(await alex.locator("[data-monitors-filters]").count()).toBe(0);
			expect((await alex.locator("[data-add-check] button").innerText()).trim()).toBe("New check");
			await alex.locator("[data-add-check] button").click();
			expect(await alex.locator("[data-add-check-way]").evaluateAll((els) => els.map((el) => el.getAttribute("data-add-check-way")))).toEqual(["hand", "openapi", "repository"]);
			await alex.keyboard.press("Escape");
			await alex.locator("[data-add-check-way]").first().waitFor({ state: "detached" });
			await newCheck(alex, "repository");
			const setup = alex.locator("[data-draft-monitors-dialog]");
			await setup.getByRole("heading", { name: "Set up monitors from your repositories" }).waitFor({ timeout: 10_000 });
			await setup.getByRole("button", { name: "Cancel" }).click();
			await setup.waitFor({ state: "detached" });

			// An environment with the stand-in's address: "Environments" opens the editor at the right.
			await alex.locator("[data-environments-toggle] button").click();
			const editor = alex.locator("[data-monitors-group='environments'][data-open='true'] [data-environment-editor]");
			await editor.locator("[data-environment-none]").getByRole("button", { name: "New environment" }).click();
			const dialog = alex.locator("[data-monitor-dialog='environment']");
			await dialog.getByLabel("Name").fill("production");
			await dialog.getByRole("button", { name: "Create environment" }).click();
			const production = editor.locator("[data-environment='production']");
			await production.waitFor({ timeout: 10_000 });
			await production.getByLabel("New variable name").fill("HOST");
			await production.getByLabel("New variable value").fill(HOST);
			await production.getByRole("button", { name: "Add", exact: true }).click();
			await until("HOST is stored", () => production.locator("[data-env-var='HOST'] input").inputValue().catch(() => ""), (v) => v === HOST);
			// Now there is something: the three filters.
			await until("the filters", () => alex.locator("[data-monitors-filters]:visible [role='tab']").allInnerTexts(), (tabs) => tabs.join() === "Running 0,Failing 0,Drafts 0");

			// A flow by hand opens in its editor: it has no steps yet.
			const create = await byHand(alex, "flow");
			await create.getByLabel("Name").fill("Sign in journey");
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

			// The list says so too: the row says at which step and why, unfolds to its steps, since when, and links the run.
			await alex.locator("[data-monitors-back]").click();
			const row = alex.locator(`[data-monitors-group='running'] [data-flow-row='${flowId}']`);
			await row.locator("[data-monitor-status='Failing']").waitFor({ timeout: 10_000 });
			expect((await row.locator("[data-monitor-status]").innerText()).trim()).toBe("Failing");
			await until("why it fails", async () => (await row.locator("[data-check-result]").innerText()).trim(), (why) => why.startsWith("Step 1: expected 200, got 503"), 15_000);
			expect((await row.locator("[data-check-source]").innerText()).trim()).toBe("Written by hand");
			const details = row.locator("[data-check-details]");
			await row.locator("[data-check-toggle]").click();
			await details.locator("[data-check-steps] [data-step-row='1']").waitFor({ timeout: 15_000 });
			expect(await details.locator("[data-check-steps] [data-step-row]").count()).toBe(1);
			expect((await details.locator("[data-step-row='1']").innerText()).replace(/\s+/g, " ")).toContain("Expected 200, got 503");
			// (A run from the editor is not one of the flow's own runs: since when it fails is said once one of those failed, in a journey below.)
			expect((await details.locator("[data-check-since]").innerText()).trim()).toMatch(/^Failing/);
			const last = (await flows()).find((flow) => flow.id === flowId)!.lastRun!;
			expect(last).toMatchObject({ status: "failed", failedStep: 0 });
			expect(await details.getByRole("link", { name: "Open last run" }).getAttribute("href")).toContain(`/monitors/runs/${last.id}`);
			await row.locator("[data-check-investigate] button").waitFor();
			// The chevron folds the steps away and brings them back.
			await row.locator("[data-check-toggle]").click();
			await details.waitFor({ state: "detached", timeout: 5000 });
			await row.locator("[data-check-toggle]").click();
			await details.waitFor({ timeout: 5000 });
			// The Failing filter keeps it; the editor stays at the right.
			await alex.locator("[data-monitors-filters]:visible").getByText("Failing 1").click();
			await row.waitFor();
			expect(await alex.locator("[data-view='monitors']").getAttribute("data-monitors-filter")).toBe("failing");
			await alex.locator("[data-monitors-filters]:visible").getByText("Running 1").click();
		}),
		120_000,
	);

	test(
		"on the board: an agent puts the flow and an environment there, connecting is gone; the flow's environment is set on the flow; Run now from the block",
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

				await e2e.api("alex", `/v1/monitors/flows/${flowId}`, { method: "PATCH", json: { environmentId: staging.id } });
				await until("the flow runs in staging", async () => (await e2e.api<{ environmentId: string | null }>("alex", `/v1/monitors/flows/${flowId}`)).environmentId, (id) => id === staging.id, 15_000);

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
			// The row says what it waits for and that the job reported on time (when it last ran is on the block and its own page).
			expect((await row.locator("[data-monitor-detail]").innerText()).trim()).toMatch(/^Expects a ping /);
			expect((await row.locator("[data-check-kind-tag]").innerText()).trim()).toBe("Cron");
			expect(await row.locator("[data-monitor-status]").getAttribute("data-monitor-status")).toBe("Healthy");
			expect((await row.locator("[data-monitor-status]").innerText()).trim()).toBe("Passing");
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
				await phone.locator("[data-add-check] button").click();
				await phone.locator("[data-add-check-way='repository']").waitFor();
				await phone.keyboard.press("Escape");
				await keepShot(phone, "impl-monitors-page-phone");
				expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
			} finally {
				await phone.close();
			}
		}),
		60_000,
	);

	test(
		"the old Insights address of Monitors leads to Insights, where a database is listed with its address and how many stats use it, renamed and removed",
		journey("monitors-databases", () => [alex], async () => {
			// Connected as the stat form does it: the address is sealed, only host, port and database are shown.
			const source = await e2e.api<{ id: string; display: string; stats: number }>("alex", `/v1/workspaces/${ws}/insights/sources`, { json: { name: "shop-replica", url: "postgres://reader:s3cret-pw@db.example.com:5432/shop", sslMode: "require", allowSelfSigned: false } });
			expect(source.stats).toBe(0);
			await alex.goto(`${alex.url().split("/w/")[0]}/w/${e2e.seeded.workspace!.slug}/monitors?section=insights`, { waitUntil: "domcontentloaded" });
			await alex.waitForURL(/\/insights$/, { timeout: 20_000 });
			const section = alex.locator("[data-view='insights'] [data-insights-sources]");
			const row = section.locator(`[data-database-row='${source.id}']`);
			await row.waitFor({ timeout: 20_000 });
			const detail = await row.locator("[data-monitor-detail]").innerText();
			expect(detail).toContain("db.example.com:5432/shop");
			expect(detail).toContain("No stat uses it");
			expect(await alex.locator("body").innerText()).not.toContain("s3cret-pw");
			await alex.locator("[data-view='insights'] [data-insights-action='add-source']").first().waitFor();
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

/**
 * The Checks list and the environment editor, on a workspace of its own stack state: what the first journeys left
 * (the environments "production" and "staging", the flow by hand, the cron monitor) is what these start from.
 */
describe("the checks list", () => {
	let page: Page;
	const monitorsUrl = () => `${e2e.baseUrl}${e2e.path("/:org/w/:workspace/monitors")}`;
	const SECRET = "s3cr3t-token-91f2";
	/** Every answer the browser got from the API, as text: a saved secret must be in none of them. */
	const answers: string[] = [];

	test(
		"a health check added by hand in one dialog is a live flow of one step, and its row is tagged Health check",
		journey("checks-health", () => [page], async () => {
			healthy = true;
			page = await e2e.open("alex", "/:org/w/:workspace/monitors", WIDE);
			page.on("response", (res) => {
				if (res.url().startsWith(e2e.apiUrl)) void res.text().then((body) => answers.push(`${res.request().method()} ${res.url()}\n${body}`)).catch(() => {});
			});
			await page.locator("[data-view='monitors'] [data-checks]").waitFor({ timeout: 20_000 });
			const before = (await flows()).length;
			const dialog = await byHand(page, "health");
			// The dialog opens on the health check: one request, no editor to go through.
			expect((await dialog.locator("[data-hand-note]").innerText()).trim()).toContain("One request to any address");
			const add = dialog.getByRole("button", { name: "Add health check" });
			expect(await add.isDisabled()).toBe(true);
			await dialog.getByLabel("Name").fill("API is up");
			await dialog.getByLabel("Address").fill(`${HOST}/health`);
			await dialog.getByLabel("Every N minutes").fill("5");
			await add.click();
			await dialog.waitFor({ state: "detached", timeout: 15_000 });
			// It stays on the list: the check is there, known as what it is; its line says the one request.
			const row = checkRow(page, "API is up");
			await row.waitFor({ timeout: 15_000 });
			expect(new URL(page.url()).pathname.endsWith("/monitors")).toBe(true);
			await until("the row's kind", () => row.getAttribute("data-check-kind"), (kind) => kind === "Health check", 10_000);
			// … and says so, as a tag beside its name.
			expect((await row.locator("[data-check-kind-tag]").innerText()).trim()).toBe("Health check");
			await until("the row's line", async () => (await row.locator("[data-monitor-detail]").innerText()).trim(), (line) => line.startsWith(`GET ${HOST.replace("http://", "")}/health`), 10_000);
			expect((await row.locator("[data-check-source]").innerText()).trim()).toBe("Written by hand");
			// Through the API: a live flow of one GET step, on its schedule.
			const made = (await flows()).find((flow) => flow.name === "API is up")!;
			expect((await flows()).length).toBe(before + 1);
			expect(made.liveAt).not.toBeNull();
			expect(made.stepCount).toBe(1);
			expect(made.schedule).toBe("5m");
			const whole = await e2e.api<{ active: boolean; steps: { method: string; url: string }[] }>("alex", `/v1/monitors/flows/${made.id}`);
			expect(whole.active).toBe(true);
			expect(whole.steps.map((step) => `${step.method} ${step.url}`)).toEqual([`GET ${HOST}/health`]);
			// The flow written in the editor has one GET too; a flow of several steps is tagged "API flow" (the next journey).
		}),
		90_000,
	);

	test(
		"Written from an OpenAPI file: the file is read in the browser, its steps are listed, and Create flow makes the flow",
		journey("checks-openapi", () => [page], async () => {
			const spec = JSON.stringify({
				openapi: "3.0.0",
				info: { title: "Shop API", version: "1.0.0" },
				servers: [{ url: HOST }],
				paths: { "/health": { get: { summary: "Health", responses: { "200": { description: "ok" } } } }, "/orders": { get: { summary: "List orders", responses: { "200": { description: "ok" } } }, post: { summary: "Create order", responses: { "201": { description: "made" } } } } },
			});
			await newCheck(page, "openapi");
			const dialog = page.locator("[data-monitor-dialog='import']");
			await dialog.waitFor({ timeout: 10_000 });
			expect(await dialog.getAttribute("data-import-format")).toBe("openapi");
			await dialog.locator("[data-import-file-input]").setInputFiles({ name: "shop-api.json", mimeType: "application/json", buffer: Buffer.from(spec) });
			await dialog.locator("[data-import-file='shop-api.json']").waitFor({ timeout: 10_000 });
			// A chosen file is read at once: its steps are listed, and its title is the flow's name.
			const result = dialog.locator("[data-import-result]");
			await result.waitFor({ timeout: 15_000 });
			const text = (await result.innerText()).replace(/\s+/g, " ");
			for (const part of ["/health", "/orders"]) expect(text).toContain(part);
			expect(await result.getByLabel("Name").inputValue()).toBe("Shop API");
			expect(text).toContain("3 steps");
			await dialog.getByRole("button", { name: "Create flow" }).click();
			await page.waitForURL(/\/monitors\/flows\/flw_[^/]+\/edit/, { timeout: 15_000 });
			const id = page.url().split("/").at(-2)!;
			const made = await e2e.api<{ name: string; liveAt: string | null; steps: { method: string; url: string }[] }>("alex", `/v1/monitors/flows/${id}`);
			expect(made.name).toBe("Shop API");
			expect(made.steps.length).toBe(3);
			expect(made.steps.map((step) => step.method).sort()).toEqual(["GET", "GET", "POST"]);
			// Back on the list it is an API flow of three steps.
			await page.goto(monitorsUrl());
			const row = checkRow(page, "Shop API");
			await row.waitFor({ timeout: 20_000 });
			expect(await row.getAttribute("data-check-kind")).toBe("API flow");
			expect((await row.locator("[data-check-kind-tag]").innerText()).trim()).toBe("API flow");
			expect((await row.locator("[data-monitor-detail]").innerText()).trim()).toMatch(/^3 steps/);
		}),
		90_000,
	);

	test(
		"Run with another environment runs the listed flows once and shows those results; the flows keep their stored environment",
		journey("checks-run-with", () => [page], async () => {
			healthy = true;
			// An environment whose address answers nothing: the flow that reads {{env.HOST}} fails with it, and passes with its own.
			const broken = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/monitors/environments`, { json: { name: "broken" } });
			await e2e.api("alex", `/v1/monitors/environments/${broken.id}/vars/HOST`, { method: "PUT", json: { value: `${HOST}/nowhere`, secret: false } });
			const stored = async () => Object.fromEntries((await flows()).map((flow) => [flow.id, flow.environmentId]));
			const before = await stored();
			const ownRun = (await flows()).find((flow) => flow.id === flowId)!.lastRun?.id;
			await page.goto(monitorsUrl());
			const row = page.locator(`[data-checks] [data-flow-row='${flowId}']`);
			await row.waitFor({ timeout: 20_000 });
			const runWith = page.locator("[data-run-with]");
			await runWith.waitFor({ timeout: 10_000 });
			expect(await runWith.getAttribute("data-run-with")).toBe("");
			await runWith.getByRole("combobox", { name: "Run the checks with" }).click();
			await page.getByRole("option", { name: "broken" }).click();
			await until("it is the choice", () => runWith.getAttribute("data-run-with"), (id) => id === broken.id);
			// The rows show the one run: the flow that reads the environment fails with it.
			await until("the flow's try-out failed", () => row.locator("[data-monitor-status]").getAttribute("data-monitor-status"), (state) => state === "Failing", 60_000);
			await until("every try-out is back", async () => (await page.locator("[data-run-with-note]").innerText()).trim(), (note) => note.startsWith("These are the results of one run with broken."), 60_000);
			expect((await page.locator("[data-run-with-note]").innerText()).trim()).toContain("The checks keep their own environment");
			await row.locator("[data-check-toggle]").click();
			expect((await row.locator("[data-check-details] [data-check-since]").innerText()).trim()).toBe("One run with broken.");
			// Investigate is about the flow's own runs: not offered for a try-out.
			expect(await row.locator("[data-check-investigate]").count()).toBe(0);
			// Nothing about a flow changed: its environment is the stored one, and its own last run is what it was.
			expect(await stored()).toEqual(before);
			expect((await flows()).find((flow) => flow.id === flowId)!.lastRun?.id).toBe(ownRun);
			// Back to the stored ones: the note goes, and the rows say what the flows' own runs say.
			await runWith.getByRole("combobox", { name: "Run the checks with" }).click();
			await page.getByRole("option").first().click();
			await page.locator("[data-run-with-note]").waitFor({ state: "detached", timeout: 10_000 });
			expect(await runWith.getAttribute("data-run-with")).toBe("");
			expect(await stored()).toEqual(before);
		}),
		150_000,
	);

	test(
		"the environment editor adds, changes and removes a variable; a saved secret reads Secret, set and its value is in nothing the browser is sent",
		journey("checks-environment", () => [page], async () => {
			const editor = page.locator("[data-environment-editor]");
			type Env = { id: string; name: string; vars: { name: string; secret: boolean; value: string | null; set?: boolean }[] };
			const envs = async () => (await e2e.api<{ environments: Env[] }>("alex", `/v1/workspaces/${ws}/monitors/environments`)).environments;
			// "Environments" opens the editor beside the list.
			await page.locator("[data-view='monitors'] [data-environments-toggle] button").click();
			// The other environments are one press away: "staging".
			await editor.locator("[data-environment-other='staging']").click();
			const staging = editor.locator("[data-environment='staging']");
			await staging.waitFor({ timeout: 10_000 });
			expect((await editor.locator("[data-environment-used]").innerText()).replace(/\s+/g, " ")).toMatch(/Used by \d+ checks? and \d+ drafts?\.|No check uses it yet\./);
			const stagingId = (await envs()).find((env) => env.name === "staging")!.id;
			const vars = async () => (await envs()).find((env) => env.id === stagingId)!.vars;

			// Add.
			await staging.getByLabel("New variable name").fill("REGION");
			await staging.getByLabel("New variable value").fill("eu-west");
			await staging.getByRole("button", { name: "Add", exact: true }).click();
			await until("REGION is stored", async () => (await vars()).find((v) => v.name === "REGION")?.value ?? null, (value) => value === "eu-west", 10_000);
			// Change: the field saves when it is left.
			const region = staging.locator("[data-env-var='REGION'] input");
			await region.fill("us-east");
			await region.press("Enter");
			await until("REGION is changed", async () => (await vars()).find((v) => v.name === "REGION")?.value ?? null, (value) => value === "us-east", 10_000);

			// A secret: after it is saved the row says only that it is set.
			answers.length = 0;
			await staging.getByLabel("New variable name").fill("API_TOKEN");
			await staging.getByRole("checkbox", { name: /^Secret/ }).click();
			await staging.getByLabel("New variable value").fill(SECRET);
			await staging.getByRole("button", { name: "Add", exact: true }).click();
			const token = staging.locator("[data-env-var='API_TOKEN']");
			await token.locator("[data-secret-state]").waitFor({ timeout: 10_000 });
			expect((await token.locator("[data-secret-state]").innerText()).trim()).toBe("Secret, set");
			expect(await token.locator("input").count()).toBe(0);
			const kept = (await vars()).find((v) => v.name === "API_TOKEN")!;
			expect(kept.secret).toBe(true);
			expect(kept.value ?? null).toBeNull();
			// After a reload too, and in nothing the API answered this browser.
			await page.reload();
			await page.locator("[data-view='monitors'] [data-environments-toggle] button").click();
			await page.locator("[data-environment-editor] [data-environment-other='staging']").click();
			await page.locator("[data-environment='staging'] [data-env-var='API_TOKEN'] [data-secret-state]").waitFor({ timeout: 20_000 });
			expect(await page.locator("body").innerText()).not.toContain(SECRET);
			expect(await page.content()).not.toContain(SECRET);
			expect(answers.length).toBeGreaterThan(0);
			expect(answers.filter((answer) => answer.includes(SECRET)).map((answer) => answer.split("\n")[0])).toEqual([]);

			// Remove.
			await page.locator("[data-environment='staging']").getByRole("button", { name: "Remove REGION" }).click();
			await until("REGION is gone", async () => (await vars()).some((v) => v.name === "REGION"), (there) => !there, 10_000);
			await page.locator("[data-environment='staging'] [data-env-var='REGION']").waitFor({ state: "detached", timeout: 10_000 });
			// The environment's own menu: rename, make default, delete.
			await page.locator("[data-environment-menu] button").click();
			expect(await page.locator("[data-environment-action]").evaluateAll((els) => els.map((el) => el.getAttribute("data-environment-action")))).toEqual(["rename", "default", "delete"]);
			await page.keyboard.press("Escape");
		}),
		120_000,
	);

	test(
		"Investigate on a failing flow opens a new research project, its chat beside its doc, that asks why it fails",
		journey("checks-investigate", () => [page], async () => {
			// The flow fails in a run of its own.
			healthy = false;
			// It was paused on a schedule: on again, and run by hand only, so no run of its own gets in between.
			await e2e.api("alex", `/v1/monitors/flows/${flowId}`, { method: "PATCH", json: { schedule: null, active: true } });
			await e2e.api("alex", `/v1/monitors/flows/${flowId}/run`, { json: {} }).catch(() => {});
			await until("the flow's own run failed", async () => (await flows()).find((flow) => flow.id === flowId)!.lastRun?.status ?? null, (state) => state === "failed", 30_000);
			await page.goto(monitorsUrl());
			const row = page.locator(`[data-checks] [data-flow-row='${flowId}']`);
			await row.locator("[data-monitor-status='Failing']").waitFor({ timeout: 20_000 });
			expect((await row.locator("[data-monitor-status]").innerText()).trim()).toBe("Failing");
			// One of the flow's own runs failed: unfolded, the row says since when, and how many runs.
			await row.locator("[data-check-toggle]").click();
			expect((await row.locator("[data-check-details] [data-check-since]").innerText()).trim()).toMatch(/^Failing since \d\d:\d\d, 1 run\.$/);
			await row.locator("[data-check-details]").getByRole("link", { name: "Open last run" }).waitFor();
			type Sheet = { id: string | null; kind: string; investigation: { question: string } | null };
			const sheets = async () => (await e2e.api<{ sheets: Sheet[] }>("alex", `/v1/workspaces/${ws}/sheets`)).sheets;
			const had = (await sheets()).filter((sheet) => sheet.kind === "investigation").length;
			// As people have it: the investigation is a doc, its chat beside it.
			const docs = await e2e.open("alex", "/:org/w/:workspace/monitors", WIDE, { docs: true });
			try {
				const there = docs.locator(`[data-checks] [data-flow-row='${flowId}']`);
				await there.locator("[data-monitor-status='Failing']").waitFor({ timeout: 20_000 });
				await there.locator("[data-check-investigate] button").click();
				await docs.waitForURL(/\/docs\/doc_/, { timeout: 30_000 });
				await docs.locator("[data-doc-page]").waitFor({ timeout: 20_000 });
				await docs.locator("[data-doc-chats]").waitFor({ timeout: 15_000 });
				const made = (await sheets()).filter((sheet) => sheet.kind === "investigation");
				expect(made.length).toBe(had + 1);
				expect(made.some((sheet) => sheet.investigation?.question === 'Why does the check "Sign in journey" fail at step 1?')).toBe(true);
			} finally {
				await docs.context().close();
			}
			healthy = true;
		}),
		120_000,
	);
});
