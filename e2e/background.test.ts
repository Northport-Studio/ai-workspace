import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, openCanvas, showProjects } from "./helpers.ts";

/**
 * Background work: the agent ends its turn with commands still running in the project's container. The project
 * reads "Working in background" (its row and its header, with the command), the chat lists each command with a
 * Stop button, and once the last one ends the agent resumes by itself and the project moves on to Done.
 */
let e2e: E2E;
let alex: Page;
let workspaceId: string;

beforeAll(async () => {
	e2e = await startE2E();
	workspaceId = e2e.seeded.workspace!.id;
	alex = await openCanvas(e2e, "alex");
	// The projects panel starts as a rail on the board: its rows are what this journey reads.
	await showProjects(alex);
}, 120_000);
afterAll(() => e2e?.stop());

const T = { timeout: 30_000 };

describe("background work", () => {
	test(
		"the project reads Working in background with the command, Stop ends one process, and after the resume it is Done",
		journey("background", () => [alex], async () => {
			const made = await e2e.api<{ id: string; slug: string }>("alex", `/v1/workspaces/${workspaceId}/containers`, {
				json: { title: "Slow suite", flow: "direct", instructions: "Slow suite\n@@todo Start the suite\n@@step 1\n@@bg sleep 6.5\n@@bg sleep 90.5\n@@say The suite runs in the background.", blockIds: [], repos: [] },
			});
			const row = alex.locator(`[data-sidebar='left'] [data-container-row='${made.slug}']`);
			await row.and(alex.locator("[data-agent='background']")).waitFor(T);
			expect(await row.locator("[data-status-label]").innerText()).toBe("Working in background");
			await until("the caption names the command", () => row.locator("[data-progress-caption]").innerText(), (text) => /In background: .*sleep 6\.5.*\+1 more/.test(text));

			await row.locator("button").first().click();
			const pill = alex.locator("[data-view='container'] [data-status-pill='background']");
			await pill.waitFor(T);
			expect(await pill.innerText()).toBe("Working in background");

			// The chat lists both commands with how long they run; Stop ends only the one it is on.
			const list = alex.locator("[data-sidebar='right'] [data-chat-background='running']");
			await list.locator("[data-background-process]").nth(1).waitFor(T);
			const slow = list.locator("[data-background-process]").filter({ hasText: "sleep 90.5" });
			expect(await slow.locator("[data-background-duration]").innerText()).toMatch(/^Running \d+ s$/);
			await slow.locator("[data-background-stop]").click();
			await alex.locator("[data-sidebar='right'] [data-background-state='stopped']").filter({ hasText: "sleep 90.5" }).waitFor(T);
			expect(await alex.locator("[data-sidebar='right'] [data-background-process]").filter({ hasText: "sleep 6.5" }).getAttribute("data-background-state")).toBe("running");

			// The other one exits by itself: the agent picks the result up, and only then is the project done.
			await until("the row says Done", () => row.locator("[data-status-label]").innerText(), (text) => text === "Done", 60_000);
			await alex.locator("[data-sidebar='right'] [data-chat-message='system']").filter({ hasText: "The background work ended" }).waitFor(T);
			expect(await alex.locator("[data-sidebar='right'] [data-chat-background]").count()).toBe(0);
		}),
		180_000,
	);
});
