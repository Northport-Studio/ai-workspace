import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E } from "./harness.ts";
import { journey } from "./helpers.ts";

/**
 * A workspace's Feedback page: the hosted form is set up and published from the page, its link opens a form anyone
 * can send, and what was sent there and through the API is in the inbox, where an entry is marked and archived.
 */
const T = { timeout: 20_000 };
let e2e: E2E;
let alex: Page;

beforeAll(async () => {
	e2e = await startE2E();
}, 120_000);
afterAll(() => e2e?.stop());

describe("a workspace's feedback", () => {
	test(
		"the form is published from the page, an entry sent through it and one through the API arrive in the inbox, and an entry is marked done and archived",
		journey("feedback-inbox", () => [alex], async () => {
			alex = await e2e.open("alex", "/:org/w/:workspace/feedback");
			const view = alex.locator("[data-view='feedback'][data-feedback-loaded='true']");
			await view.locator("[data-feedback-source-row='form']").waitFor(T);
			expect(await view.locator("[data-feedback-entries]").count()).toBe(0);

			await view.locator("[data-feedback-edit-form] button").click();
			const dialog = alex.locator("[data-feedback-dialog='form']");
			await dialog.getByLabel("Title").fill("Asset library feedback");
			await dialog.getByRole("button", { name: "Save form" }).click();
			const link = view.locator("[data-feedback-source-row='form'] a");
			await link.waitFor(T);
			const formUrl = (await link.getAttribute("href"))!;
			expect(formUrl.startsWith(`${e2e.apiUrl}/feedback/`)).toBe(true);

			// The hosted form, as someone without an account.
			const visitor = await e2e.open(null, "/");
			await visitor.goto(formUrl);
			await visitor.getByLabel("Problem").check();
			await visitor.getByLabel("Title").fill("Bulk download stops at 200 assets");
			await visitor.getByLabel("Email").fill("priya@example.com");
			await visitor.getByRole("button", { name: "Send feedback" }).click();
			await visitor.getByText("Feedback sent. Thank you.").waitFor(T);
			await visitor.context().close();

			await e2e.api("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/feedback`, { json: { kind: "feature", title: "Keep folder structure when exporting", page: "/library/export" } });

			await alex.reload();
			const entries = view.locator("[data-feedback-entries='inbox'] [data-feedback-entry]");
			await entries.first().waitFor(T);
			expect(await entries.count()).toBe(2);
			const sent = view.locator("[data-feedback-entry][data-feedback-source='form']");
			expect(await sent.innerText()).toContain("Bulk download stops at 200 assets");
			expect(await sent.innerText()).toContain("priya@example.com");
			await view.locator("[data-feedback-entry][data-feedback-source='api']").waitFor();

			await sent.getByRole("button", { name: "Mark done" }).click();
			await view.locator("[data-feedback-entry='done'][data-feedback-source='form']").waitFor(T);
			await view.locator("[data-feedback-entry='done']").getByRole("button", { name: "Archive", exact: true }).click();
			await view.locator("[data-feedback-entries='inbox'] [data-feedback-entry]").nth(1).waitFor({ state: "detached", ...T });
			await view.getByRole("tab", { name: /Archived/ }).click();
			await view.locator("[data-feedback-entries='archived'] [data-feedback-entry='done']").waitFor(T);
		}),
		120_000,
	);
});
