import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Glob } from "bun";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, openCanvas, WIDE } from "./helpers.ts";

/**
 * Monitors in the web app: an environment with a variable, a flow written in the editor (`{{env.HOST}}` completed
 * from the environment), run against a stand-in server: it passes, the server goes down, it fails. Then the flow on
 * the board: an agent puts it and a second environment there (`yard-canvas monitor`) and connects them, which sets
 * the flow's environment; the block runs it. The Monitors view at a phone's width does not overflow.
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
	await alex.waitForSelector("[data-view='monitors'] [data-monitors-flows]", { timeout: 20_000 });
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

describe("monitors", () => {
	test(
		"the view tabs are Board · Files · Monitors; an environment and a flow; the flow passes, then fails",
		journey("monitors", () => [alex], async () => {
			expect(await alex.locator("[data-view-row] [data-view-tab]").evaluateAll((tabs) => tabs.map((t) => t.getAttribute("data-view-tab")))).toEqual(["board", "files", "monitors"]);
			expect(await alex.locator("[data-view-tab='monitors']").getAttribute("aria-current")).toBe("page");

			// An environment with the stand-in's address.
			await alex.locator("[data-monitors-section='environments']").click();
			await alex.waitForSelector("[data-monitors-environments]");
			await alex.getByRole("button", { name: "New environment" }).click();
			const dialog = alex.locator("[data-monitor-dialog='environment']");
			await dialog.getByLabel("Name").fill("production");
			await dialog.getByRole("button", { name: "Create environment" }).click();
			await alex.locator("[data-environment='production']").waitFor({ timeout: 10_000 });
			const production = alex.locator("[data-environment='production']");
			await production.getByLabel("New variable name").fill("HOST");
			await production.getByLabel("New variable value").fill(HOST);
			await production.getByRole("button", { name: "Add", exact: true }).click();
			await until("HOST is stored", () => production.locator("[data-env-var='HOST'] input").inputValue().catch(() => ""), (v) => v === HOST);

			// A flow, opened in its editor.
			await alex.locator("[data-monitors-section='flows']").click();
			await alex.getByRole("button", { name: "New flow" }).click();
			const create = alex.locator("[data-monitor-dialog='flow']");
			await create.getByLabel("Name").fill("Health check");
			await create.getByRole("button", { name: "Create flow" }).click();
			await alex.waitForURL(/\/monitors\/flows\/flw_/, { timeout: 10_000 });
			flowId = alex.url().split("/").pop()!;
			await alex.locator("[data-view='flow-editor'] [data-flow-editor]").waitFor({ timeout: 10_000 });
			// Still Board · Files · Monitors, with Monitors current.
			expect(await alex.locator("[data-view-tab='monitors']").getAttribute("aria-current")).toBe("page");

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

			// The list says so too.
			await alex.locator("[data-monitors-back]").click();
			await alex.locator(`[data-flows-table] [data-flow-row='${flowId}'] [data-flow-status='Failing']`).waitFor({ timeout: 10_000 });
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
				const brief = e2e.seeded.blocks!.brief;
				const meta = await until("the canvas on the runner", () => [...new Glob(`**/.yard/canvas/${brief}.json`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })][0] ?? null, (f) => !!f, 15_000);
				const home = dirname(dirname(dirname(meta!)));
				const flow = await yardCanvas(home, { op: "monitor", id: flowId, title: "Health check" });
				const env = await yardCanvas(home, { op: "monitor", id: staging.id });
				expect(flow).toMatchObject({ ok: true });
				expect(env).toMatchObject({ ok: true });
				expect(await yardCanvas(home, { op: "monitor", id: flowId })).toMatchObject({ ok: true, blockId: flow.blockId, existing: true });

				const block = board.locator(`[data-bid='${flow.blockId}'] [data-flow-block]`);
				await block.waitFor({ timeout: 15_000 });
				// The pipeline shows the last run: the step failed.
				await block.locator("[data-flow-step='0'] [data-status='danger']").waitFor({ timeout: 10_000 });
				await board.locator(`[data-bid='${env.blockId}'] [data-environment-block] [data-env-var='HOST']`).waitFor({ timeout: 10_000 });

				expect(await yardCanvas(home, { op: "connect", from: env.blockId, to: flow.blockId })).toMatchObject({ ok: true });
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
		"at a phone's width the sections are a menu and nothing overflows",
		journey("monitors-phone", () => [], async () => {
			const phone = await e2e.open("alex", "/:org/w/:workspace/monitors", { width: 390, height: 844 }, { touch: true });
			try {
				await phone.locator("[data-monitors-section-menu]").waitFor({ timeout: 20_000 });
				await phone.locator("[data-flows-list] [data-flow-row]").first().waitFor({ timeout: 10_000 });
				expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
				await phone.locator("[data-monitors-section-menu]").click();
				await phone.getByRole("menu", { name: "Monitor sections" }).locator("[data-monitors-section='cron']").click();
				await phone.waitForURL(/section=cron/);
				await phone.locator("[data-monitors-cron]").waitFor();
			} finally {
				await phone.close();
			}
		}),
		60_000,
	);
});
