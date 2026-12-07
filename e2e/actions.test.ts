import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E } from "./harness.ts";
import { journey, WIDE } from "./helpers.ts";

/**
 * Actions: the workspace's repeatable work. The sidebar's More has "Actions"; the Actions page lists an action made through the API with its kind line and its badge; an
 * action's form takes its inputs and Run starts it on the runner and opens the run, which ends as Succeeded.
 */
const T = { timeout: 20_000 };
let e2e: E2E;
let alex: Page;
let ws = "";

const GREET = `kind: action
title: Greet
description: Says hello to someone.
inputs:
  - { name: who, label: Who, type: text, required: true }
  - { name: loud, label: Loud, type: bool, default: false }
steps:
  - { id: hello, name: Say hello, kind: script, run: run.sh }
`;
const RUN_SH = `set -e
echo "hello $INPUT_WHO"
echo "::yard-summary greeted $INPUT_WHO"
`;

beforeAll(async () => {
	e2e = await startE2E();
	ws = e2e.seeded.workspace!.id;
	const action = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/actions`, { json: { title: "Greet", files: [{ path: "action.yaml", content: GREET }, { path: "run.sh", content: RUN_SH }] } });
	const { versions } = await e2e.api<{ versions: { id: string }[] }>("alex", `/v1/actions/${action.id}/versions`);
	await e2e.api("alex", `/v1/action-versions/${versions[0]!.id}/apply`, { method: "POST" });
}, 180_000);
afterAll(() => e2e?.stop());

describe("actions", () => {
	test(
		"the Actions page opened by its address lists the action; the sidebar's More has Actions, marked as here",
		journey("actions-sidebar", () => [alex], async () => {
			alex = await e2e.open("alex", "/:org/w/:workspace/actions", WIDE, { docs: true });
			// Opened by its address, not from a link: the list still arrives (its store was once made inside a derived).
			await alex.locator("[data-view='actions'] [data-actions-list] [data-action-row='Greet']").waitFor(T);
			await alex.locator("[data-sidebar-more]").click();
			const item = alex.locator("[data-more-item='actions']");
			await item.waitFor(T);
			expect(await item.getAttribute("data-current")).toBe("");
			await item.click();
			await alex.waitForURL((url) => url.pathname.endsWith("/actions"), T);
			await alex.locator("[data-view='actions'] [data-actions-list] [data-action-row='Greet']").waitFor(T);
		}),
	);

	test(
		"the Actions page lists the action with its kind line, trigger and Script only badge",
		journey("actions-list", () => [alex], async () => {
			const listed = alex.locator("[data-view='actions'] [data-actions-list] [data-action-row='Greet']");
			await listed.waitFor(T);
			expect(await listed.innerText()).toContain("Action · 1 step · Says hello to someone.");
			expect(await listed.locator("[data-action-badge='script']").count()).toBe(1);
			expect(await listed.locator("[data-action-trigger]").innerText()).toContain("form");
			// ⋯ opens the row's menu; Escape closes it.
			await listed.hover();
			await listed.locator("[data-action-more] button").click();
			await alex.locator("[data-action-menu='greet'] [data-action-menu-item='duplicate']").waitFor(T);
			await alex.keyboard.press("Escape");
		}),
	);

	test(
		"the form runs the action with its inputs and opens the run, which succeeds",
		journey("actions-form-run", () => [alex], async () => {
			await alex.locator("[data-action-row='Greet'] [data-action-title]").click();
			const form = alex.locator("[data-view='action'] [data-action-form]");
			await form.waitFor(T);
			await form.locator("[data-action-field='who'] input").fill("Ada");
			await form.locator("[data-action-run]").click();
			await alex.waitForURL(/\/actions\/greet\/runs\/[^/]+$/, T);
			const view = alex.locator("[data-view='action-run']");
			await view.waitFor(T);
			await alex.locator("[data-view='action-run'][data-run-status='succeeded']").waitFor({ timeout: 90_000 });
			await view.locator("[data-run-step='1'][data-run-step-state='passed']").waitFor(T);
			await view.locator("[data-run-log='hello'] pre").waitFor(T);
			expect(await view.locator("[data-run-log='hello'] pre").innerText()).toContain("hello Ada");
		}),
	);

	test(
		"the page is the Actions mod's view: with the mod off it says so and the API answers 404; on again, both are back",
		journey("actions-feature-off", () => [alex], async () => {
			const turn = (enabled: boolean) => e2e.api("alex", `/v1/workspaces/${ws}/mods/actions/enabled`, { method: "PUT", json: { scope: "org", enabled } });
			await alex.goto(alex.url().replace(/\/actions\/.*$/, "/actions"));
			await alex.locator("[data-page-view='actions/page'] [data-view='actions'] [data-action-row='Greet']").waitFor(T);
			await turn(false);
			try {
				// The mods load again on `mods.changed`: the page goes without a reload.
				await alex.locator("[data-feature-off='actions']").waitFor(T);
				expect(await alex.locator("[data-view='actions']").count()).toBe(0);
				await expect(e2e.api("alex", `/v1/workspaces/${ws}/actions`)).rejects.toThrow(/404/);
			} finally {
				await turn(true);
			}
			await alex.locator("[data-page-view='actions/page'] [data-view='actions'] [data-action-row='Greet']").waitFor(T);
			expect((await e2e.api<{ actions: unknown[] }>("alex", `/v1/workspaces/${ws}/actions`)).actions.length).toBeGreaterThan(0);
		}),
	);
});
