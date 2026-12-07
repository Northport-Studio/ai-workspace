import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { openCanvasDoc } from "../apps/web/scripts/canvas-doc.ts";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot } from "./helpers.ts";

/**
 * A project's Screens tab: one screen large or all of them, comments as a pin, a dragged area and selected words, all
 * sent by Refine, and Implement giving the same project a worktree. A prototype in no project: Implement adds
 * it to your context and goes to Home's composer.
 */
let e2e: E2E;
let alex: Page;
let base = "";
let slug = "";
let projectId = "";
let quietId = "";
const T = { timeout: 20_000 };
const ws = () => e2e.seeded.workspace!.id;


const screenOf = (dir: string) => ({ id: "bulk", name: "Bulk bar", page: `${dir}/round-1/bulk.html`, image: `${dir}/round-1/shots/bulk.svg` });
const PAGE = "<!doctype html><title>Bulk</title><h1>Bulk select</h1><p>Selected assets need a stronger mark</p><button>Move</button>\n";
const PICTURE = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"><rect width="640" height="400" fill="#dde"/></svg>\n`;

async function seed(docId: string, query: string, dir: string, title: string): Promise<string> {
	const put = (path: string, content: string) => e2e.api("alex", `/v1/workspaces/${ws()}/fs/file?${query}&path=${encodeURIComponent(path)}`, { method: "PUT", json: { content } });
	const screen = screenOf(dir);
	await put(screen.page, PAGE);
	await put(screen.image, PICTURE);
	await put(`${dir}/prototype.json`, JSON.stringify({ title, rounds: [{ round: 1, screens: [{ id: "bulk", name: "Bulk bar", page: "round-1/bulk.html", image: "round-1/shots/bulk.svg" }] }] }));
	const doc = await openCanvasDoc({ apiUrl: e2e.apiUrl, origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, docId });
	try {
		const changes = { changed: [], untouched: [] };
		return doc.add({ type: "prototype", x: 100, y: 60, title, dir, round: 1, screens: [screen], rounds: [{ round: 1, screens: [screen], changes }], changes, by: "Alex" });
	} finally {
		doc.close();
	}
}

beforeAll(async () => {
	e2e = await startE2E();
	base = `${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`;
	const made = await e2e.api<{ id: string; slug: string }>("alex", `/v1/workspaces/${ws()}/containers`, { json: { title: "Bulk select", instructions: "", start: false, flow: "direct", blockIds: [], repos: [] } });
	projectId = made.id;
	slug = made.slug;
	await until("the project is set up", () => e2e.api<{ status: string }>("alex", `/v1/containers/${projectId}`), (row) => row.status !== "creating", 60_000);
	await seed(`ctr:${ws()}:${slug}`, `scope=container&container=${slug}`, "prototypes/bulk", "Bulk select");
	quietId = await seed(`ws:${ws()}`, "scope=workspace", "prototypes/quiet", "Quiet one");
	await until("it is in the library", () => e2e.api<{ prototypes: { id: string }[] }>("alex", `/v1/workspaces/${ws()}/library`), (lib) => lib.prototypes.some((p) => p.id === quietId));
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
}, 240_000);
afterAll(() => e2e?.stop());

async function say(text: string): Promise<void> {
	const box = alex.locator("[data-screen-comments] textarea").first();
	await box.waitFor(T);
	await box.fill(text);
	await box.press("Enter");
}

describe("the Screens tab", () => {
	test(
		"one screen or all; a pin, a dragged area and selected words are comments, and Refine sends all of them",
		journey("screens-comments", () => [alex], async () => {
			await alex.goto(`${base}/c/${slug}?tab=screens`, { waitUntil: "domcontentloaded" });
			const view = alex.locator("[data-project-screens] [data-screen-view='bulk']");
			await view.waitFor(T);
			await alex.locator("[data-project-screens] [data-implement]").waitFor(T);

			// All 1 is the gallery, with kept and not kept; One screen comes back.
			await alex.locator("[data-project-screens]").getByText("All 1", { exact: true }).click();
			await alex.locator("[data-project-screens] [data-screen-card='bulk']").waitFor(T);
			await alex.locator("[data-project-screens]").getByText("One screen", { exact: true }).click();
			await view.waitFor(T);

			// The project's chat is docked under the screen: fold it to one line, so the screen has the pane's height.
			const dock = alex.locator("[data-chat-side='bottom'][data-chat-docked]");
			if ((await dock.getAttribute("data-chat-window")) !== "folded") await dock.locator("[data-project-chat-fold]").click();
			await alex.locator("[data-chat-side='bottom'][data-chat-window='folded']").waitFor(T);

			// A pin.
			const frame = view.locator("[data-zoom-frame]");
			await frame.waitFor(T);
			const box = (await frame.boundingBox())!;
			await alex.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
			await view.locator("[data-pin-new]").waitFor(T);
			await say("Move should come first.");
			await view.locator("[data-pin-n='1']").waitFor(T);
			await alex.keyboard.press("Escape");

			// A dragged area.
			await alex.mouse.move(box.x + 40, box.y + 40);
			await alex.mouse.down();
			await alex.mouse.move(box.x + 200, box.y + 160, { steps: 6 });
			await alex.locator("[data-area-band]").waitFor(T);
			await alex.mouse.up();
			await view.locator("[data-area-new]").waitFor(T);
			await keepShot(alex, "prototype");
			await say("Selected assets need a stronger mark.");
			await view.locator("[data-pin-n='2'][data-pin-area]").waitFor(T);
			await alex.keyboard.press("Escape");

			// Selected words.
			await view.locator("[data-screen-words] summary").click();
			const words = view.locator("[data-screen-words-list]");
			await words.getByText("Selected assets need a stronger mark").waitFor(T);
			await words.evaluate((el) => {
				const p = [...el.querySelectorAll("p")].find((one) => one.textContent?.startsWith("Selected"))!;
				window.getSelection()!.selectAllChildren(p);
				el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
			});
			await say("Say how many.");

			// What Refine takes: all three, in the block.
			const label = alex.locator("[data-project-screens] [data-refine]");
			await until("Refine counts all three", () => label.innerText(), (text) => text.includes("3 comments"));
			await label.getByRole("button").click();
			// The message is in the chat: open it again.
			if ((await dock.getAttribute("data-chat-window")) === "folded") await dock.locator("[data-project-chat-fold]").click();
			await until("the message says where and what", () => alex.locator("body").innerText(), (text) => text.includes("area from") && text.includes("about the words") && text.includes("pin at"), 30_000);
		}),
	);

	test(
		"Implement gives the same project a worktree, with the screens kept; with none it stays in its files",
		journey("screens-implement", () => [alex], async () => {
			await alex.goto(`${base}/c/${slug}?tab=screens`, { waitUntil: "domcontentloaded" });
			await alex.locator("[data-project-screens] [data-implement] button").click();
			const dialog = alex.locator("[data-implement-dialog]");
			await dialog.waitFor(T);
			await dialog.locator("[data-implement-repo='atlas']").waitFor(T);
			await keepShot(alex, "prototype-build");
			if ((await dialog.locator("[data-implement-repo='atlas'] [role='checkbox']").getAttribute("aria-checked")) !== "true") await dialog.locator("[data-implement-repo='atlas'] [role='checkbox']").click();
			await dialog.locator("[data-implement-start] button").click();
			await dialog.waitFor({ state: "detached", ...T });
			await until("the worktree is there", () => e2e.api<{ repos: { slug: string; mode: string }[] }>("alex", `/v1/containers/${projectId}`), (row) => row.repos.some((repo) => repo.slug === "atlas" && repo.mode === "worktree"), 60_000);
			// A worktree in hand: Implement has done its job.
			await alex.locator("[data-project-screens] [data-implement]").waitFor({ state: "detached", ...T });
		}),
	);

	test(
		"a prototype in no project: Implement adds it to your context and goes to Home's composer with it, focused",
		journey("screens-setup", () => [alex], async () => {
			await alex.goto(`${base}/prototypes/${quietId}`, { waitUntil: "domcontentloaded" });
			await alex.locator("[data-tab-strip] [data-tab-active]").waitFor(T);
			await alex.getByRole("button", { name: "Implement" }).first().click();
			const composer = alex.locator("[data-view='home'] [data-overview-composer] [data-composer='start']").first();
			await composer.waitFor(T);
			await composer.locator(`[data-composer-chip='prototype:${quietId}']`).waitFor(T);
			await composer.locator("[data-composer-spec-first='off']").waitFor(T);
			await until("the composer has the focus", () => alex.evaluate(() => !!document.activeElement?.closest("[data-overview-composer]")), (on) => on);
			const context = alex.locator("[data-sidebar='left'] [data-context-box]");
			await context.locator(`[data-context-chip='prototype:${quietId}']`).waitFor(T);
			// Emptied again: the context box's Clear.
			await context.locator("[data-context-head]").click();
			await alex.locator("[data-context-action='clear']").click();
			await context.waitFor({ state: "detached", ...T });
		}),
	);
});
