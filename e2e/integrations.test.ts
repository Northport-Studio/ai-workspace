import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, openCanvas, TOP, WIDE } from "./helpers.ts";

/**
 * Luma (a stand-in on a local port, `apps/web/scripts/fake-luma.ts`): a key Luma refuses is not kept and the card
 * says why; a good one connects. Then Add → Generate… on the canvas: a placeholder with the prompt while it runs,
 * and the image block in its place, with Luma and the prompt as its caption, for everyone looking. One journey.
 */
let e2e: E2E;
let alex: Page;
let hannah: Page | undefined;
const pages = () => [alex, hannah];
const T = { timeout: 20_000 };
const PROMPT = "A red chair in a sunlit studio";

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/account/integrations", WIDE);
}, 120_000);
afterAll(async () => {
	await e2e?.stop();
});

describe("Luma", () => {
	test(
		"connect a key, Generate on the canvas, and the image lands there with its prompt",
		journey("integrations-luma", pages, async () => {
			// Grouped by what services are for, with what is still to come.
			const card = alex.locator("[data-integration='luma']");
			await card.waitFor(T);
			expect(await alex.locator("[data-integration-group='media'] [data-soon]").count()).toBeGreaterThan(0);

			// A key Luma refuses: not kept, and Luma's words on the card.
			const field = card.locator("input[type='password']");
			await field.fill("luma-refused");
			await card.getByRole("button", { name: "Connect" }).click();
			await card.getByText("Luma refused that key: Invalid API key").waitFor(T);
			expect(await card.getAttribute("data-connected")).toBe("false");
			await field.fill("luma-demo-key-1234");
			await card.getByRole("button", { name: "Connect" }).click();
			await alex.locator("[data-integration='luma'][data-connected='true']").waitFor(T);
			expect(await card.innerText()).toContain("…1234");

			// The canvas offers Generate now.
			await alex.close();
			alex = await openCanvas(e2e, "alex", WIDE);
			hannah = await openCanvas(e2e, "hannah", WIDE);
			const before = e2e.stack.luma.generations.length;
			await alex.getByRole("toolbar", { name: "Canvas tools" }).getByRole("button", { name: "Add", exact: true }).click();
			await alex.getByRole("menu", { name: "Add" }).getByRole("menuitem", { name: "Generate…" }).click();
			const dialog = alex.getByRole("dialog", { name: "Generate" });
			await dialog.getByLabel("Prompt").fill(PROMPT);
			await dialog.getByRole("button", { name: "Generate image" }).click();
			await dialog.waitFor({ state: "detached", ...T });

			// Luma was asked, and the result takes the placeholder's place for both of them, with its caption.
			await until("Luma was asked", () => e2e.stack.luma.generations.length, (n) => n === before + 1, 15_000);
			expect(e2e.stack.luma.generations.at(-1)).toMatchObject({ type: "image", model: "uni-1", prompt: PROMPT, aspect_ratio: "1:1" });
			for (const page of [alex, hannah!]) {
				const image = page.locator(`${TOP}:has([data-source-caption]) img`).first();
				await image.waitFor(T);
				await until("the picture loaded", () => image.evaluate((el) => (el as HTMLImageElement).naturalWidth), (w) => w > 0, 15_000);
				const caption = await page.locator(`${TOP} [data-source-caption]`).first().innerText();
				for (const part of ["Luma", PROMPT]) expect(caption).toContain(part);
				expect(await page.locator(`${TOP} [data-generation]`).count()).toBe(0);
			}
			const jobs = await e2e.api<{ jobs: { state: string; files: string[] }[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/integration-jobs`);
			expect(jobs.jobs[0]).toMatchObject({ state: "done" });
			expect(jobs.jobs[0]!.files[0]).toMatch(/^uploads\/luma\/ijb_[a-z0-9]+-1\.png$/);
		}),
		90_000,
	);
});
