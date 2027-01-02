/**
 * First run, out of the box (docs/public/getting-started.md): a person with nothing yet. Yard for desktop asks for a
 * code (`POST /v1/connect/start`, as `yard connect` does), the browser signs them up on the way to that code, they
 * confirm this computer on the connect page, and its runner starts with the token the poll hands it (here in-process,
 * as the demo stack runs its runner). Then New organization: a name and the first project, the computer step already
 * done, the agent step skipped, and the project opens on its Items. An item is made, Docs open, and the
 * organization's home shows what is left on its checklist. No GitHub, hosting, cloud or seeded data is used: the
 * new organization cannot see the seeded one's machines.
 *
 * With YARD_E2E_SHOTS set, each step is pictured there (`w14-start-*.png`).
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { windowsTools } from "../apps/web/scripts/stack.ts";
import { type E2E, snapshotFailure, startE2E, until } from "./harness.ts";
import { keepShot, WIDE } from "./helpers.ts";

const T = { timeout: 20_000 };
const PASSWORD = "a long enough password";
const EMAIL = "mira@fernstudio.dev";
const MACHINE = { hostname: "MIRA-LAPTOP", os: "linux", arch: "x64", mode: "docker", cpus: 8, memBytes: 16e9, version: "0.66.0" };

let e2e: E2E;
let runner: { stop(): Promise<void> } | null = null;
beforeAll(async () => {
	e2e = await startE2E();
}, 120_000);
afterAll(async () => {
	await runner?.stop().catch(() => {});
	await e2e?.stop();
});

/** The newest email "sent" to an address (the API keeps them for tests). */
async function lastEmail(to: string): Promise<string> {
	const res = await fetch(`${e2e.apiUrl}/v1/test/outbox?to=${encodeURIComponent(to)}`, { headers: { origin: e2e.baseUrl } });
	const { messages } = (await res.json()) as { messages: { text: string }[] };
	return messages.at(-1)?.text ?? "";
}

/** What Yard for desktop does on Connect: asks for a code for this machine (no account, no cookie). */
async function startConnect(): Promise<{ code: string; deviceToken: string; verifyUrl: string }> {
	const res = await fetch(`${e2e.apiUrl}/v1/connect/start`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ machine: MACHINE, purpose: "connect" }) });
	expect(res.status).toBe(200);
	return (await res.json()) as { code: string; deviceToken: string; verifyUrl: string };
}

/** The machine's side once confirmed: its registration's setup token. */
async function pollConnect(deviceToken: string): Promise<{ status: string; registrations?: { runnerId: string; scope: string; token: string }[] }> {
	const res = await fetch(`${e2e.apiUrl}/v1/connect/poll`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ deviceToken }) });
	return (await res.json()) as { status: string; registrations?: { runnerId: string; scope: string; token: string }[] };
}

/** This computer's runner, started the way the demo stack starts its own (the process driver is for tests only). */
async function startRunner(token: string): Promise<{ stop(): Promise<void> }> {
	const src = join(import.meta.dir, "..", "apps", "runner", "src");
	const { Runner } = await import(join(src, "runner.ts"));
	const { loadConfig } = await import(join(src, "config.ts"));
	const dataDir = realpathSync(mkdtempSync(join(tmpdir(), "yard-first-run-")));
	const windows = process.platform === "win32";
	const config = loadConfig({ RUNNER_DATA_DIR: dataDir, ...(windows ? { RUNNER_MODE: "direct" } : { RUNNER_DRIVER: "process" }), RUNNER_UNSAFE_NO_ISOLATION: "1", RUNNER_POSIX_MODE: "off", RUNNER_BOX_IDLE_MINUTES: "0", RUNNER_ENABLE_FAKE_AGENT: "1", RUNNER_LOAD_GATE: "0", RUNNER_LAYOUT_V2_NEW_HOMES: "1" });
	if (windows) await windowsTools(dataDir, config);
	const next = new Runner(config, { docTimings: { materializeMs: 100 } });
	const link = next.connect(e2e.apiUrl, token);
	await link.waitUntilConnected(10_000);
	return { stop: () => next.stop() };
}

describe("first run", () => {
	test("download, connect this computer, sign up, name the organization and work in its first project with nothing else set up", async () => {
		const connect = await startConnect();
		expect(connect.verifyUrl).toContain(`/connect?code=${connect.code}`);
		const next = `/connect?code=${connect.code}`;
		// The connect page asks a signed-out person to sign in; a new one signs up on the way back to it.
		const page: Page = await e2e.open(null, `/signup?next=${encodeURIComponent(next)}`, WIDE);
		try {
			await page.waitForSelector("form[data-page='signup']", T);
			await keepShot(page, "w14-start-01-signup");
			await page.fill("form[data-page='signup'] input[name='name']", "Mira Okafor");
			await page.fill("form[data-page='signup'] input[name='email']", EMAIL);
			await page.fill("form[data-page='signup'] input[name='password']", PASSWORD);
			await page.click("form[data-page='signup'] button[type='submit']");
			await page.waitForURL(/\/verify/, T);
			const code = (await lastEmail(EMAIL)).match(/\b(\d{6})\b/)?.[1];
			expect(code).toBeDefined();
			await page.locator("form[data-page='verify'] input").first().click();
			await page.keyboard.type(code!);

			// Two first steps: how Yard looks, then where to start, which for someone the desktop app sent is this computer.
			const steps = "form[data-page='onboarding']";
			await page.waitForSelector(`${steps}[data-onboarding-step='1']`, T);
			await keepShot(page, "w14-start-02-appearance");
			await page.getByRole("button", { name: "Continue" }).click();
			await page.waitForSelector(`${steps}[data-onboarding-step='2']`, T);
			expect(await page.locator("[data-onboarding-start] [data-choice]").first().getAttribute("data-choice")).toBe("continue");
			expect(await page.locator("[data-onboarding-start]").innerText()).toContain("Connect this computer");
			await keepShot(page, "w14-start-03-where");
			await page.getByRole("button", { name: "Finish setup" }).click();

			// The connect page: the code the app showed, this computer kept for projects, for this person only.
			await page.waitForURL((url) => url.pathname === "/connect", T);
			await until("the code shows", () => page.locator("[data-connect-code]").first().textContent(), (text) => text?.trim() === connect.code, 20_000);
			expect(await page.locator("[data-connect-runner]").getAttribute("data-connect-runner")).toBe("on");
			await keepShot(page, "w14-start-04-connect");
			await page.getByRole("button", { name: `Connect ${MACHINE.hostname}` }).click();
			const after = page.locator("[data-connect-next]");
			await after.waitFor(T);
			await keepShot(page, "w14-start-05-connected");

			// The machine's side: the poll hands it one registration (a personal one), and its runner comes online.
			const answer = await until("the machine is approved", () => pollConnect(connect.deviceToken), (a) => a.status === "approved", 20_000);
			expect(answer.registrations?.map((r) => r.scope)).toEqual(["personal"]);
			runner = await startRunner(answer.registrations![0]!.token);

			// New organization: only the name and the first project's are typed.
			await after.getByRole("link", { name: "Set up your organization" }).click();
			await page.waitForURL(/\/setup/, T);
			await page.fill("input[name='organization']", "Fern Studio");
			await page.fill("input[name='project']", "Garden");
			await keepShot(page, "w14-start-06-organization");
			await page.getByRole("button", { name: "Continue" }).click();

			// This computer is already connected: the step says so (or moves on by itself as it comes online).
			await page.waitForSelector("[data-setup-step='2'], [data-setup-step='3']", T);
			if (await page.locator("[data-setup-step='2']").count()) {
				await until("this computer shows as online", () => page.locator("[data-setup-runner-status]").first().innerText().catch(() => ""), (text) => text.includes(MACHINE.hostname) || text.includes("online"), 20_000);
				await keepShot(page, "w14-start-07-computer");
				if (await page.locator("[data-setup-step='2']").count()) await page.getByRole("button", { name: "Continue" }).click();
			}

			// The agent step can wait: the project is made on this computer and opens on its Items.
			await page.waitForSelector("[data-setup-step='3']", T);
			await keepShot(page, "w14-start-08-agent");
			await page.getByRole("button", { name: "Create Garden and open it" }).click();
			await page.waitForURL(/\/fern-studio\/[A-Z0-9]+\/items/, T);
			const key = new URL(page.url()).pathname.split("/")[2]!;

			// An item.
			await page.locator("[data-items-new]").first().click();
			const add = page.locator("[data-items-add]").first();
			await add.waitFor(T);
			await add.fill("Plan the first planting");
			await add.press("Enter");
			await page.locator("[data-item-row]", { hasText: "Plan the first planting" }).first().waitFor(T);
			await keepShot(page, "w14-start-09-items");

			// Docs: the app opens and a doc can be made, kept on this computer.
			await page.goto(`${e2e.baseUrl}/fern-studio/${key}/docs`, { waitUntil: "domcontentloaded" });
			await page.locator("[data-docs-app]").waitFor(T);
			await page.locator("[data-docs-app] .p-main").getByRole("button", { name: "New doc" }).first().click();
			await page.waitForURL(new RegExp(`/${key}/docs/[^/?]+$`), T);
			await keepShot(page, "w14-start-10-docs");

			// The organization's home: the computer and the project are done, the agent is what is left.
			await page.goto(`${e2e.baseUrl}/fern-studio/all`, { waitUntil: "domcontentloaded" });
			const step = (id: string) => page.locator(`[data-checklist-step='${id}']`);
			await step("machine").waitFor(T);
			expect(await step("machine").getAttribute("data-done")).toBe("true");
			expect(await step("project").getAttribute("data-done")).toBe("true");
			expect(await step("agent").getAttribute("data-done")).toBe("false");
			await keepShot(page, "w14-start-11-home");
		} catch (err) {
			await snapshotFailure("first-run", [page]);
			throw err;
		}
	}, 180_000);
});
