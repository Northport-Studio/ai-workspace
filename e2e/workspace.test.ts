import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until, addOnCanvas } from "./harness.ts";
import { blockWith, boxOf, byId, CANVAS_READY, drag, idOf, journey, openCanvas, posOf, selectionOf, setRole, toast, topCount } from "./helpers.ts";

/**
 * The frame around the canvas: the workspace list, sidebars, history,
 * terminal, sharing, settings, presence and what happens when the runner
 * goes away. One journey; later tests build on earlier ones.
 */
let e2e: E2E;
let alex: Page;
let hannah: Page;
let org: string;
/** The seeded workspace's address; a rename changes it. */
let slug: string;
let workspaceId: string;
let thread: string;

beforeAll(async () => {
	e2e = await startE2E();
	org = e2e.seeded.org.slug;
	slug = e2e.seeded.workspace!.slug;
	workspaceId = e2e.seeded.workspace!.id;
}, 120_000);
afterAll(() => e2e?.stop());

const T = { timeout: 15_000 };
const pages = () => [alex, hannah];
const tools = (page: Page) => page.getByRole("toolbar", { name: "Canvas tools" });
const canvasStatus = (page: Page) => page.locator("[data-canvas-status]").innerText().catch(() => "");
const sidebarWidth = (page: Page, side: "left" | "right") => page.locator(`[data-sidebar='${side}']`).evaluate((el) => el.getBoundingClientRect().width);
const footer = (page: Page, label: string | RegExp) => page.locator("footer").getByRole("button", { name: label });
const unsaved = (page: Page) => page.locator("[data-footer-unsaved]");
/** Controls of the view that a "show sidebar" button lies over (there should be none). */
const covered = (page: Page) =>
	page.locator("[data-content]").evaluate((content) => {
		const hit: string[] = [];
		const toggles = [...content.querySelectorAll("[data-sidebar-toggle]")];
		for (const toggle of toggles) {
			const a = toggle.getBoundingClientRect();
			for (const el of content.querySelectorAll("button, a, input, select, textarea, [role='tab'], [role='combobox'], [role='group'], [role='toolbar'], [role='status']")) {
				// Blocks move under everything that floats on the canvas; the canvas's own controls are what counts.
				if (toggles.some((other) => other.contains(el)) || el.closest("[data-canvas-layer]")) continue;
				const b = el.getBoundingClientRect();
				if (b.width === 0 || b.height === 0) continue;
				if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) hit.push(`${toggle.getAttribute("aria-label")} over ${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40)}"`);
			}
		}
		return hit;
	});
const terminalText = (page: Page) => page.locator("[data-terminal='workspace'] .xterm-rows").innerText().catch(() => "");
const reload = async (page: Page) => {
	await page.reload({ waitUntil: "domcontentloaded" });
	await page.waitForSelector(CANVAS_READY, { timeout: 20_000 });
};
/** Picks an option of one of the dialog's selects. */
async function choose(page: Page, group: string, option: string) {
	await page.locator(group).getByRole("combobox").click();
	await page.getByRole("option", { name: option, exact: true }).click();
}

interface History {
	head: string | null;
	dirty: string[];
	commits: { sha: string; short: string; message: string; isHead: boolean }[];
}
const history = () => e2e.api<History>("alex", `/v1/workspaces/${workspaceId}/history`);

describe("the workspace frame", () => {
	test(
		"the list shows the seeded workspace online; a workspace made from the dialog is set up and opens",
		journey("workspace-create", pages, async () => {
			alex = await e2e.open("alex", "/:org");
			const card = alex.locator(`[data-workspace='${slug}']`);
			await card.waitFor(T);
			expect(await card.getAttribute("data-status")).toBe("ready");
			const text = await card.innerText();
			for (const part of ["Asset library", "online", "runner · northport-gpu-01", "1 repo", "1 project"]) expect(text).toContain(part);

			await alex.getByRole("button", { name: "+ New workspace" }).click();
			const dialog = alex.locator("[data-dialog='new-workspace']");
			await dialog.waitFor(T);
			// The online runner is the choice; the offline one cannot be picked.
			const runners = dialog.getByRole("radiogroup", { name: "Runner" });
			await runners.getByText("northport-gpu-01").waitFor(T);
			expect(await runners.innerText()).toContain("yard-server-01");
			expect(await runners.innerText()).toContain("offline");
			await dialog.locator("input[name='workspace-name']").fill("Billing portal");
			await dialog.getByRole("button", { name: "Create workspace" }).click();
			await alex.waitForURL(new RegExp(`/${org}/w/billing-portal$`), T);
			// Set up on the runner, then the (empty) canvas opens by itself.
			await alex.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced']", { timeout: 30_000 });
			expect(await alex.locator("header").innerText()).toContain("Billing portal");
			expect(await alex.locator("header").innerText()).toContain("runner · northport-gpu-01");
			expect(await topCount(alex)).toBe(0);
			expect(await tools(alex).getByRole("button", { name: "Add", exact: true }).isEnabled()).toBe(true);

			// Back on the list it is there, next to the seeded one.
			await alex.locator("header").getByRole("link", { name: "Yard home" }).click();
			await alex.waitForURL(new RegExp(`/${org}$`), T);
			const created = alex.locator("[data-workspace='billing-portal'][data-status='ready']");
			await created.waitFor(T);
			expect(await created.innerText()).toContain("online");
			expect(await alex.locator("[data-workspace]").count()).toBe(2);

			await card.getByRole("link").click();
			await alex.waitForURL(new RegExp(`/${org}/w/${slug}$`), T);
			await alex.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			thread = await idOf(alex, "support.northport.dev");
		}),
		90_000,
	);

	test(
		"both sidebars resize and close, and stay that way across a reload",
		journey("workspace-sidebars", pages, async () => {
			const left = await sidebarWidth(alex, "left");
			const right = await sidebarWidth(alex, "right");
			const dragHandle = async (name: string, by: number) => {
				const box = await boxOf(alex.getByRole("separator", { name }));
				const from = { x: box.x + box.width / 2, y: box.y + 300 };
				await alex.mouse.move(from.x, from.y);
				await alex.mouse.down();
				await alex.mouse.move(from.x + by, from.y, { steps: 6 });
				await alex.mouse.up();
			};
			await dragHandle("Resize sidebar", 64);
			await dragHandle("Resize chat", -48);
			expect(await sidebarWidth(alex, "left")).toBe(left + 64);
			expect(await sidebarWidth(alex, "right")).toBe(right + 48);
			await reload(alex);
			expect(await sidebarWidth(alex, "left")).toBe(left + 64);
			expect(await sidebarWidth(alex, "right")).toBe(right + 48);

			// Each sidebar is closed from its own top row (the header has no button for it). That gives the canvas the room, and is remembered too.
			const canvasBefore = (await boxOf(alex.locator("[data-canvas]"))).width;
			expect(await alex.locator("header").getByRole("button", { name: /sidebar|chat/i }).count()).toBe(0);
			expect(await alex.locator("[data-content] [data-sidebar-toggle]").count()).toBe(0);
			const hideLeft = alex.locator("[data-sidebar='left']").getByRole("button", { name: "Hide sidebar" });
			const hideRight = alex.locator("[data-sidebar='right'] [data-chat-header]").getByRole("button", { name: "Hide chat" });
			expect(await hideLeft.locator("svg").count()).toBe(1);
			// At the top of each: above the workspace row, and in the chat's header row.
			expect((await boxOf(hideLeft)).y).toBeLessThan((await boxOf(alex.locator("[data-sidebar='left'] [aria-current='page']"))).y);
			await hideLeft.click();
			await hideRight.click();
			expect(await alex.locator("[data-sidebar]").count()).toBe(0);
			await until("the canvas takes the room", async () => (await boxOf(alex.locator("[data-canvas]"))).width, (w) => w > canvasBefore + left + right);
			await reload(alex);
			expect(await alex.locator("[data-sidebar]").count()).toBe(0);
			// What brings them back sits in the top corners of the view, on the side of the sidebar, clear of the canvas controls.
			const showLeft = alex.locator("[data-content]").getByRole("button", { name: "Show sidebar" });
			const showRight = alex.locator("[data-content]").getByRole("button", { name: "Show chat" });
			const content = await boxOf(alex.locator("[data-content]"));
			const [atLeft, atRight] = [await boxOf(showLeft), await boxOf(showRight)];
			expect(atLeft.x - content.x).toBeLessThan(20);
			expect(content.x + content.width - (atRight.x + atRight.width)).toBeLessThan(20);
			expect(Math.max(atLeft.y, atRight.y) - content.y).toBeLessThan(30);
			expect(await covered(alex)).toEqual([]);
			// The keyboard works them too.
			await showLeft.focus();
			await alex.keyboard.press("Enter");
			await alex.locator("[data-sidebar='left']").waitFor(T);
			await showRight.click();
			expect(await sidebarWidth(alex, "left")).toBe(left + 64);
			expect(await sidebarWidth(alex, "right")).toBe(right + 48);
			expect(await alex.locator("[data-content] [data-sidebar-toggle]").count()).toBe(0);

			// Back to how a new browser has them, for the tests that follow.
			await dragHandle("Resize sidebar", -64);
			await dragHandle("Resize chat", 48);
			expect(await sidebarWidth(alex, "left")).toBe(left);
			expect(await sidebarWidth(alex, "right")).toBe(right);
		}),
		60_000,
	);

	test(
		"one tab bar beside the cursor picker, on the workspace and in a project, with no project bar above the canvas; spec.md lies over the canvas or is a tab, and the canvas keeps its size",
		journey("workspace-view-tabs", pages, async () => {
			const page = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 });
			try {
				await page.waitForSelector(CANVAS_READY, T);
				const names = (label: string) => page.getByRole("navigation", { name: label }).locator("[data-view-tab]").allInnerTexts();
				/** The tab bar and the cursor picker: side by side in one row at the top left of the canvas. */
				const besidePicker = async (label: string) => {
					const [tabs, picker, area] = [await boxOf(page.getByRole("navigation", { name: label })), await boxOf(page.locator("[aria-label='Cursor mode']")), await boxOf(page.locator("[data-canvas]").first())];
					expect(Math.abs(tabs.y + tabs.height / 2 - (picker.y + picker.height / 2))).toBeLessThan(3);
					expect(picker.x - (tabs.x + tabs.width)).toBeGreaterThanOrEqual(0);
					expect(picker.x - (tabs.x + tabs.width)).toBeLessThan(20);
					expect(tabs.y - area.y).toBeLessThan(24);
				};
				expect(await names("Workspace views")).toEqual(["Canvas", "Files", "Git"]);
				await besidePicker("Workspace views");

				// A project: the same bar with Spec, its title in the same row, and the canvas right under the header.
				const project = e2e.seeded.container!;
				await page.goto(`${e2e.baseUrl}/${org}/w/${slug}/c/${project.slug}`, { waitUntil: "domcontentloaded" });
				await page.locator("[data-view-tab='canvas']").click();
				await page.waitForSelector("[data-container-canvas] [data-canvas][data-sync='synced']", T);
				expect(await names("Project views")).toEqual(["Canvas", "Spec", "Files", "Git", "Apps"]);
				await besidePicker("Project views");
				expect(await page.locator("[data-view-bar]").count()).toBe(0);
				const [canvasArea, content] = [await boxOf(page.locator("[data-container-canvas]")), await boxOf(page.locator("[data-content]"))];
				expect(Math.abs(canvasArea.y - content.y)).toBeLessThan(1);
				const title = await boxOf(page.locator("[data-container-canvas]").getByText("Bulk select for assets", { exact: true }).first());
				const tabs = await boxOf(page.getByRole("navigation", { name: "Project views" }));
				expect(title.y).toBeLessThan(tabs.y + tabs.height);
				expect(title.y + title.height).toBeGreaterThan(tabs.y);

				// spec.md over the canvas: the canvas does not move or resize, and the spec lies inside it, on the right.
				const canvasBox = () => boxOf(page.locator("[data-container-canvas] [data-canvas]"));
				const toggle = page.locator("[data-spec-overlay-toggle] button");
				if (await page.locator("[data-spec-overlay]").count()) await toggle.click();
				await until("no spec over the canvas", () => page.locator("[data-spec-overlay]").count(), (n) => n === 0);
				const before = await canvasBox();
				await toggle.click();
				const overlay = await boxOf(page.locator("[data-spec-overlay]"));
				expect(await canvasBox()).toEqual(before);
				// Against the canvas's right edge (inside its 14px margin and the chat button's room), never past it.
				expect(overlay.x).toBeGreaterThan(before.x);
				expect(overlay.x + overlay.width).toBeLessThanOrEqual(before.x + before.width);
				expect(before.x + before.width - (overlay.x + overlay.width)).toBeLessThan(80);
				await toggle.click();
				await until("the spec is put away", () => page.locator("[data-spec-overlay]").count(), (n) => n === 0);
				expect(await canvasBox()).toEqual(before);

				// The Spec tab shows it on its own, under the same bar; Files and Git too.
				for (const tab of ["spec", "files", "git"]) {
					await page.locator(`[data-view-tab='${tab}']`).click();
					await until(`the ${tab} tab is on`, () => page.locator(`[data-view-tab='${tab}']`).getAttribute("aria-current"), (v) => v === "page");
					expect(await page.locator("[data-view-bar] [data-view-tabs]").count()).toBe(1);
					expect(await page.locator("[data-container-canvas]").count()).toBe(0);
				}
			} finally {
				await page.context().close();
			}
		}),
		90_000,
	);

	test(
		"each sidebar has a pin: unpinned it floats over the canvas, comes up from its edge and hides again; pins and widths follow the account to another browser",
		journey("workspace-sidebar-pins", pages, async () => {
			const wide = { width: 1440, height: 900 };
			const page = await e2e.open("alex", "/:org/w/:workspace", wide);
			let other: Page | null = null;
			try {
				await page.waitForSelector(CANVAS_READY, T);
				const pin = (p: Page, side: "left" | "right") => p.locator(`[data-sidebar-pin='${side}']`);
				const canvasWidth = (p: Page) => boxOf(p.locator("[data-canvas]").first()).then((b) => b.width);
				for (const side of ["left", "right"] as const) expect(await pin(page, side).getAttribute("data-pinned")).toBe("true");
				const docked = await canvasWidth(page);

				// Unpinned, the sidebar leaves the canvas its room; resting on the edge brings it up over the canvas, which keeps its size.
				await pin(page, "left").click();
				await until("the left sidebar went", () => page.locator("[data-sidebar='left']").count(), (n) => n === 0);
				const full = await until("the canvas takes the room", () => canvasWidth(page), (w) => w > docked + 150);
				const edge = await boxOf(page.locator("[data-sidebar-edge='left']"));
				await page.mouse.move(edge.x + 2, edge.y + edge.height / 2);
				await page.locator("[data-sidebar-frame='left'][data-floating='true']").waitFor(T);
				expect(await canvasWidth(page)).toBe(full);
				const floating = await boxOf(page.locator("[data-sidebar-frame='left']"));
				const canvas = await boxOf(page.locator("[data-canvas]").first());
				expect(floating.x).toBeLessThanOrEqual(canvas.x + 1);
				expect(floating.x + floating.width).toBeGreaterThan(canvas.x + 100);
				expect(await pin(page, "left").getAttribute("data-pinned")).toBe("false");
				// The pointer moves away over the canvas: it hides again.
				await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2, { steps: 4 });
				await until("it hides again", () => page.locator("[data-sidebar='left']").count(), (n) => n === 0, 5000);

				// The chat too, and its width changes.
				const resize = async (by: number) => {
					const box = await boxOf(page.getByRole("separator", { name: "Resize chat" }));
					await page.mouse.move(box.x + box.width / 2, box.y + 300);
					await page.mouse.down();
					await page.mouse.move(box.x + box.width / 2 + by, box.y + 300, { steps: 6 });
					await page.mouse.up();
				};
				const chatWidth = await sidebarWidth(page, "right");
				await resize(-40);
				expect(await sidebarWidth(page, "right")).toBe(chatWidth + 40);
				await pin(page, "right").click();
				await until("the chat went", () => page.locator("[data-sidebar='right']").count(), (n) => n === 0);

				// Another browser (no storage of its own): the same pins and width, from the account.
				await until("saved with the account", () => e2e.api<{ preferences: { layout?: { leftPinned?: boolean; rightPinned?: boolean; rightWidth?: number } } }>("alex", "/v1/auth/me/preferences"), ({ preferences: { layout } }) => layout?.leftPinned === false && layout?.rightPinned === false && layout?.rightWidth === chatWidth + 40);
				other = await e2e.open("alex", "/:org/w/:workspace", wide);
				await other.waitForSelector(CANVAS_READY, T);
				await until("both sidebars float", () => other!.locator("[data-sidebar]").count(), (n) => n === 0);
				expect(await other.locator("[data-sidebar-edge]").count()).toBe(2);
				await other.locator("[data-content]").getByRole("button", { name: "Show chat" }).click();
				await other.locator("[data-sidebar-frame='right'][data-floating='true']").waitFor(T);
				expect(await sidebarWidth(other, "right")).toBe(chatWidth + 40);
				// Pinned again there, the first browser follows on its next load.
				await pin(other, "right").click();
				await until("docked", () => other!.locator("[data-sidebar-frame='right']").getAttribute("data-floating"), (v) => v === null);
				await other.locator("[data-content]").getByRole("button", { name: "Show sidebar" }).click();
				await pin(other, "left").click();
				await until("docked", () => other!.locator("[data-sidebar-frame='left']").getAttribute("data-floating"), (v) => v === null);
				await until("saved with the account", () => e2e.api<{ preferences: { layout?: { leftPinned?: boolean; rightPinned?: boolean } } }>("alex", "/v1/auth/me/preferences"), ({ preferences: { layout } }) => layout?.leftPinned === true && layout?.rightPinned === true);
				await reload(page);
				for (const side of ["left", "right"] as const) await until(`${side} pinned again`, () => pin(page, side).getAttribute("data-pinned"), (v) => v === "true");
				// Back to how a new browser has them, for the tests that follow.
				await resize(40);
				expect(await sidebarWidth(page, "right")).toBe(chatWidth);
			} finally {
				await other?.context().close();
				await page.context().close();
			}
		}),
		90_000,
	);

	test(
		"with the sidebars hidden, Show sidebar and Show chat lie over no control of any view, on a wide window and on a phone",
		journey("workspace-sidebar-buttons", pages, async () => {
			const views: [path: string, ready: string][] = [
				["", CANVAS_READY],
				["/files", "[data-file-workbench] [data-code-editor][data-ready='true'] .view-line"],
				["/git", "[data-view='git'] h2, [data-view='git'] [data-git-view]"],
				[`/c/${e2e.seeded.container!.slug}?tab=spec`, "[data-spec-pane] [data-spec-editor] .paper-doc h1"],
				[`/c/${e2e.seeded.container!.slug}?tab=files`, "[data-file-workbench] [data-code-editor][data-ready='true'] .view-line"],
				[`/c/${e2e.seeded.container!.slug}?tab=git`, "[data-git-view]"],
			];
			for (const viewport of [
				{ width: 1440, height: 900 },
				{ width: 390, height: 844 },
			]) {
				const page = await e2e.open("alex", "/:org/w/:workspace", viewport);
				try {
					await page.waitForSelector(CANVAS_READY, { timeout: 20_000 });
					// A wide window starts with both open; a phone with both hidden.
					if (viewport.width > 900) {
						await page.locator("[data-sidebar='left']").getByRole("button", { name: "Hide sidebar" }).click();
						await page.locator("[data-sidebar='right']").getByRole("button", { name: "Hide chat" }).click();
					}
					for (const [path, ready] of views) {
						if (path) await page.goto(`${e2e.baseUrl}/${org}/w/${slug}${path}`, { waitUntil: "domcontentloaded" });
						await page.waitForSelector(ready, { timeout: 20_000 });
						expect(await page.locator("[data-sidebar]").count()).toBe(0);
						expect(await page.locator("[data-content] [data-sidebar-toggle]").count()).toBe(2);
						expect({ view: path || "/", width: viewport.width, covered: await covered(page) }).toEqual({ view: path || "/", width: viewport.width, covered: [] });
					}
					// On a phone a sidebar opens over the view; its own button closes it again.
					if (viewport.width < 900) {
						await page.getByRole("button", { name: "Show sidebar" }).click();
						await page.locator("[data-sidebar='left']").getByRole("button", { name: "Hide sidebar" }).click();
						await page.getByRole("button", { name: "Show chat" }).click();
						await page.locator("[data-sidebar='right']").getByRole("button", { name: "Hide chat" }).click();
						expect(await page.locator("[data-sidebar]").count()).toBe(0);
					}
				} finally {
					await page.context().close();
				}
			}
		}),
		120_000,
	);

	test(
		"moving a block shows 1 unsaved; Save with a message puts it on top of the history; Revert moves the block back",
		journey("workspace-history", pages, async () => {
			// A clean start: everything the seed left unsaved is committed, so the next change is the only one.
			await e2e.api("alex", `/v1/workspaces/${workspaceId}/history/save`, { json: { message: "Baseline" } });
			const base = await until("a clean history", history, (h) => h.dirty.length === 0 && !!h.head);
			const baseline = base.commits.find((commit) => commit.sha === base.head)!;
			await unsaved(alex).waitFor({ state: "detached", ...T });
			await footer(alex, new RegExp(`^${baseline.short} on main`)).waitFor(T);

			const start = await posOf(alex, thread);
			const box = await boxOf(byId(alex, thread));
			// Alt: exactly where the pointer puts it, not snapped to a neighbour.
			await alex.keyboard.down("Alt");
			await drag(alex, { x: box.x + 100, y: box.y + 12 }, { x: box.x + 140, y: box.y + 72 });
			await alex.keyboard.up("Alt");
			const moved = { x: start.x + 40, y: start.y + 60 };
			expect(await posOf(alex, thread)).toEqual(moved);
			await until("the unsaved chip", () => unsaved(alex).innerText().catch(() => ""), (t) => t.includes("1 unsaved"));

			await unsaved(alex).getByRole("button").click();
			const panel = alex.getByRole("dialog", { name: "Save to history" });
			await panel.waitFor(T);
			expect(await panel.innerText()).toContain("Save to history, 1 change");
			await panel.getByLabel("Change description").fill("Moved the support thread");
			await panel.getByRole("button", { name: "Save" }).click();
			await toast(alex, "Saved to history").waitFor(T);
			await unsaved(alex).waitFor({ state: "detached", ...T });
			await panel.waitFor({ state: "detached", ...T });

			const after = await until("the new head", history, (h) => h.head !== base.head && h.dirty.length === 0);
			expect(after.commits[0]!.message).toBe("Moved the support thread");
			await footer(alex, new RegExp(`^${after.commits[0]!.short} on main`)).click();
			const list = alex.getByRole("dialog", { name: "Workspace history" });
			await list.locator("li").first().waitFor(T);
			const top = list.locator("li").first();
			expect(await top.innerText()).toContain("Moved the support thread");
			expect(await top.getAttribute("aria-current")).toBe("true");
			expect(await list.locator("li").nth(1).innerText()).toContain("Baseline");

			await list.getByRole("button", { name: `Revert to ${baseline.short}` }).click();
			const confirm = alex.getByRole("dialog", { name: `Revert to ${baseline.short}?` });
			await confirm.getByRole("button", { name: "Revert canvas" }).click();
			await toast(alex, `Reverted to ${baseline.short}`).waitFor(T);
			await until("the block is back where it was", () => posOf(alex, thread), (p) => p.x === start.x && p.y === start.y);
			// Reverting is a new entry: nothing in the history is lost.
			const reverted = await until("the revert in the history", history, (h) => h.head !== after.head);
			expect(reverted.commits.some((commit) => commit.message === "Moved the support thread")).toBe(true);
			expect(reverted.commits.length).toBe(after.commits.length + 1);
		}),
		60_000,
	);

	test(
		"the terminal runs pwd in the workspace home and still shows it after a reload",
		journey("workspace-terminal", pages, async () => {
			await footer(alex, "Terminal").click();
			await alex.waitForSelector("[data-panel='terminal'] [data-terminal='workspace'] .xterm-rows", T);
			expect(await alex.locator("[data-panel='terminal'] [role='tab'][aria-selected='true']").innerText()).toBe("workspace");
			await alex.locator("[data-terminal='workspace']").click();
			await until("the shell is listening", () => alex.evaluate(() => document.activeElement?.classList.contains("xterm-helper-textarea") ?? false), Boolean);
			// The arithmetic proves the line ran: the answer is not in what was typed.
			await alex.keyboard.type("pwd && echo ran-$((6*7))\n");
			const output = await until("the command's output", () => terminalText(alex), (t) => t.includes("ran-42"));
			// pwd printed a directory under the runner's homes, and it is this workspace's: the canvas files are in it.
			const home = output.split("\n").find((line) => line.trim().startsWith(join(e2e.stack.dataDir, "home") + "/"));
			expect(home).toBeDefined();
			expect(existsSync(join(home!.trim(), "canvas"))).toBe(true);
			expect(existsSync(join(home!.trim(), ".yard"))).toBe(true);

			// The shell lives on the runner: a reload attaches to it again and its screen comes back.
			await reload(alex);
			await alex.waitForSelector("[data-panel='terminal'] [data-terminal='workspace'] .xterm-rows", T);
			await until("the earlier output after a reload", () => terminalText(alex), (t) => t.includes("ran-42") && t.includes(home!.trim()));
			await alex.locator("[data-panel='terminal']").getByRole("button", { name: "Close panel" }).click();
			await alex.waitForSelector("[data-panel]", { state: "detached", ...T });
		}),
		60_000,
	);

	test(
		"each header shows both people",
		journey("workspace-presence", pages, async () => {
			hannah = await openCanvas(e2e, "hannah");
			for (const page of pages()) {
				await until("both avatars", () => page.locator("[data-presence] [title]").evaluateAll((els) => els.map((el) => el.getAttribute("title")).sort()), (names) => JSON.stringify(names) === JSON.stringify(["Alex Kim", "Hannah Lee"]));
			}
			// When one leaves, the other's header says so.
			await hannah.goto("about:blank");
			await until("alex alone", () => alex.locator("[data-presence] [title]").evaluateAll((els) => els.map((el) => el.getAttribute("title"))), (names) => JSON.stringify(names) === JSON.stringify(["Alex Kim"]));
			await hannah.goto(`${e2e.baseUrl}/${org}/w/${slug}`, { waitUntil: "domcontentloaded" });
			await hannah.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			await until("hannah is back", () => alex.locator("[data-presence] [title]").count(), (n) => n === 2);
		}),
		60_000,
	);

	test(
		"Share: 'Can view' for the organization makes a member read-only; Editor for her gives it back",
		journey("workspace-share", pages, async () => {
			const move = async (page: Page) => {
				const box = await boxOf(byId(page, thread));
				// Alt: exactly where the pointer puts it, not snapped to a neighbour.
				await page.keyboard.down("Alt");
				await drag(page, { x: box.x + 100, y: box.y + 12 }, { x: box.x + 130, y: box.y + 42 });
				await page.keyboard.up("Alt");
			};
			// To begin with Hannah edits like anyone in the organization.
			const start = await posOf(hannah, thread);
			await move(hannah);
			await until("alex sees hannah's move", () => posOf(alex, thread), (p) => p.x === start.x + 30 && p.y === start.y + 30);
			await footer(hannah, "Terminal").waitFor(T);

			await alex.locator("header").getByRole("button", { name: "Share" }).click();
			const dialog = alex.locator("[data-dialog='share']");
			await dialog.locator("[data-member='hannah@northport.dev']").waitFor(T);
			expect(await dialog.locator("[data-share-org-access]").getByRole("combobox").innerText()).toContain("Can edit");
			await choose(alex, "[data-share-org-access]", "Can view");
			await until("the organization's access", () => dialog.locator("[data-share-org-access]").getByRole("combobox").innerText(), (t) => t.includes("Can view"));

			await until("hannah's canvas is read-only", () => canvasStatus(hannah), (t) => t.includes("Read-only"));
			for (const name of ["Add", "Upload"]) expect(await tools(hannah).getByRole("button", { name, exact: true }).isDisabled()).toBe(true);
			await until("hannah has no Terminal", () => footer(hannah, "Terminal").count(), (n) => n === 0);
			const fixed = await posOf(hannah, thread);
			await move(hannah);
			expect(await posOf(hannah, thread)).toEqual(fixed);

			// Her own grant counts for more than the organization's.
			await choose(alex, "[data-member='hannah@northport.dev']", "Editor");
			await until("hannah can edit again", () => tools(hannah).getByRole("button", { name: "Add", exact: true }).isDisabled(), (disabled) => !disabled);
			expect(await hannah.locator("[data-canvas-status]").count()).toBe(0);
			await footer(hannah, "Terminal").waitFor(T);
			await move(hannah);
			await until("alex sees hannah's move again", () => posOf(alex, thread), (p) => p.x === fixed.x + 30 && p.y === fixed.y + 30);
			// Alex never saw the move she could not make.
			expect(await posOf(hannah, thread)).toEqual({ x: fixed.x + 30, y: fixed.y + 30 });

			await choose(alex, "[data-share-org-access]", "Can edit");
			await until("the organization can edit again", () => dialog.locator("[data-share-org-access]").getByRole("combobox").innerText(), (t) => t.includes("Can edit"));
			await dialog.getByRole("button", { name: "Done" }).click();
			await dialog.waitFor({ state: "detached", ...T });
		}),
		90_000,
	);

	test(
		"the header has no settings button: the Settings row at the foot of the left sidebar opens the workspace settings on General",
		journey("workspace-settings-row", pages, async () => {
			expect(await alex.locator("header").getByRole("button", { name: "Workspace settings" }).count()).toBe(0);
			const row = alex.locator("[data-sidebar='left'] [data-sidebar-footer]").getByRole("button", { name: "Workspace settings" });
			expect(await row.innerText()).toBe("Settings");
			// At the bottom of the sidebar, under its sections.
			const sidebar = await boxOf(alex.locator("[data-sidebar='left']"));
			const box = await boxOf(row);
			expect(sidebar.y + sidebar.height - (box.y + box.height)).toBeLessThan(16);
			await row.click();
			await alex.locator("[data-dialog='workspace-settings']").waitFor(T);
			expect(new URL(alex.url()).search).toBe("?settings=general");
			expect(await row.getAttribute("aria-pressed")).toBe("true");
			await alex.keyboard.press("Escape");
			await alex.locator("[data-dialog='workspace-settings']").waitFor({ state: "detached", ...T });
			expect(await row.getAttribute("aria-pressed")).toBe("false");
		}),
		60_000,
	);

	test(
		"the account menu at the top right: who is signed in, then settings, runners, hosters and Sign out; each goes where it says",
		journey("workspace-account-menu", pages, async () => {
			const menuOf = (page: Page) => page.getByRole("menu", { name: "Account" });
			const open = async (page: Page) => {
				await page.locator("header").getByRole("button", { name: "Account menu" }).click();
				await menuOf(page).waitFor(T);
				return menuOf(page);
			};
			const back = async () => {
				await alex.goto(`${e2e.baseUrl}/${org}/w/${slug}`, { waitUntil: "domcontentloaded" });
				await alex.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			};

			// The avatar is the last thing in the header.
			const last = await alex.locator("header > *").last().getAttribute("aria-label");
			expect(last).toBe("Account menu");
			let menu = await open(alex);
			const text = await menu.innerText();
			expect(text).toContain("Alex Kim");
			expect(text).toContain("alex@northport.dev");
			expect(await menu.getByRole("menuitem").allInnerTexts()).toEqual(["Workspace settings", "Organization settings", "Account settings", "Runners", "Hosters", "Sign out"]);

			// One header menu at a time.
			await alex.locator("header").getByRole("button", { name: /^Switch workspace/ }).click();
			await alex.locator("[data-nav-switcher-panel]").waitFor(T);
			await menuOf(alex).waitFor({ state: "detached", ...T });
			await alex.locator("header").getByRole("button", { name: "Account menu" }).click();
			await menuOf(alex).waitFor(T);
			await alex.locator("[data-nav-switcher-panel]").waitFor({ state: "detached", ...T });

			await menuOf(alex).getByRole("menuitem", { name: "Workspace settings" }).click();
			await alex.locator("[data-dialog='workspace-settings']").waitFor(T);
			expect(new URL(alex.url()).search).toBe("?settings=general");
			await alex.keyboard.press("Escape");
			await alex.locator("[data-dialog='workspace-settings']").waitFor({ state: "detached", ...T });

			for (const [item, path] of [
				["Organization settings", `/${org}/settings`],
				["Account settings", "/account"],
				["Runners", `/${org}/runners`],
				["Hosters", `/${org}/hosters`],
			] as const) {
				menu = await open(alex);
				await menu.getByRole("menuitem", { name: item }).click();
				await alex.waitForURL((url) => url.pathname === path || url.pathname.startsWith(`${path}/`), T);
				await back();
			}

			// A member who is not an admin of the organization has no "Organization settings".
			menu = await open(hannah);
			expect(await menu.getByRole("menuitem").allInnerTexts()).toEqual(["Workspace settings", "Account settings", "Runners", "Hosters", "Sign out"]);
			await hannah.keyboard.press("Escape");
			await menuOf(hannah).waitFor({ state: "detached", ...T });

			// Sign out, as someone the later tests do not need.
			const sam = await e2e.open("sam", "/:org/w/:workspace");
			try {
				await sam.waitForSelector(CANVAS_READY, { timeout: 20_000 });
				await (await open(sam)).getByRole("menuitem", { name: "Sign out" }).click();
				await sam.waitForURL((url) => url.pathname === "/signin", T);
				await sam.goto(`${e2e.baseUrl}/${org}/w/${slug}`, { waitUntil: "domcontentloaded" });
				await sam.waitForURL((url) => url.pathname === "/signin", T);
			} finally {
				await sam.context().close();
			}
		}),
		120_000,
	);

	test(
		"Ctrl+K opens the command palette anywhere but a terminal: projects, blocks, settings and actions, with the keyboard",
		journey("workspace-palette", pages, async () => {
			const palette = alex.getByRole("dialog", { name: "Command palette" });
			const search = palette.getByRole("combobox", { name: "Search commands" });
			const openPalette = async () => {
				await alex.keyboard.press("Control+K");
				await palette.waitFor(T);
				await until("the search field has the focus", () => search.evaluate((el) => el === document.activeElement), Boolean);
			};
			const selectedRow = () => palette.locator("[role='option'][aria-selected='true']").innerText();

			// On the canvas. Nothing typed: the projects, then the quick actions.
			await alex.locator("[data-canvas]").first().click({ position: { x: 5, y: 5 } });
			await openPalette();
			const sections = await palette.locator("[data-palette-section]").evaluateAll((els) => els.map((el) => el.getAttribute("data-palette-section")));
			expect(sections).toEqual(["Projects", "Actions"]);
			// The palette's own shortcut, from KEYS, as this machine writes it.
			expect(await palette.innerText()).toContain("Ctrl K");
			// ↓ and ↑ move the selection.
			const first = await selectedRow();
			await alex.keyboard.press("ArrowDown");
			expect(await selectedRow()).not.toBe(first);
			await alex.keyboard.press("ArrowUp");
			expect(await selectedRow()).toBe(first);
			// Escape closes; so does Ctrl+K again, and a click outside.
			await alex.keyboard.press("Escape");
			await palette.waitFor({ state: "detached", ...T });
			await openPalette();
			await alex.keyboard.press("Control+K");
			await palette.waitFor({ state: "detached", ...T });
			await openPalette();
			await alex.mouse.click(10, 300);
			await palette.waitFor({ state: "detached", ...T });

			// Settings tabs, the account pages, runners and hosters are all there.
			await openPalette();
			await search.fill("workspace settings");
			const titles = await palette.locator("[role='option']").allInnerTexts();
			for (const tab of ["General", "Runner", "Resources", "Processes", "Projects", "Access", "Apps"]) expect(titles.some((title) => title.includes(`Workspace settings: ${tab}`))).toBe(true);
			await search.fill("workspace settings runner");
			expect(await selectedRow()).toContain("Workspace settings: Runner");
			await alex.keyboard.press("Enter");
			await alex.locator("[data-dialog='workspace-settings']").waitFor(T);
			expect(new URL(alex.url()).search).toBe("?settings=runner");
			await alex.keyboard.press("Escape");
			await alex.locator("[data-dialog='workspace-settings']").waitFor({ state: "detached", ...T });
			for (const query of ["account security", "runners", "hosters", "organization members"]) {
				await openPalette();
				await search.fill(query);
				expect((await palette.locator("[role='option']").count()) > 0).toBe(true);
				await alex.keyboard.press("Escape");
				await palette.waitFor({ state: "detached", ...T });
			}

			// Part of a project's title, Enter: that project opens.
			const project = e2e.seeded.container!;
			await openPalette();
			await search.fill("bulk select");
			expect(await selectedRow()).toContain("Bulk select for assets");
			await alex.keyboard.press("Enter");
			await alex.waitForURL(new RegExp(`/${org}/w/${slug}/c/${project.slug}`), T);
			await palette.waitFor({ state: "detached", ...T });

			// From the project's page, a note of the workspace canvas by its title: the canvas, with that note selected.
			await alex.waitForSelector("[data-spec-pane]", { timeout: 20_000 });
			await openPalette();
			await search.fill("open questions");
			expect(await selectedRow()).toContain("Open questions");
			await alex.keyboard.press("Enter");
			await alex.waitForURL(new RegExp(`/${org}/w/${slug}$`), T);
			await alex.waitForSelector(CANVAS_READY, { timeout: 20_000 });
			const note = await idOf(alex, "Open questions");
			await until("the note is selected", () => selectionOf(alex), (ids) => ids.length === 1 && ids[0] === note);

			// Quick actions: a new note in the middle of the canvas, and Create spec from the selection (here, the note).
			const before = await topCount(alex);
			await openPalette();
			await search.fill("new note");
			await alex.keyboard.press("Enter");
			await until("a note is added", () => topCount(alex), (n) => n === before + 1);
			await alex.keyboard.press("Escape");
			await openPalette();
			await search.fill("write spec");
			await alex.keyboard.press("Enter");
			const spec = alex.locator("[data-dialog='create-spec']");
			await spec.waitFor(T);
			await alex.keyboard.press("Escape");
			await spec.waitFor({ state: "detached", ...T });

			// The other quick actions, each by its dialog or page.
			for (const [query, opened] of [
				["connect repository", "[role='dialog'][aria-label='Connect a repository']"],
				["new workspace", "[data-dialog='new-workspace']"],
				["share workspace", "[data-dialog='share']"],
			] as const) {
				await openPalette();
				await search.fill(query);
				await alex.keyboard.press("Enter");
				await alex.locator(opened).waitFor(T);
				await alex.keyboard.press("Escape");
				await alex.locator(opened).waitFor({ state: "detached", ...T });
			}
			await openPalette();
			await search.fill("open terminal");
			await alex.keyboard.press("Enter");
			await alex.waitForSelector("[data-panel='terminal'] [data-terminal='workspace'] .xterm-rows", T);
			await alex.locator("[data-panel='terminal']").getByRole("button", { name: "Close panel" }).click();
			await alex.waitForSelector("[data-panel]", { state: "detached", ...T });

			// In a note being written.
			await blockWith(alex, "Bulk select in the asset library").locator("h2").dblclick();
			const notePane = alex.locator("[data-canvas] [data-expand-pane] [role='dialog']");
			await notePane.waitFor(T);
			await until("the note is editable", () => notePane.locator(".ProseMirror").getAttribute("contenteditable"), (v) => v === "true");
			await notePane.locator(".ProseMirror h2").click();
			await openPalette();
			await alex.keyboard.press("Escape");
			await palette.waitFor({ state: "detached", ...T });
			await alex.keyboard.press("Escape");

			// In the chat composer too.
			await alex.locator("[data-sidebar='right']").getByRole("textbox", { name: "Message" }).click();
			await openPalette();
			await alex.keyboard.press("Escape");
			await palette.waitFor({ state: "detached", ...T });

			// On the Files and Git views; not in the code editor, whose Ctrl+K is its own.
			await alex.goto(`${e2e.baseUrl}/${org}/w/${slug}/files`, { waitUntil: "domcontentloaded" });
			const editor = alex.locator("[data-file-workbench] [data-code-editor][data-ready='true'] .view-line").first();
			await editor.waitFor({ timeout: 20_000 });
			await alex.locator("[data-file-workbench]").click({ position: { x: 5, y: 5 } });
			await openPalette();
			await alex.keyboard.press("Escape");
			await palette.waitFor({ state: "detached", ...T });
			await editor.click();
			await until("the editor has the focus", () => alex.evaluate(() => !!document.activeElement?.closest(".monaco-editor")), Boolean);
			await alex.keyboard.press("Control+K");
			await alex.waitForTimeout(300);
			expect(await palette.count()).toBe(0);
			await alex.keyboard.press("Escape");
			await alex.goto(`${e2e.baseUrl}/${org}/w/${slug}/git`, { waitUntil: "domcontentloaded" });
			await alex.waitForSelector("[data-view='git'] h2, [data-view='git'] [data-git-view]", { timeout: 20_000 });
			await openPalette();
			// Keyboard shortcuts: the hotkeys page of the docs.
			await search.fill("keyboard shortcuts");
			await alex.keyboard.press("Enter");
			await alex.waitForURL((url) => url.pathname === "/docs/reference/hotkeys", T);
			expect(await alex.locator("article").innerText()).toContain("Command palette");
			await alex.goto(`${e2e.baseUrl}/${org}/w/${slug}`, { waitUntil: "domcontentloaded" });
			await alex.waitForSelector(CANVAS_READY, { timeout: 20_000 });

			// A member who is not an admin of the organization finds no organization settings.
			await hannah.keyboard.press("Control+K");
			const hers = hannah.getByRole("dialog", { name: "Command palette" });
			await hers.waitFor(T);
			await hers.getByRole("combobox", { name: "Search commands" }).fill("organization settings");
			expect((await hers.locator("[role='option']").allInnerTexts()).some((title) => title.includes("Organization settings"))).toBe(false);
			await hannah.keyboard.press("Escape");
			await hers.waitFor({ state: "detached", ...T });

			// Not in a terminal: Ctrl+K is the shell's there.
			await footer(alex, "Terminal").click();
			await alex.waitForSelector("[data-panel='terminal'] [data-terminal='workspace'] .xterm-rows", T);
			await alex.locator("[data-terminal='workspace']").click();
			await until("the shell has the focus", () => alex.evaluate(() => document.activeElement?.classList.contains("xterm-helper-textarea") ?? false), Boolean);
			await alex.keyboard.press("Control+K");
			await alex.waitForTimeout(300);
			expect(await palette.count()).toBe(0);
			await alex.locator("[data-panel='terminal']").getByRole("button", { name: "Close panel" }).click();
			await alex.waitForSelector("[data-panel]", { state: "detached", ...T });
		}),
		120_000,
	);

	test(
		"the palette lists closed projects as closed, leaves New note and Open terminal out for a viewer, and signs out",
		journey("workspace-palette-roles", pages, async () => {
			const paletteOf = (page: Page) => page.getByRole("dialog", { name: "Command palette" });
			const searchFor = async (page: Page, query: string) => {
				await page.keyboard.press("Control+K");
				await paletteOf(page).waitFor(T);
				await paletteOf(page).getByRole("combobox", { name: "Search commands" }).fill(query);
				return paletteOf(page);
			};
			const optionTitles = (page: Page) => paletteOf(page).locator("[role='option']").allInnerTexts();

			// A closed project is listed, marked as closed, and opens with Enter.
			const created = await e2e.api<{ id: string; slug: string; status: string; agentState: string }>("alex", `/v1/workspaces/${workspaceId}/containers`, { json: { title: "Retired importer", instructions: "Retired importer. Write down what was found.", blockIds: [], repos: [] } });
			await until("the draft of Retired importer", () => e2e.api<{ status: string; agentState: string }>("alex", `/v1/containers/${created.id}`), (c) => c.status === "draft" && c.agentState !== "running", 60_000);
			await e2e.api("alex", `/v1/containers/${created.id}/close?force=true`, { method: "POST" });
			await alex.locator("[data-canvas]").first().click({ position: { x: 5, y: 5 } });
			let palette = await searchFor(alex, "retired");
			await until("the closed project is listed", () => palette.locator("[role='option'][aria-selected='true']").innerText().catch(() => ""), (row) => row.includes("Retired importer"));
			expect(await palette.locator("[role='option'][aria-selected='true']").innerText()).toContain("closed");
			await alex.keyboard.press("Enter");
			await alex.waitForURL(new RegExp(`/${org}/w/${slug}/c/${created.slug}`), T);
			await alex.goto(`${e2e.baseUrl}/${org}/w/${slug}`, { waitUntil: "domcontentloaded" });
			await alex.waitForSelector(CANVAS_READY, { timeout: 20_000 });

			// An editor has New note and Open terminal; a viewer has neither.
			palette = await searchFor(hannah, "");
			let titles = await optionTitles(hannah);
			expect(titles.some((title) => title.includes("New note"))).toBe(true);
			expect(titles.some((title) => title.includes("Open terminal"))).toBe(true);
			await hannah.keyboard.press("Escape");
			await palette.waitFor({ state: "detached", ...T });
			await setRole(e2e, "hannah", "viewer");
			try {
				await reload(hannah);
				palette = await searchFor(hannah, "");
				titles = await optionTitles(hannah);
				expect(titles.some((title) => title.includes("New note"))).toBe(false);
				expect(titles.some((title) => title.includes("Open terminal"))).toBe(false);
				await hannah.keyboard.press("Escape");
				await palette.waitFor({ state: "detached", ...T });
			} finally {
				await setRole(e2e, "hannah", "editor");
				await reload(hannah);
			}

			// Sign out from the palette, as someone the later tests do not need. The account menu journey signed Sam's seeded session out: a new one.
			const sam = await e2e.open(null, "/signin");
			try {
				await sam.fill("form[data-page='signin'] input[name='email']", "sam@northport.dev");
				await sam.fill("form[data-page='signin'] input[name='password']", e2e.seeded.password);
				await sam.click("form[data-page='signin'] button[type='submit']");
				await sam.waitForURL((url) => url.pathname !== "/signin", T);
				await sam.goto(`${e2e.baseUrl}/${org}/w/${slug}`, { waitUntil: "domcontentloaded" });
				await sam.waitForSelector(CANVAS_READY, { timeout: 20_000 });
				await searchFor(sam, "sign out");
				await sam.keyboard.press("Enter");
				await sam.waitForURL((url) => url.pathname === "/signin", T);
			} finally {
				await sam.context().close();
			}
		}),
		180_000,
	);

	test(
		"Settings renames the workspace: the header and the address follow",
		journey("workspace-rename", pages, async () => {
			await alex.getByRole("button", { name: "Workspace settings" }).click();
			const dialog = alex.locator("[data-dialog='workspace-settings']");
			await dialog.waitFor(T);
			await dialog.locator("input[name='workspace-name']").fill("Asset library v2");
			await dialog.getByRole("button", { name: "Save" }).click();
			await dialog.waitFor({ state: "detached", ...T });
			await alex.waitForURL(new RegExp(`/${org}/w/asset-library-v2$`), T);
			slug = "asset-library-v2";
			await until("the header shows the new name", () => alex.locator("header").innerText(), (t) => t.includes("Asset library v2"));
			expect(await alex.title()).toContain("Asset library v2");
			// The canvas was not torn down for a rename.
			expect(await topCount(alex)).toBeGreaterThan(3);
			// It opens under its new address, and the list has the new name.
			await reload(alex);
			expect(await alex.locator("header").innerText()).toContain("Asset library v2");
			const listed = await e2e.api<{ workspaces: { name: string; slug: string }[] }>("alex", `/v1/orgs/${e2e.seeded.org.id}/workspaces`);
			expect(listed.workspaces.map((w) => w.slug).sort()).toEqual(["asset-library-v2", "billing-portal"]);
			// A member cannot rename.
			await hannah.getByRole("button", { name: "Workspace settings" }).click();
			const hers = hannah.locator("[data-dialog='workspace-settings']");
			await hers.waitFor(T);
			expect(await hers.locator("input[name='workspace-name']").isDisabled()).toBe(true);
			expect(await hers.getByText("Archive workspace").count()).toBe(0);
			await hers.getByRole("button", { name: "Done" }).click();
		}),
		60_000,
	);

	test(
		"when the runner goes offline the banner shows and the canvas is read-only; it comes back by itself",
		journey("workspace-offline", pages, async () => {
			const count = await topCount(alex);
			expect(await alex.locator("header").getByLabel("online").count()).toBe(1);
			await e2e.stack.runner.stop();
			const banner = alex.getByRole("status").filter({ hasText: "offline, so this workspace is read-only" });
			await banner.waitFor(T);
			expect(await banner.innerText()).toContain("northport-gpu-01");
			// The canvas says so itself, top centre (the banner above stays as it is).
			await until("the canvas is read-only", () => canvasStatus(alex), (t) => t.includes("Runner offline, read-only"));
			expect(await tools(alex).getByRole("button", { name: "Add", exact: true }).isDisabled()).toBe(true);
			// The canvas menu's Add entries are off too; Select all and Fit to screen still work.
			const free = await boxOf(alex.locator("[data-canvas-surface]"));
			await alex.mouse.click(free.x + free.width - 40, free.y + free.height - 140, { button: "right" });
			const menu = alex.getByRole("menu", { name: "Canvas" });
			await menu.waitFor(T);
			const entry = (command: string) => menu.getByRole("menuitem").filter({ has: alex.locator(`[data-canvas-command='${command}']`) });
			for (const command of ["add-note", "add-link", "add-repo", "add-group", "add-tree", "upload", "organize", "undo", "redo"]) expect(await entry(command).isDisabled()).toBe(true);
			for (const command of ["select-all", "fit"]) expect(await entry(command).isDisabled()).toBe(false);
			await alex.keyboard.press("Escape");
			await menu.waitFor({ state: "detached", timeout: 5000 });
			expect(await alex.locator("[data-footer-status]").innerText()).toContain("Runner offline");
			expect(await alex.locator("header").getByLabel("offline").count()).toBe(1);
			// What was on the canvas stays on screen, and cannot be moved.
			expect(await topCount(alex)).toBe(count);
			const fixed = await posOf(alex, thread);
			const box = await boxOf(byId(alex, thread));
			await drag(alex, { x: box.x + 100, y: box.y + 12 }, { x: box.x + 150, y: box.y + 52 });
			expect(await posOf(alex, thread)).toEqual(fixed);

			await e2e.stack.runner.start();
			await banner.waitFor({ state: "detached", timeout: 30_000 });
			await until("the canvas is editable again", () => tools(alex).getByRole("button", { name: "Add", exact: true }).isDisabled(), (disabled) => !disabled, 30_000);
			await until("no read-only pill", () => alex.locator("[data-canvas-status]").count(), (n) => n === 0, 30_000);
			expect(await alex.locator("[data-footer-status]").innerText()).not.toContain("offline");
			await addOnCanvas(tools(alex), "Note");
			await until("a block can be added again", () => topCount(alex), (n) => n === count + 1);
			await until("and reaches the other person", () => topCount(hannah), (n) => n === count + 1, 30_000);
		}),
		120_000,
	);

	test(
		"a workspace at its own CPU limit, then a busy machine, shows Under load in the footer and busy on the list; it stays editable",
		journey("workspace-load", pages, async () => {
			const shots = join(import.meta.dir, "..", "test-results", "screenshots", "workspace-load");
			const status = alex.locator("[data-footer-status]");
			const GB = 1024 ** 3;
			const idle = { cpuPercent: 12, load1: 0.4, memUsedBytes: 4 * GB, memTotalBytes: 16 * GB, diskUsedBytes: 50 * GB, diskTotalBytes: 500 * GB };
			const atLimit = { [workspaceId]: [{ container: null, cpuPercent: 195, cpuLimit: 2, memBytes: 1.1 * GB, memLimitBytes: 2 * GB }] };
			try {
				// The machine is idle; this workspace's box uses 1.95 of the 2 cores it may. Two snapshots in a row count.
				e2e.stack.runner.fakeLoad({ host: idle, boxes: atLimit });
				await alex.locator("[data-footer-status][data-load-source='limits']").waitFor({ timeout: 60_000 });
				expect(await status.innerText()).toContain("Under load");
				await alex.screenshot({ path: join(shots, "footer-limits.png") });
				await status.getByRole("button").click();
				const card = alex.locator("[data-health-card]");
				await card.getByRole("tab", { name: "Runner" }).click();
				await card.locator("[data-health-load]").waitFor(T);
				expect(await card.locator("[data-health-load]").innerText()).toContain("At its CPU limit");
				expect(await card.locator("[data-health-limits]").innerText()).toContain("1.95 / 2 cores");
				expect(await card.getByRole("button", { name: "Settings → Resources" }).count()).toBe(1);
				expect(await card.innerText()).toContain("editable");
				await card.screenshot({ path: join(shots, "health-card-limits.png") });
				await alex.keyboard.press("Escape");
				// Load is a warning: the canvas is not read-only.
				expect(await tools(alex).getByRole("button", { name: "Add", exact: true }).isEnabled()).toBe(true);

				// On the list only this workspace is busy; the other one on the same runner is online.
				const list = await e2e.open("alex", "/:org");
				const mine = list.locator(`[data-workspace='${slug}']`);
				await mine.waitFor(T);
				await until("the card says busy", () => mine.innerText(), (t) => t.includes("busy"));
				expect(await list.locator("[data-workspace='billing-portal']").innerText()).toContain("online");
				await mine.getByRole("link").screenshot({ path: join(shots, "workspace-card-busy.png") });

				// The machine at 98% CPU: three readings in a row, and every workspace on it.
				e2e.stack.runner.fakeLoad({ host: { ...idle, cpuPercent: 98 }, boxes: {} });
				await alex.locator("[data-footer-status][data-load-source='machine']").waitFor({ timeout: 60_000 });
				expect(await status.innerText()).toContain("Under load");
				await until("the other card turns busy without a reload", () => list.locator("[data-workspace='billing-portal']").innerText(), (t) => t.includes("busy"), 30_000);
				await alex.screenshot({ path: join(shots, "footer-machine.png") });
				await status.getByRole("button").click();
				await card.getByRole("tab", { name: "Runner" }).click();
				expect(await card.locator("[data-health-load]").innerText()).toContain("High CPU");
				expect(await card.innerText()).toContain("The runner's machine is busy");
				await card.screenshot({ path: join(shots, "health-card-machine.png") });
				await alex.keyboard.press("Escape");

				// Below the threshold minus the margin, both go back.
				e2e.stack.runner.fakeLoad({ host: idle, boxes: {} });
				await until("the footer is healthy again", () => status.innerText(), (t) => t.includes("Connected"), 60_000);
				await until("the card is online again", () => mine.innerText(), (t) => t.includes("online"), 30_000);
				await list.context().close();
			} finally {
				e2e.stack.runner.fakeLoad(null);
			}
		}),
		240_000,
	);

	test(
		"Archive from Settings returns to the list; the workspace is under Archived and its address says so",
		journey("workspace-archive", pages, async () => {
			await alex.goto(`${e2e.baseUrl}/${org}/w/billing-portal`, { waitUntil: "domcontentloaded" });
			await alex.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced']", { timeout: 20_000 });
			await alex.getByRole("button", { name: "Workspace settings" }).click();
			const dialog = alex.locator("[data-dialog='workspace-settings']");
			await dialog.waitFor(T);
			await dialog.getByRole("button", { name: "Archive", exact: true }).click();
			const confirm = alex.getByRole("dialog", { name: 'Archive "Billing portal"?' });
			await confirm.getByRole("button", { name: "Archive workspace" }).click();
			await alex.waitForURL(new RegExp(`/${org}$`), T);
			await toast(alex, "Archived").waitFor(T);

			await alex.locator(`[data-workspace='${slug}']`).waitFor(T);
			expect(await alex.locator("[data-workspace='billing-portal']").count()).toBe(0);
			await alex.getByRole("button", { name: /^archived/i }).click();
			const archived = alex.locator("[data-archived-list] li");
			await archived.first().waitFor(T);
			expect(await archived.count()).toBe(1);
			expect(await archived.first().innerText()).toContain("Billing portal");

			await alex.goto(`${e2e.baseUrl}/${org}/w/billing-portal`, { waitUntil: "domcontentloaded" });
			await alex.locator("[data-workspace-state='archived']").waitFor(T);
			expect(await alex.locator("[data-canvas]").count()).toBe(0);
		}),
		60_000,
	);
});

test("the frame logged no errors", () => {
	// Requests the pages handle on purpose (a runner that is offline) are logged by the browser as failed resources.
	expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
