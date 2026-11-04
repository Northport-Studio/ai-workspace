import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E } from "./harness.ts";
import { journey, keepShot } from "./helpers.ts";

/**
 * A workspace stuck in setup, or whose setup failed: the screen says what it waits on or why it failed, and its owner
 * can retry, reset its files or open its settings. Nobody else gets those actions.
 */
let e2e: E2E;
let alex: Page;
let hannah: Page;
let workspaceId: string;

beforeAll(async () => {
	e2e = await startE2E();
	workspaceId = e2e.seeded.workspace!.id;
}, 120_000);
afterAll(() => e2e?.stop());

const T = { timeout: 15_000 };
const setState = (status: "provisioning" | "error" | "ready", ago = 0, error = "") =>
	e2e.api("alex", `/v1/test/workspaces/setup-state?workspace=${workspaceId}&status=${status}&ago=${ago}&error=${encodeURIComponent(error)}`, { method: "POST" });

describe("workspace setup screen", () => {
	test(
		"setting up for a moment: a spinner and no actions",
		journey("just started", () => [alex], async () => {
			await setState("provisioning", 5);
			alex = await e2e.open("alex", "/:org/w/:workspace");
			await alex.locator("[data-workspace-state='provisioning']").waitFor(T);
			expect(await alex.locator("[data-workspace-setup-actions]").count()).toBe(0);
		}),
		60_000,
	);

	test(
		"stuck for more than two minutes: the owner gets Retry setup, Reset workspace files and Workspace settings",
		journey("stuck", () => [alex, hannah], async () => {
			await setState("provisioning", 300);
			await alex.reload({ waitUntil: "domcontentloaded" });
			const state = alex.locator("[data-workspace-state='provisioning'][data-workspace-slow]");
			await state.waitFor(T);
			expect(await alex.locator("[data-workspace-setup-detail]").innerText()).toContain("longer than usual");
			const actions = alex.locator("[data-workspace-setup-actions] button");
			expect(await actions.allInnerTexts()).toEqual(["Retry setup", "Reset workspace files", "Workspace settings"]);
			await keepShot(alex, "workspace-setup-stuck");

			// The reset asks first and says what is kept.
			await alex.getByRole("button", { name: "Reset workspace files" }).click();
			const dialog = alex.getByRole("dialog");
			await dialog.waitFor(T);
			expect(await dialog.innerText()).toContain("repositories, projects, canvas and settings are kept");
			await keepShot(alex, "workspace-setup-reset-confirm");
			await dialog.getByRole("button", { name: "Cancel" }).click();

			// Settings open from the setup screen, though the sidebar is hidden.
			await alex.getByRole("button", { name: "Workspace settings" }).click();
			await alex.locator("[role='dialog']").filter({ hasText: "General" }).first().waitFor(T);
			expect(new URL(alex.url()).search).toContain("settings");

			// Someone who is not an owner sees why it waits, without the actions.
			hannah = await e2e.open("hannah", "/:org/w/:workspace");
			await hannah.locator("[data-workspace-state='provisioning']").waitFor(T);
			expect(await hannah.locator("[data-workspace-setup-actions]").count()).toBe(0);
		}),
		90_000,
	);

	test(
		"setup failed: the reason, and the same three actions for the owner",
		journey("failed", () => [alex], async () => {
			await setState("error", 0, "Setup did not finish on box-01 within 10 minutes.");
			await alex.goto(e2e.baseUrl + e2e.path("/:org/w/:workspace"), { waitUntil: "domcontentloaded" });
			await alex.locator("[data-workspace-state='error']").waitFor(T);
			expect(await alex.locator("[data-workspace-setup-detail]").innerText()).toBe("Setup did not finish on box-01 within 10 minutes.");
			expect(await alex.locator("[data-workspace-setup-actions] button").allInnerTexts()).toEqual(["Retry setup", "Reset workspace files", "Workspace settings"]);
			await keepShot(alex, "workspace-setup-failed");
			await setState("ready");
		}),
		60_000,
	);
});
