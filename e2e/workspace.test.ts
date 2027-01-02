import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, seededProject, WIDE } from "./helpers.ts";

/**
 * A project in the new shell (`/<org>/<KEY>`, F53): the old workspace addresses redirect into it, who else is here,
 * the top bar's Share, the project's settings (a rename the scope picker and the API follow), the account at the
 * rail's foot, and the status bar when the computer goes away and comes back. One journey; later tests build on
 * earlier ones. The canvas, its history and terminal have their own journeys (canvas, notes, files).
 */
let e2e: E2E;
let alex: Page;
let hannah: Page | undefined;
let org: string;
let project: { id: string; key: string; name: string };

const T = { timeout: 20_000 };
const pages = () => [alex, hannah];

beforeAll(async () => {
	e2e = await startE2E();
	org = e2e.seeded.org.slug;
	project = await seededProject(e2e);
	alex = await e2e.open("alex", `/${org}/${project.key}`, WIDE);
}, 120_000);
afterAll(() => e2e?.stop());

const home = (page: Page) => page.goto(`${e2e.baseUrl}/${org}/${project.key}`, { waitUntil: "domcontentloaded" });
const at = (path: string) => new RegExp(`/${org}/${project.key}${path}(\\?|$)`);

describe("a project in the shell", () => {
	test(
		"the old workspace addresses open the project's new pages",
		journey("workspace-redirects", pages, async () => {
			const old = `/${org}/w/${e2e.seeded.workspace!.slug}`;
			const cases: [string, string][] = [
				["", ""],
				// The canvas was removed: its addresses open the project.
				["/canvases/main", ""],
				["/projects", "/items"],
				["/tickets", "/items"],
				["/docs", "/docs"],
				// The workspace settings dialog's address is the project's settings page.
				["?settings=general", "/settings/general"],
			];
			for (const [rest, to] of cases) {
				await alex.goto(`${e2e.baseUrl}${old}${rest}`, { waitUntil: "domcontentloaded" });
				const want = `/${org}/${project.key}${to}`;
				await until(`${old}${rest} to open ${want}`, () => new URL(alex.url()).pathname, (p) => p === want || p.startsWith(`${want}/`), 20_000);
			}
		}),
		60_000,
	);

	test(
		"the workspace's own chat of before (no project of its own) opens from its old address as an agent DM in Chat",
		journey("workspace-chat", pages, async () => {
			const ws = e2e.seeded.workspace!;
			const made = await e2e.api<{ id: string; containerId: string | null }>("alex", `/v1/projects/${ws.id}/chats`, { method: "POST", json: { title: "Workspace chat of before" } });
			expect(made.containerId).toBeNull();
			await alex.goto(`${e2e.baseUrl}/${org}/w/${ws.slug}/chat?id=${made.id}`, { waitUntil: "domcontentloaded" });
			await until("the old chat address to open the agent DM", () => new URL(alex.url()).pathname, (p) => p === `/${org}/chat/agent/${made.id}`, 20_000);
			await alex.locator(`[data-agent-dm='${made.id}'] [data-composer-field]`).waitFor(T);
		}),
		60_000,
	);

	test(
		"two people on the project's Home see each other; Share says who can open it",
		journey("workspace-presence-share", pages, async () => {
			await home(alex);
			await alex.locator("[data-page='project-home']").waitFor(T);
			hannah = await e2e.open("hannah", `/${org}/${project.key}`, WIDE);
			await hannah.locator("[data-page='project-home']").waitFor(T);
			await until("alex sees hannah here", () => alex.locator("[data-shell='presence']").getAttribute("aria-label", { timeout: 1_000 }).catch(() => ""), (t) => !!t?.includes("Hannah"), 30_000);

			await alex.locator("[data-shell='share']").click();
			const menu = alex.getByRole("menu", { name: "Share" });
			await menu.waitFor(T);
			await menu.getByText(/^Who can open this /).waitFor(T);
			await menu.getByRole("menuitem", { name: "Copy link" }).waitFor(T);
			await alex.keyboard.press("Escape");
			await menu.waitFor({ state: "detached", ...T });
		}),
		60_000,
	);

	test(
		"Settings › General renames the project: the scope picker, the page title and the API follow",
		journey("workspace-rename", pages, async () => {
			await alex.goto(`${e2e.baseUrl}/${org}/${project.key}/settings`, { waitUntil: "domcontentloaded" });
			await alex.waitForURL(at("/settings(/general)?"), T);
			const general = alex.locator("[data-project-section='general']");
			const name = general.getByRole("textbox", { name: "Name" });
			await name.waitFor(T);
			await until("the name to load", () => name.inputValue(), (v) => v === project.name);
			await name.fill("Asset library v2");
			await alex.getByRole("button", { name: "Save changes" }).click();
			await until("the project is renamed", () => e2e.api<{ name: string }>("alex", `/v1/projects/${project.id}`), (p) => p.name === "Asset library v2");
			await alex.getByRole("button", { name: "Scope: Asset library v2" }).waitFor(T);
			await until("the title follows", () => alex.title(), (t) => t.includes("Asset library v2"));
			// It is the same project at the same address after a reload.
			await home(alex);
			await alex.getByRole("button", { name: "Scope: Asset library v2" }).waitFor(T);
		}),
		60_000,
	);

	test(
		"the rail's foot: Account opens your settings, Settings the org's",
		journey("workspace-account", pages, async () => {
			await home(alex);
			const rail = alex.getByRole("navigation", { name: "Apps" });
			await rail.waitFor(T);
			await alex.locator("[data-tip='Account'], a[aria-label='Account']").first().click();
			await alex.waitForURL(new RegExp(`/${org}/settings/account`), T);
			await home(alex);
			await alex.locator("[data-tip='Settings'], a[aria-label='Settings']").first().click();
			await alex.waitForURL(new RegExp(`/${org}/settings(/general)?(\\?|$)`), T);
		}),
		60_000,
	);

	test(
		"when the computer goes offline the status bar counts one fewer; it comes back by itself",
		journey("workspace-offline", pages, async () => {
			await home(alex);
			const status = alex.locator("[data-mount='status']");
			const computers = status.getByText(/\d+\/\d+ computers/);
			await computers.waitFor(T);
			const before = await computers.innerText();
			const [online, total] = before.match(/(\d+)\/(\d+)/)!.slice(1).map(Number) as [number, number];
			await e2e.stack.runner.stop();
			await until("one computer fewer", () => status.innerText(), (t) => t.includes(`${online - 1}/${total} computers`), 30_000);
			await e2e.stack.runner.start();
			await until("the computer is back", () => status.innerText(), (t) => t.includes(`${online}/${total} computers`), 30_000);
		}),
		90_000,
	);
});

test("the project journey logged no errors", () => {
	// The browser prints a failed request itself; the API's answer is what the journeys check.
	expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
