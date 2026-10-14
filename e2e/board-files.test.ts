import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, openDoc } from "./helpers.ts";

/**
 * A board's files live inside the board: "Files N" in the doc's bar opens them in a panel at the right (a sheet from
 * the bottom on a phone), with search, Uploads, the kinds and a drop zone. The sidebar keeps its places on a board and
 * lists the board's docs under it.
 */
let e2e: E2E;
let alex: Page | undefined;
let phone: Page | undefined;

const T = { timeout: 20_000 };

beforeAll(async () => {
	e2e = await startE2E();
}, 180_000);
afterAll(() => e2e?.stop());

/** The number "Files N" shows. */
const filesCount = async (page: Page) => Number((await page.locator("[data-doc-files]").first().innerText()).replace(/\D+/g, ""));

describe("board files", () => {
	test(
		"Files N opens the panel at the right with search, Uploads, the kinds and the drop zone; a dropped file lands in Uploads; the breadcrumb is Board / Title; the sidebar keeps its places",
		journey("board-files-panel", () => [alex], async () => {
			alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
			await alex.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "open", sidebarOpen: true, filesOpen: false })));
			await alex.reload();
			await openDoc(alex);

			// The sidebar is the workspace's on a board: Home, the board unfolded to its docs (the one open marked), Work and the foot.
			const sidebar = alex.locator("[data-sidebar='left']");
			await sidebar.locator("[data-nav-doc][data-current]").waitFor(T);
			for (const id of ["home", "projects", "monitors"]) expect(await sidebar.locator(`[data-sidebar-nav='${id}']`).count()).toBe(1);
			expect(await sidebar.locator("[data-sidebar-section='foot']").count()).toBe(1);
			expect(await sidebar.locator("[data-nav-new-doc]").count()).toBe(1);

			// The breadcrumb: the board, then the doc's title.
			const crumb = (await alex.locator("[data-doc-bar] nav[aria-label='Breadcrumb']").innerText()).replace(/\s+/g, " ").trim();
			expect(crumb).toMatch(/^[^/]+ \/ [^/]+$/);
			expect(crumb).not.toContain("Docs");

			// Files N: closed, then open beside the doc, pressed while it is.
			const button = alex.locator("[data-doc-files]").first();
			expect(await button.getAttribute("aria-pressed")).toBe("false");
			const count = await filesCount(alex);
			await button.click();
			const panel = alex.locator("[data-files-panel] [data-board-files-panel='panel']");
			await panel.waitFor(T);
			expect(await button.getAttribute("aria-pressed")).toBe("true");
			expect(await panel.locator("input[type='search']").getAttribute("placeholder")).toBe("Find in this board's files");
			expect(await panel.locator("[data-board-uploads]").count()).toBe(1);
			expect(await panel.locator("[data-file-group]").count()).toBeGreaterThan(0);
			expect(await panel.locator("[data-board-drop]").innerText()).toContain("it lands in Uploads");
			// It sits at the right of the doc page, left of the chats.
			const [page, files, chats] = await Promise.all(["[data-doc-page]", "[data-files-panel]", "[data-doc-panel]"].map((s) => alex!.locator(s).first().boundingBox()));
			expect(files!.x).toBeGreaterThanOrEqual(page!.x + page!.width - 1);
			expect(files!.x + files!.width).toBeLessThanOrEqual(chats!.x + 1);

			// A file dropped on the panel lands in Uploads, and Files N counts it.
			const uploads = () => panel.locator("[data-board-uploads]").innerText().then((t) => Number(t.replace(/\D+/g, " ").trim().split(" ").pop()));
			const before = await uploads();
			await panel.evaluate((el) => {
				const dt = new DataTransfer();
				dt.items.add(new File(["# Dropped\n"], "dropped-on-files.md", { type: "text/markdown" }));
				el.dispatchEvent(new DragEvent("dragover", { dataTransfer: dt, bubbles: true, cancelable: true }));
				el.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
			});
			await until("the drop is in Uploads", uploads, (n) => n === before + 1);
			await until("Files N counts it", () => filesCount(alex!), (n) => n === count + 1);

			// Kept open from doc to doc and across a reload, until it is closed.
			await alex.reload();
			await alex.locator("[data-files-panel] [data-board-files-panel]").waitFor(T);
			await alex.locator("[data-board-files-close] button").click();
			await alex.locator("[data-files-panel]").waitFor({ state: "detached", ...T });
			expect(await alex.locator("[data-doc-files]").first().getAttribute("aria-pressed")).toBe("false");
		}),
		240_000,
	);

	test(
		"on a phone the top bar stays on a board; the bar under it has the breadcrumb, Files N, the chats and ⋯; Files is a bottom sheet whose Uploads opens the Uploads page",
		journey("board-files-phone", () => [phone], async () => {
			phone = await e2e.open("alex", "/:org/w/:workspace", { width: 390, height: 844 }, { docs: true, touch: true });
			await openDoc(phone);
			await phone.locator("[data-top-nav] [data-sidebar-open]").waitFor(T);
			expect(await phone.locator("[data-place-bar]").count()).toBe(0);
			const bar = phone.locator("[data-doc-bar]");
			for (const s of ["nav[aria-label='Breadcrumb']", "[data-doc-files]", "[data-phone-chats]", "button[aria-label='More']"]) expect(await bar.locator(s).count()).toBe(1);

			await bar.locator("[data-doc-files]").click();
			const sheet = phone.locator("[data-board-files-sheet]");
			await sheet.waitFor(T);
			expect(await sheet.locator("[data-board-drop]").innerText()).toContain("Take a photo or pick a file");
			await sheet.locator("[data-board-uploads]").click();
			// The page that follows is on screen (closing the sheet must not take the page's place with it).
			await phone.locator("[data-uploads-page]").waitFor(T);
			await until("the title is Uploads'", () => phone!.title(), (t) => t.startsWith("Uploads"));
			expect(await phone.locator("[data-board-files-sheet]").count()).toBe(0);
		}),
		240_000,
	);
});
