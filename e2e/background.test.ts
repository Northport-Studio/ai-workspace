import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, openCanvas, setRole, showProjects } from "./helpers.ts";

/**
 * Background work: the agent ends its turn with commands still running in the project's container. The project
 * reads "Working in background" (its row, its header and its spec's working bar, with the command), the chat lists each command with a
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

			// Its spec says the same: the agent is still at work, with Stop, and nothing offers to resume or give up.
			await alex.locator("[data-view-tab='spec']").click();
			const pane = alex.locator("[data-spec-pane]");
			const bar = pane.locator("[data-working-bar='ready'][data-working-agent='background']");
			await bar.waitFor(T);
			expect(await bar.innerText()).toMatch(/In background: .*sleep 6\.5/);
			await bar.getByRole("button", { name: "Stop" }).waitFor(T);
			expect(await pane.locator("[data-spec-stopped]").count()).toBe(0);
			for (const name of ["Resume", "Back to draft", "Mark done"]) expect(await pane.getByRole("button", { name }).count()).toBe(0);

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
			await pane.locator("[data-done-bar]").waitFor(T);
			expect(await pane.locator("[data-working-bar]").count()).toBe(0);
		}),
		180_000,
	);

	test(
		"Stop in the spec ends the work left running, and the project is back to draft",
		journey("background", () => [alex], async () => {
			const made = await e2e.api<{ id: string; slug: string }>("alex", `/v1/workspaces/${workspaceId}/containers`, {
				json: { title: "Long suite", flow: "direct", instructions: "Long suite\n@@todo Start the suite\n@@todo Read the result\n@@step 1\n@@bg sleep 90.5\n@@say The suite runs in the background.", blockIds: [], repos: [] },
			});
			const row = alex.locator(`[data-sidebar='left'] [data-container-row='${made.slug}']`);
			await row.and(alex.locator("[data-agent='background']")).waitFor(T);
			await row.locator("button").first().click();
			await alex.locator("[data-view='container'] [data-status-pill='background']").waitFor(T);
			// The header has no step to offer while the work runs.
			expect(await alex.locator("[data-project-next]").count()).toBe(0);
			await alex.locator("[data-view-tab='spec']").click();
			const pane = alex.locator("[data-spec-pane]");
			const bar = pane.locator("[data-working-bar='ready'][data-working-agent='background']");
			await bar.waitFor(T);
			// No turn of the agent runs: no step of its plan spins.
			await pane.locator("[data-plan-step]").first().waitFor(T);
			expect(await pane.locator("[data-plan-step='running']").count()).toBe(0);

			await bar.getByRole("button", { name: "Stop" }).click();
			await alex.waitForSelector("[data-view='container'][data-container-status='draft']", T);
			await until("nothing is left running", () => e2e.api<{ agentState: string; background: { state: string }[] }>("alex", `/v1/containers/${made.id}`), (c) => c.agentState === "idle" && c.background.every((p) => p.state !== "running"));
			expect(await pane.locator("[data-working-bar]").count()).toBe(0);
		}),
		90_000,
	);

	test(
		"a done project with work left running reads as working, not done, also for a viewer, and the caption's time moves on",
		journey("background", () => [alex], async () => {
			const made = await e2e.api<{ id: string; slug: string; chatId: string }>("alex", `/v1/workspaces/${workspaceId}/containers`, {
				json: { title: "Done suite", flow: "direct", instructions: "Done suite\n@@say Nothing to do.", blockIds: [], repos: [] },
			});
			const state = () => e2e.api<{ status: string; agentState: string; chatId: string }>("alex", `/v1/containers/${made.id}`);
			const done = await until("the project is done", state, (c) => c.status === "done" && c.agentState === "idle", 60_000);
			await e2e.api("alex", `/v1/chats/${done.chatId}/messages`, { json: { text: "@@bg sleep 90.5\n@@say It runs in the background.", provider: "fake" } });
			await until("the done project is in the background", state, (c) => c.status === "done" && c.agentState === "background");

			// Timers started from here on are the test's, so the test can move it.
			await alex.clock.install();
			await alex.locator(`[data-sidebar='left'] [data-container-row='${made.slug}'] button`).first().click();
			await alex.locator("[data-view='container'] [data-status-pill='background']").waitFor(T);
			// Nothing is closed, pushed or reviewed while files change.
			expect(await alex.locator("[data-project-next]").count()).toBe(0);
			await alex.locator("[data-view-tab='spec']").click();
			const pane = alex.locator("[data-spec-pane]");
			const bar = pane.locator("[data-working-bar='done'][data-working-agent='background']");
			await bar.waitFor(T);
			expect(await bar.innerText()).toMatch(/In background: .*sleep 90\.5, <1 min/);
			await bar.getByRole("button", { name: "Stop" }).waitFor(T);
			expect(await pane.locator("[data-done-bar]").count()).toBe(0);
			for (const name of ["Continue working", "Close project", "Push branch"]) expect(await pane.getByRole("button", { name }).count()).toBe(0);

			// No server event says a minute has passed: the pane counts by itself.
			await alex.clock.fastForward("03:00");
			await until("the caption's time moved on", () => bar.innerText(), (text) => /sleep 90\.5, [3-9] min/.test(text));

			// A viewer has nothing to press, and reads the same line.
			await setRole(e2e, "hannah", "viewer");
			const hannah = await e2e.open("hannah", `/:org/w/:workspace/c/${made.slug}?tab=spec`);
			try {
				const line = hannah.locator("[data-spec-pane] [data-working-line='background']");
				await line.waitFor(T);
				expect(await line.innerText()).toMatch(/Agent working: In background: .*sleep 90\.5/);
				expect(await hannah.locator("[data-spec-pane]").getByRole("button", { name: "Stop" }).count()).toBe(0);
				expect(await hannah.locator("[data-spec-pane] [data-done-bar]").count()).toBe(0);
			} finally {
				await hannah.close();
				await setRole(e2e, "hannah", "editor");
			}

			await e2e.api("alex", `/v1/containers/${made.id}/stop`, { method: "POST" });
			await until("the work is stopped and the project is done again", state, (c) => c.status === "done" && c.agentState === "idle");
		}),
		120_000,
	);
});
