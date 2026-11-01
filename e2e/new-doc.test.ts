import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot } from "./helpers.ts";

/**
 * New doc on the Docs page makes a doc and opens it: the address names the new doc and its page shows, instead of the
 * workspace's bare address sending the browser on to Home before the doc is made.
 */
let e2e: E2E;
let alex: Page;

const T = { timeout: 20_000 };
const DOC_READY = "[data-doc-page] [data-doc-body] .paper-doc";

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace/docs", { width: 1440, height: 900 }, { docs: true });
}, 180_000);
afterAll(() => e2e?.stop());

describe("new doc", () => {
	test(
		"New doc on the Docs page lands on the new doc, not on Home",
		journey("new-doc", () => [alex], async () => {
			const before = new URL(alex.url()).pathname;
			await alex.getByRole("button", { name: "New doc" }).first().click(T);
			await until("the address names a doc", () => new URL(alex.url()), (url) => (url.searchParams.get("doc") ?? "new") !== "new");
			await alex.locator(DOC_READY).waitFor(T);
			const url = new URL(alex.url());
			expect(url.pathname).toBe(before.replace(/\/docs$/, ""));
			expect(url.pathname.endsWith("/home")).toBe(false);
			await keepShot(alex, "new-doc-opened");
		}),
	);
	test(
		"in a workspace with no docs yet, New doc makes the first one and opens it",
		journey("new-doc-empty", () => [alex], async () => {
			const created = await e2e.api<{ id: string; slug: string; status: string }>("alex", "/v1/orgs/:org/workspaces", { json: { name: "Empty", runnerId: e2e.seeded.runners.online.id } });
			await until("the workspace to be set up", () => e2e.api<{ status: string }>("alex", `/v1/workspaces/${created.id}`), (w) => w.status === "ready", 60_000);
			const base = e2e.path(`/:org/w/${created.slug}`);
			await alex.goto(`${e2e.baseUrl}${base}/docs`);
			await alex.getByText("No docs yet").waitFor(T);
			await alex.getByRole("button", { name: "New doc" }).first().click(T);
			await until("the address names a doc", () => new URL(alex.url()), (url) => (url.searchParams.get("doc") ?? "new") !== "new");
			await alex.locator(DOC_READY).waitFor(T);
			expect(new URL(alex.url()).pathname).toBe(base);
			await keepShot(alex, "new-doc-empty-opened");
		}),
	);
	test(
		"the sidebar's New doc, pressed on Home, lands on the new doc too",
		journey("new-doc-sidebar", () => [alex], async () => {
			await alex.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "open", sidebarOpen: true })));
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace?home")}`);
			await alex.locator("[data-sidebar='left']").getByRole("button", { name: "New doc" }).first().click(T);
			await until("the address names a doc", () => new URL(alex.url()), (url) => (url.searchParams.get("doc") ?? "new") !== "new");
			await alex.locator(DOC_READY).waitFor(T);
			expect(new URL(alex.url()).pathname).toBe(e2e.path("/:org/w/:workspace"));
		}),
	);
});
