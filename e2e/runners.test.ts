import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot } from "./helpers.ts";
import { StandInRunner } from "./stand-in-runner.ts";

/**
 * Runners from a workspace (docs/runner.md → Connect, Remote runs): the Runners pill opens the panel on the home
 * runner; Connect a machine installs without a token and connects with a code; the machine, confirmed in the browser,
 * becomes a runner the workspace allows. A project that needs a Windows machine shows the runners that fit on its
 * Needs card, and Connect there allows one.
 */
let e2e: E2E;
let alex: Page | undefined;
const T = { timeout: 20_000 };
/** The box's `yard`, as the scripted agent runs it from a shell. */
const YARD = `bun ${join(import.meta.dir, "../docker/box/yard.ts")}`;
/** A Windows machine with a screen that takes remote runs, already an organization runner, not allowed in the workspace. */
const windows = new StandInRunner("win-box-01", { os: "win32", driver: "process", display: true, remoteRuns: true });

const ws = () => e2e.seeded.workspace!;
const project = () => e2e.seeded.container!;

beforeAll(async () => {
	e2e = await startE2E();
	const created = await e2e.api<{ runner: { id: string }; token: string }>("alex", "/v1/orgs/:org/runners", { json: { name: "win-box-01" } });
	windows.id = created.runner.id;
	await windows.connect(e2e.apiUrl, created.token);
}, 240_000);
afterAll(() => {
	windows.close();
	return e2e?.stop();
});

describe("runners from a workspace", () => {
	test(
		"the Runners pill opens the panel on the home runner; Connect a machine shows no token, and a machine connected with its code is allowed in the workspace",
		journey("runners-connect", () => [alex], async () => {
			alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 });
			const org = e2e.seeded.org.slug;

			// The pill at the end of the tab strip counts the organization's runners and opens the panel.
			const pill = alex.locator("[data-tabs-runners] [data-runners-pill]");
			await pill.waitFor(T);
			await until("the pill counts the runners", () => pill.getAttribute("aria-label"), (label) => /^Computers: \d+ online/.test(label ?? ""));
			await pill.click();
			await alex.waitForURL((url) => url.searchParams.has("runners"), T);
			const panel = alex.getByRole("dialog", { name: "Computers" });
			const home = panel.locator("[data-runners-workspace] [data-runner='northport-gpu-01']");
			await home.waitFor(T);
			expect(await home.innerText()).toContain("home");
			await panel.locator("[data-runner-list] [data-runner='win-box-01'][data-online='true']").waitFor(T);
			await keepShot(alex, "runners-panel-workspace");

			// Connect a machine: install first, every way without a token.
			await panel.getByRole("link", { name: "Connect a machine" }).click();
			await alex.waitForURL((url) => url.searchParams.get("connect") === ws().id && !url.searchParams.has("runners"), T);
			const dialog = alex.locator("[data-connect-dialog]");
			await dialog.locator("[data-connect-steps='1']").waitFor(T);
			const ways = dialog.locator("[aria-label='How to install']");
			const commands: string[] = [];
			for (const [label, way] of [["macOS, Linux", "unix"], ["Windows", "windows"], ["Docker", "docker"]] as const) {
				await ways.locator("button", { hasText: label }).click();
				const command = dialog.locator(`[data-connect-way='${way}'] [data-connect-command]`);
				await command.waitFor(T);
				commands.push(await command.innerText());
			}
			expect(commands).toHaveLength(3);
			for (const command of commands) expect(command.toLowerCase()).not.toContain("token");
			await ways.locator("button", { hasText: "macOS, Linux" }).click();
			await alex.getByRole("button", { name: "Next: connect it" }).click();
			await dialog.locator("[data-connect-steps='2']").waitFor(T);
			expect(await dialog.locator("[data-connect-command]").first().innerText()).toMatch(/^yard connect\b/);
			expect((await dialog.locator("[data-connect-command]").first().innerText()).toLowerCase()).not.toContain("token");

			// The machine starts connecting (what `yard connect` does) and shows a code; typed here, it opens the confirmation page.
			const machine = { hostname: "studio-mac", os: "darwin", arch: "arm64", mode: "direct", cpus: 10, memBytes: 32 * 1024 ** 3, version: "1.0.0" };
			const res = await fetch(`${e2e.apiUrl}/v1/connect/start`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ machine, purpose: "connect" }) });
			expect(res.status).toBe(200);
			const started = (await res.json()) as { code: string; deviceToken: string };
			await dialog.locator("input[data-connect-code-input]").fill(started.code.toLowerCase().replace("-", ""));
			await dialog.getByRole("button", { name: "Open", exact: true }).click();
			await alex.waitForURL((url) => url.pathname === "/connect" && url.searchParams.get("code") === started.code, T);

			// Use Yard from its terminal (always) and, kept on, run workspaces on it, allowed in this workspace.
			const page = alex.locator("[data-page='connect']");
			await page.waitFor(T);
			await alex.locator("[data-connect-machine]", { hasText: "studio-mac" }).waitFor(T);
			await alex.locator("[data-connect-terminal]").waitFor(T);
			await alex.locator("[data-connect-runner='on']").waitFor(T);
			// Opened from this workspace, it is ticked already; a click would untick it.
			const allow = alex.locator(`[data-connect-workspace='${ws().slug}'] [role='checkbox']`);
			await allow.waitFor(T);
			if ((await allow.getAttribute("aria-checked")) !== "true") await allow.click();
			await until("the workspace is ticked", () => allow.getAttribute("aria-checked"), (v) => v === "true");
			await keepShot(alex, "connect-page-runner");
			await alex.getByRole("button", { name: "Connect studio-mac" }).click();
			await alex.getByText("Connected. Go back to the machine").waitFor(T);

			// The machine picks up its CLI key and its runner's setup token, once.
			const polled = await (await fetch(`${e2e.apiUrl}/v1/connect/poll`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ deviceToken: started.deviceToken }) })).json() as { status: string; key?: string; registrations?: { name: string }[] };
			expect(polled.status).toBe("approved");
			expect(polled.key).toBeTruthy();
			expect(polled.registrations?.map((r) => r.name)).toEqual(["studio-mac"]);

			// The workspace's Runners settings list it as also allowed (offline: nothing runs it here).
			await alex.goto(`${e2e.baseUrl}/${org}/w/${ws().slug}?settings=runner`, { waitUntil: "domcontentloaded" });
			const settings = alex.locator("[data-dialog='workspace-settings']");
			await settings.locator("[data-runner-card]").waitFor(T);
			expect(await settings.locator("[data-runner-card]").innerText()).toContain("northport-gpu-01");
			await settings.locator("[data-allowed-runners] [data-allowed-runner='studio-mac']").waitFor(T);
			await keepShot(alex, "workspace-settings-runners");
		}),
		120_000,
	);

	test(
		"a project that needs a Windows machine lists the runner that fits on its Needs card; Connect allows it in the workspace",
		journey("runners-needs", () => [alex], async () => {
			// The agent says what the project needs (`yard needs set`), from its box.
			const chat = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws().id}/chat?container=${project().id}`);
			await e2e.api("alex", `/v1/chats/${chat.id}/messages`, { json: { text: `@@run ${YARD} needs set machine --os windows --why "The installer is Windows only."`, provider: "fake" } });
			await until("the project needs a Windows machine", () => e2e.api<{ need: { os?: string } | null }>("alex", `/v1/containers/${project().id}/needs`), (n) => n.need?.os === "windows", 60_000);

			alex ??= await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 });
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/c/${project().slug}?tab=overview`, { waitUntil: "domcontentloaded" });
			const card = alex.locator("[data-project-overview] [data-needs-card]");
			await card.waitFor(T);
			expect(await card.innerText()).toContain("Windows machine");
			const fits = card.locator("[data-needs-runner='win-box-01']");
			await card.locator("[data-needs-runner='win-box-01'][data-needs-runner-state='not-allowed']").waitFor(T);
			// The rest do not fit, in one line; a new machine is one click away.
			await card.locator("[data-needs-misfits]").waitFor(T);
			await card.locator("[data-needs-connect-machine]").waitFor(T);
			await keepShot(alex, "needs-card-not-allowed");

			await fits.locator("[data-needs-connect]").click();
			await card.locator("[data-needs-runner='win-box-01'][data-needs-runner-state='reported']").waitFor(T);
			expect(await card.locator("[data-needs-runner='win-box-01'][data-needs-chosen]").count()).toBe(1);
			await fits.locator("[data-needs-probe-button]").waitFor(T);
			expect(await fits.locator("[data-needs-connect]").count()).toBe(0);
			const allowed = await e2e.api<{ allowed?: { runner: { name: string } }[] }>("alex", `/v1/workspaces/${ws().id}/runners`);
			expect(JSON.stringify(allowed)).toContain("win-box-01");
			await keepShot(alex, "needs-card-allowed");
		}),
		120_000,
	);
});

test("none of these pages logged an error", () => {
	expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
