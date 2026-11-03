import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, newDocFromSidebar } from "./helpers.ts";

/**
 * References open in place: a click in a project's work or chat opens the thing over that pane, with back (Esc too),
 * close and Expand. It nests, what is under it stays mounted, Ctrl-click still makes a new tab, and outside a project a
 * link is followed as ever.
 */
let e2e: E2E;
let alex: Page;
let docId: string;
/** A project with a doc and another project linked. */
let host: { id: string; slug: string };
const T = { timeout: 20_000 };
const pages = () => [alex];
const base = () => e2e.path("/:org/w/:workspace");
const workHost = () => alex.locator("[data-pane-host]").filter({ has: alex.locator("[data-project-work]") });
const chatHost = () => alex.locator("[data-chat-side='right'] [data-pane-host]");
const overlay = () => alex.locator("[data-pane-overlay]");
const gotoTab = async (tab: string, slug = host.slug) => {
	await alex.goto(`${e2e.baseUrl}${base()}/c/${slug}?tab=${tab}`, { waitUntil: "domcontentloaded" });
	await alex.locator(`[data-project-panel='${tab}']`).waitFor(T);
};

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
	await newDocFromSidebar(alex);
	await alex.waitForURL(/\/docs\/(?!new)/, T);
	docId = new URL(alex.url()).pathname.split("/").pop()!;
	const made = (title: string, more: object = {}) => e2e.api<{ id: string; slug: string }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/containers`, { json: { title, flow: "direct", blockIds: [], repos: [], instructions: `${title}\n@@say Done.`, ...more } });
	const other = await made("Another project");
	host = await made("Linked things", { linkedItems: [{ kind: "doc", id: docId }, { kind: "project", id: other.id }] });
}, 180_000);
afterAll(() => e2e?.stop());

describe("references open in place", () => {
	test(
		"a file named in the chat opens over the chat; Esc goes back, nothing else moved",
		journey("pane-chat-file", pages, async () => {
			await gotoTab("changes", e2e.seeded.container!.slug);
			const address = alex.url();
			const link = alex.locator("[data-chat-side='right'] a[data-file-link]").first();
			await link.waitFor(T);
			await link.click();
			await chatHost().locator("[data-pane-overlay] [data-pane-file]").waitFor(T);
			expect(alex.url()).toBe(address);
			// The work beside it is untouched, and open.
			expect(await workHost().locator("[data-pane-overlay]").count()).toBe(0);
			await alex.locator("[data-project-panel='changes']").waitFor(T);
			await keepShot(alex, "pane-chat-file");
			await alex.keyboard.press("Escape");
			await overlay().waitFor({ state: "detached", ...T });
		}),
	);

	test(
		"a doc attached to the project opens over the work, its page with no chrome; the view under it stays; Esc works from inside it",
		journey("pane-work-doc", pages, async () => {
			await gotoTab("attached");
			const tabs = await alex.locator("[data-tab-strip] [role='tab']").count();
			const panel = alex.locator("[data-project-panel='attached']");
			await panel.evaluate((el) => (el.scrollTop = 40));
			const scrolled = await panel.evaluate((el) => el.scrollTop);
			await alex.locator(`[data-linked-item='doc:${docId}']`).getByText("Untitled").first().click();
			await workHost().locator("[data-pane-overlay] [data-pane-frame]").waitFor(T);
			const frame = alex.frameLocator("[data-pane-frame]");
			await frame.locator("[data-doc-page]").waitFor(T);
			expect(await frame.locator("[data-tab-strip]").count()).toBe(0);
			expect(await frame.locator("[data-sidebar='left']").count()).toBe(0);
			// No new tab, the chat still there, the view underneath still mounted.
			expect(await alex.locator("[data-tab-strip] [role='tab']").count()).toBe(tabs);
			await alex.locator("[data-chat-side='right']").getByRole("textbox").first().waitFor(T);
			expect(await panel.count()).toBe(1);
			// The doc has the pane to itself: its toolbar clear of its title.
			expect(await frame.getByText("New chat on").count()).toBe(0);
			await keepShot(alex, "pane-work-doc");
			await frame.locator("[data-doc-page]").click({ position: { x: 5, y: 5 } });
			await alex.keyboard.press("Escape");
			await overlay().waitFor({ state: "detached", ...T });
			expect(await panel.evaluate((el) => el.scrollTop)).toBe(scrolled);
		}),
	);

	test(
		"it nests: a project's summary, the file from it, back to the summary, close; Expand goes to a tab",
		journey("pane-nest", pages, async () => {
			await gotoTab("attached");
			await alex.locator("[data-linked-item^='project:']").getByText("Another project").first().click();
			await overlay().locator("[data-pane-project]").waitFor(T);
			await overlay().locator("[data-pane-project-spec]").click();
			await overlay().locator("[data-pane-file='spec.md']").waitFor(T);
			expect(await overlay().getAttribute("data-pane-depth")).toBe("2");
			await keepShot(alex, "pane-nest");
			await overlay().locator("[data-pane-back] button").click();
			await until("back to the summary", () => overlay().getAttribute("data-pane-depth"), (depth) => depth === "1");
			await overlay().locator("[data-pane-project]").waitFor(T);
			await overlay().locator("[data-pane-close] button").click();
			await overlay().waitFor({ state: "detached", ...T });
			// Expand: its own page, in a tab of the strip.
			await alex.locator(`[data-linked-item='doc:${docId}']`).getByText("Untitled").first().click();
			await overlay().locator("[data-pane-expand] button").waitFor(T);
			await overlay().locator("[data-pane-expand] button").click();
			await alex.waitForURL(new RegExp(`/docs/${docId}`), T);
			await overlay().waitFor({ state: "detached", ...T });
			await alex.locator("[data-doc-page]").waitFor(T);
			await alex.locator("[data-tab-strip]").getByText("Untitled").first().waitFor(T);
		}),
	);

	test(
		"Ctrl-click still opens a new tab of the browser; on Home a link is followed as ever",
		journey("pane-ctrl", pages, async () => {
			// Linked docs are a Docs group on Attached; an old ?tab=docs address lands there.
			await alex.goto(`${e2e.baseUrl}${base()}/c/${host.slug}?tab=docs`, { waitUntil: "domcontentloaded" });
			await alex.locator("[data-project-panel='attached'] [data-attachment-group='Docs']").waitFor(T);
			await keepShot(alex, "attached-docs");
			const row = alex.locator("[data-attached-doc] [data-attachment-open]").first();
			await row.waitFor(T);
			const [opened] = await Promise.all([alex.context().waitForEvent("page"), row.click({ modifiers: ["Control"] })]);
			await opened.close();
			expect(await overlay().count()).toBe(0);
			await row.click();
			await overlay().locator("[data-pane-frame]").waitFor(T);
			await alex.keyboard.press("Escape");
			await overlay().waitFor({ state: "detached", ...T });

			await alex.goto(`${e2e.baseUrl}${base()}`, { waitUntil: "domcontentloaded" });
			await alex.locator("[data-sidebar='left']").waitFor(T);
			expect(await alex.locator("[data-pane-host]").count()).toBe(0);
		}),
	);

	test(
		"two panes open at once: Esc goes back in the one last opened in; a commit opens over the work",
		journey("pane-two", pages, async () => {
			await gotoTab("changes", e2e.seeded.container!.slug);
			await alex.locator("[data-chat-side='right'] a[data-file-link]").first().click();
			await chatHost().locator("[data-pane-overlay]").waitFor(T);
			// No page lists a commit as a link yet: one in the work, as a reply or a report would write it.
			await alex.locator("[data-project-panel='changes']").evaluate((el, href) => {
				const link = document.createElement("a");
				link.href = href;
				link.textContent = "abc1234";
				link.dataset.testCommit = "";
				el.prepend(link);
			}, `${base()}/c/${e2e.seeded.container!.slug}?tab=changes&commit=abc1234`);
			await alex.locator("[data-test-commit]").click();
			await workHost().locator("[data-pane-overlay] [data-pane-commit='abc1234']").waitFor(T);
			await alex.keyboard.press("Escape");
			await workHost().locator("[data-pane-overlay]").waitFor({ state: "detached", ...T });
			await chatHost().locator("[data-pane-overlay]").waitFor(T);
			await alex.keyboard.press("Escape");
			await overlay().waitFor({ state: "detached", ...T });
		}),
	);

	test(
		"going to another project leaves what was open behind",
		journey("pane-switch", pages, async () => {
			await gotoTab("attached");
			await alex.locator(`[data-linked-item='doc:${docId}']`).getByText("Untitled").first().click();
			await overlay().waitFor(T);
			const slug = e2e.seeded.container!.slug;
			await alex.locator("[data-tab-strip] [role='tab']").filter({ hasText: "Bulk select" }).first().click();
			await alex.locator(`[data-view='container'][data-container='${slug}']`).waitFor(T);
			await overlay().waitFor({ state: "detached", ...T });
		}),
	);

	test(
		"on a phone it fills the pane, its bar within the screen",
		journey("pane-phone", pages, async () => {
			await alex.setViewportSize({ width: 390, height: 844 });
			try {
				await gotoTab("attached");
				await alex.locator("[data-attached-doc] [data-attachment-open]").first().click();
				await overlay().locator("[data-pane-frame]").waitFor(T);
				await alex.frameLocator("[data-pane-frame]").locator("[data-doc-page]").waitFor(T);
				const box = (await overlay().boundingBox())!;
				expect(box.x).toBeGreaterThanOrEqual(0);
				expect(box.x + box.width).toBeLessThanOrEqual(390);
				const close = (await overlay().locator("[data-pane-close] button").boundingBox())!;
				expect(close.x + close.width).toBeLessThanOrEqual(390);
				expect(await alex.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
				await keepShot(alex, "pane-phone");
				await overlay().locator("[data-pane-back] button").click();
				await overlay().waitFor({ state: "detached", ...T });
			} finally {
				await alex.setViewportSize({ width: 1440, height: 900 });
			}
		}),
	);
});
