import { afterAll, beforeAll, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, viaPalette } from "./helpers.ts";

/**
 * The whole road from a spec to a pushed branch, with the keyboard only: sign in, open the workspace, select blocks,
 * write a spec, start the work, review it and push. Every stop on the way has a visible focus ring.
 */
let e2e: E2E;
let page: Page;

beforeAll(async () => {
	e2e = await startE2E();
}, 120_000);
afterAll(() => e2e?.stop());

const T = { timeout: 20_000 };

/** What has focus, and whether its focus ring shows (an outline, or a ring drawn by the control itself). */
const focused = (p: Page) =>
	p.evaluate(() => {
		const el = document.activeElement as HTMLElement | null;
		if (!el || el === document.body) return null;
		const style = getComputedStyle(el);
		// A rich-text document shows its focus on the block being written in.
		const block = el.isContentEditable ? el.querySelector<HTMLElement>(".block-editing") : null;
		const blockRing = !!block && getComputedStyle(block).outlineStyle !== "none" && parseFloat(getComputedStyle(block).outlineWidth) >= 2;
		const ring = blockRing || (style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2) || style.boxShadow !== "none" || !!el.closest("label, [class*='focus-within']") || (() => {
			// A field wrapper (`data-field`) draws the ring on its own edge for the input inside it.
			const field = el.closest<HTMLElement>("[data-field]");
			if (!field) return false;
			const own = getComputedStyle(field);
			return own.outlineStyle !== "none" && parseFloat(own.outlineWidth) >= 2;
		})();
		return { tag: el.tagName.toLowerCase(), text: (el.getAttribute("aria-label") ?? el.innerText ?? "").trim().slice(0, 60), ring };
	});

/** Presses Tab until the element `selector` has focus; every element on the way must show its focus. */
async function tabTo(p: Page, selector: string, max = 120): Promise<void> {
	for (let i = 0; i < max; i++) {
		await p.keyboard.press("Tab");
		const now = await focused(p);
		if (now) expect(now.ring, `focus ring on <${now.tag}> "${now.text}"`).toBe(true);
		// A Playwright selector (`:text-is` included), so the check goes through a locator rather than `Element.matches`.
		if (await p.locator(selector).evaluateAll((els) => els.some((el) => el === document.activeElement))) return;
	}
	throw new Error(`Tab never reached ${selector}`);
}

test(
	"from a spec to a pushed branch with the keyboard only, the focus always visible",
	journey("keyboard-spec-to-push", () => [page], async () => {
		page = await e2e.open(null, "/signin");
		await page.waitForSelector("form[data-page='signin'] button[type='submit']", T);

		// Sign in.
		await tabTo(page, "input[type='email'], input[name='email']");
		await page.keyboard.type("alex@northport.dev");
		await tabTo(page, "input[type='password']");
		await page.keyboard.type(e2e.seeded.password);
		await page.keyboard.press("Enter");
		await page.waitForURL(/\/[a-z0-9-]+$/, T);
		await page.waitForSelector("[data-page='workspaces'] [data-workspace]", T);

		// Open the workspace from the home page's table.
		await tabTo(page, `[data-workspace='${e2e.seeded.workspace!.slug}'] a`);
		await page.keyboard.press("Enter");
		await page.waitForSelector("[data-view='home']", T);
		await viaPalette(page, "Go to the canvas");
		await page.waitForSelector("[data-canvas][data-sync='synced'] [data-bid]", T);

		// Select every block on the board and write a spec from them.
		await tabTo(page, "[data-tool='add']");
		await page.locator("[data-canvas-surface], [data-canvas]").first().click({ position: { x: 5, y: 5 } });
		await page.keyboard.press("Control+a");
		await until("blocks selected", () => page.locator("[data-board-request] [data-selection-count]").innerText().catch(() => ""), (text) => /^\d+ selected$/.test(text.trim()));
		// The board's work composer has them as its context. What it starts is a menu: Tab reaches its button, Enter opens
		// it, the arrows move and Enter picks. A spec is Work with "Write a spec first" ticked in Start's menu.
		const field = "[data-board-request] [data-composer='start']";
		await tabTo(page, `${field} [data-composer-text]`, 200);
		await page.keyboard.type("Keyboard only project");
		await tabTo(page, `${field} [data-composer-modes]`, 200);
		const mode = () => page.locator(`${field} [data-composer-mode-now]`).getAttribute("data-composer-mode-now");
		await page.keyboard.press("Enter");
		await page.locator("[role='menu'] [data-composer-mode]").first().waitFor({ timeout: 10_000 });
		for (let i = 0; i < 5 && (await page.evaluate(() => document.activeElement?.getAttribute("data-composer-mode"))) !== "work"; i++) await page.keyboard.press("ArrowDown");
		await page.keyboard.press("Enter");
		await until("Work is the mode", mode, (now) => now === "work", 10_000);
		await tabTo(page, `${field} [data-composer-start-menu]`, 200);
		await page.keyboard.press("Enter");
		await page.locator("[role='menu'] [data-composer-spec-first-item]").waitFor({ timeout: 10_000 });
		if ((await page.locator(`${field} [data-composer-spec-first]`).getAttribute("data-composer-spec-first")) !== "on") {
			for (let i = 0; i < 3 && !(await page.evaluate(() => document.activeElement?.hasAttribute("data-composer-spec-first-item"))); i++) await page.keyboard.press("ArrowDown");
			await page.keyboard.press("Enter");
		} else await page.keyboard.press("Escape");
		await until("a spec comes first", () => page.locator(`${field} [data-composer-spec-first]`).getAttribute("data-composer-spec-first"), (on) => on === "on");
		await tabTo(page, `${field} [data-composer-submit='work']:has-text('Start with a spec')`, 200);
		await page.keyboard.press("Enter");
		// Straight to the project: no dialog asks again.
		await page.waitForURL(/\/c\/[^/?]+/, { timeout: 60_000 });
		expect(await page.locator("[role='dialog']").count()).toBe(0);

		// The project opens on its page with its draft spec; start the work from the Spec section's footer.
		await page.waitForSelector("[data-view='container'][data-container-status='draft']", { timeout: 60_000 });
		await tabTo(page, "[data-spec-actions] button:text-is('Start work')");
		await page.keyboard.press("Enter");
		await page.waitForSelector("[data-view='container'][data-container-status='done']", { timeout: 120_000 });

		// Review the changes in the Git view, from its link in the project's header, then push the branch.
		// The project opens on Overview: its Git card's Open Changes, or the Changes tab, whichever focus reaches first.
		await tabTo(page, "[data-project-tabs] a:has-text('Changes'), [data-overview-open='changes']", 200);
		await page.keyboard.press("Enter");
		await page.waitForSelector("[data-project-panel='changes']", T);
		await tabTo(page, "[data-spec-actions] button:text-is('Push branch')", 200);
		await page.keyboard.press("Enter");
		await until(
			"the branch is pushed",
			() => page.locator("[data-spec-actions]").innerText(),
			(text) => !/\bPush\b/.test(text) || /Open (a )?pull request|Open PR/i.test(text),
			60_000,
		);
	}),
	300_000,
);
