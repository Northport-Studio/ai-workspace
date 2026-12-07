import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { openCanvasDoc } from "../apps/web/scripts/canvas-doc.ts";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, moreItem, WIDE } from "./helpers.ts";

/**
 * The Pinned row of the sidebar's More menu and the overview's Pinned cards count the same pins; the composer has no chip for them
 * (pins are bookmarks, never context).
 * A doc pinned on a board tab that was merged into the workspace's document (its pin still names the tab) is a card
 * and opens editable; a pin whose target is gone is a muted card of its own, counted nowhere, and Unpin takes it off.
 */
let e2e: E2E;
let alex: Page;
let ws = "";
let docId = "";
const T = { timeout: 20_000 };
const GONE = "doc_deleted_long_ago";

type Pin = { kind: string; id: string; label: string; sheetId?: string | null };
const pins = async () => (await e2e.api<{ preferences: { pins?: Record<string, Pin[]> } }>("alex", "/v1/auth/me/preferences")).preferences.pins?.[ws] ?? [];

beforeAll(async () => {
	e2e = await startE2E();
	ws = e2e.seeded.workspace!.id;
	const doc = await openCanvasDoc({ apiUrl: e2e.apiUrl, origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, docId: `ws:${ws}` });
	try {
		docId = doc.addDoc("Board roadmap");
	} finally {
		doc.close();
	}
	await until("the doc is listed", () => e2e.api<{ docs: { id: string }[] }>("alex", `/v1/workspaces/${ws}/library`), (lib) => lib.docs.some((d) => d.id === docId), 30_000);
	await e2e.api("alex", "/v1/auth/me/preferences", {
		method: "PATCH",
		json: {
			pins: {
				[ws]: [
					// Pinned while it was on an old board tab: the pin still names that tab.
					{ kind: "doc", id: docId, label: "Board roadmap", sheetId: "sht_merged_board" },
					{ kind: "block", id: e2e.seeded.blocks!.brief, label: "Brief", sheetId: null, blockType: "note" },
					{ kind: "doc", id: GONE, label: "Deleted plan" },
				],
			},
		},
	});
	alex = await e2e.open("alex", "/:org/w/:workspace", WIDE, { places: true, docs: true });
}, 180_000);
afterAll(() => e2e?.stop());

describe("pins agree", () => {
	test(
		"More and the overview count the two live pins and the composer has none of them; the gone one is a muted card that Unpin removes; the old board's doc opens editable",
		journey("pins-agree", () => [alex], async () => {
			// Home's composer reads no pins: no chip for them. The Pinned page has a card each.
			const composer = alex.locator("[data-view='home'] [data-composer='start']").first();
			await composer.locator("[data-composer-text]").waitFor({ timeout: 30_000 });
			expect(await composer.locator("[data-composer-chip]").count()).toBe(0);
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/pinned")}`);
			const overview = alex.locator("[data-view='pinned'] [data-overview-section='pinned']");
			const cardCount = () => overview.locator("[data-overview-pinned-count]").innerText();
			// Pinned left the sidebar for More (plan 6): its row there says how many.
			const sidebarCount = async () => {
				const text = await (await moreItem(alex, "pinned")).innerText();
				await alex.keyboard.press("Escape");
				await alex.locator("[data-more-item='pinned']").waitFor({ state: "detached", ...T });
				return text.replace(/\D+/g, "");
			};

			await until("the overview shows two pins", cardCount, (n) => n.trim() === "2", 30_000);
			expect(await overview.locator(`[data-pinned-card='doc:${docId}']`).count()).toBe(1);
			await until("More counts two", sidebarCount, (n) => n.trim() === "2");

			// The gone pin: muted, named, and only to be unpinned.
			const missing = overview.locator(`[data-pinned-missing='doc:${GONE}']`);
			await missing.waitFor(T);
			expect(await missing.innerText()).toContain("Can't be found");
			expect(await missing.getAttribute("aria-label")).toBe("Deleted plan: Can't be found");

			// The doc of the old board is stored with the document it is in now.
			await until("the doc's pin names the workspace's document", pins, (list) => list.find((p) => p.id === docId)?.sheetId === null, 20_000);

			// Unpin (by keyboard) takes the gone pin off; the counts stay two.
			await missing.getByRole("button", { name: "Unpin Deleted plan" }).focus();
			await alex.keyboard.press("Enter");
			await missing.waitFor({ state: "detached", ...T });
			await until("it is off the list", pins, (list) => list.length === 2 && !list.some((p) => p.id === GONE), 20_000);
			expect((await cardCount()).trim()).toBe("2");
			expect((await sidebarCount()).trim()).toBe("2");

			// The old board's doc opens from its card in the workspace's document, editable.
			await overview.locator(`[data-pinned-card='doc:${docId}'] a`).click();
			await alex.locator("[data-doc-page] [data-doc-body] .paper-doc").waitFor(T);
			await alex.locator("[data-doc-page] [data-doc-body] [contenteditable='true']").first().waitFor(T);
		}),
		150_000,
	);
});
