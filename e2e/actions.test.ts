import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E } from "./harness.ts";
import { journey, WIDE } from "./helpers.ts";

/**
 * Actions: the workspace's repeatable work. The sidebar has "Actions" under Overview with how many there are, and it
 * unfolds to list them; the Actions page lists an action made through the API with its kind line and its badge; an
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
		"the sidebar has Actions under Overview with its count, and it unfolds to list the actions",
		journey("actions-sidebar", () => [alex], async () => {
			alex = await e2e.open("alex", "/:org/w/:workspace/actions", WIDE, { docs: true });
			const row = alex.locator("[data-nav-doc='actions']");
			await row.waitFor(T);
			expect((await row.locator("[data-nav-doc-count]").innerText()).trim()).toBe("1");
			// On its page the row is unfolded: the action is a row under it, linking to its page.
			const child = alex.locator("[data-nav-children='actions'] a", { hasText: "Greet" });
			await child.waitFor(T);
			expect(await child.getAttribute("href")).toBe(e2e.path("/:org/w/:workspace/actions/greet"));
			// Pressing the row on its own page folds the list, and again unfolds it.
			await row.locator("a").first().click();
			await alex.locator("[data-nav-children='actions']").waitFor({ state: "detached", ...T });
			await row.locator("a").first().click();
			await child.waitFor(T);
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
});
