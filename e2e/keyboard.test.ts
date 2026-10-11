import { afterAll, beforeAll, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey } from "./helpers.ts";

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
		await page.waitForSelector("[data-canvas][data-sync='synced'] [data-bid]", T);

		// Select every block on the board and write a spec from them.
		await tabTo(page, "[data-tool='add']");
		await page.locator("[data-canvas]").focus();
		await page.keyboard.press("Control+a");
		await until("blocks selected", () => page.locator("[data-board-request] [data-selection-count]").innerText().catch(() => ""), (text) => /^\d+ selected$/.test(text.trim()));
		// The request field has them as its context. Its kinds are one radio group: Tab reaches the chosen one, the arrows move.
		const field = "[data-board-request] [data-request-field='bar']";
		await tabTo(page, `${field} [data-request-text]`, 200);
		await page.keyboard.type("Keyboard only project");
		await tabTo(page, `${field} [data-request-kind='work']`, 200);
		await page.keyboard.press("ArrowRight");
		await until("Write spec is the kind", () => page.locator(field).getAttribute("data-request-kind-chosen"), (kind) => kind === "spec");
		await tabTo(page, `${field} [data-request-submit] button:text-is('Write spec')`, 200);
		await page.keyboard.press("Enter");
		// Straight to the project: no dialog asks again.
		await page.waitForURL(/\/c\/[^/?]+/, { timeout: 60_000 });
		expect(await page.locator("[role='dialog']").count()).toBe(0);

		// The project opens on its page with its draft spec; start the work from the Spec section's footer.
		await page.waitForSelector("[data-view='container'][data-container-status='draft']", { timeout: 60_000 });
		await tabTo(page, "[data-view='container'] [data-spec-actions] button:text-is('Start work')");
		await page.keyboard.press("Enter");
		await page.waitForSelector("[data-view='container'][data-container-status='done']", { timeout: 120_000 });

		// Review the changes in the Git view, from its link in the project's header, then push the branch.
		await tabTo(page, "[data-view='container'] [data-view-tab='git']", 200);
		await page.keyboard.press("Enter");
		await page.waitForSelector("[data-git-view] [data-worktree]", T);
		await tabTo(page, "[data-git-view] button:text-is('Push')", 200);
		await page.keyboard.press("Enter");
		await until(
			"the branch is pushed",
			() => page.locator("[data-git-view]").innerText(),
			(text) => !/\bPush\b/.test(text) || /Open (a )?pull request|Open PR/i.test(text),
			60_000,
		);
	}),
	300_000,
);
