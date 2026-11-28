import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, openCanvas, setRole, showProjects } from "./helpers.ts";

/**
 * Background work: the agent ends its turn with commands still running in the project's container. The project
 * reads "Working in background" (its row on the Projects page, its header and its page's working bar, with the command), the chat lists each command with a
 * Stop button, and once the last one ends the agent resumes by itself and the project moves on to Done. A project stopped
 * back to draft follows its agent too: Working while a turn runs in it, Draft when none does.
 */
let e2e: E2E;
let alex: Page;
let workspaceId: string;

beforeAll(async () => {
	e2e = await startE2E();
	workspaceId = e2e.seeded.workspace!.id;
	alex = await openCanvas(e2e, "alex");
	// Projects are listed on the Projects page: its rows are what this journey reads first.
	await showProjects(alex);
}, 120_000);
afterAll(() => e2e?.stop());

const T = { timeout: 30_000 };
/** A project's row on the Projects page. */
const rowOf = (page: Page, slug: string) => page.locator(`[data-view='projects'] [data-container-row='${slug}']`);

describe("background work", () => {
	test(
		"the project reads Working in background with the command, Stop ends one process, and after the resume it is Done",
		journey("background", () => [alex], async () => {
			const made = await e2e.api<{ id: string; slug: string }>("alex", `/v1/workspaces/${workspaceId}/containers`, {
				json: { title: "Slow suite", flow: "direct", instructions: "Slow suite\n@@todo Start the suite\n@@step 1\n@@bg sleep 6.5\n@@bg sleep 90.5\n@@say The suite runs in the background.", blockIds: [], repos: [] },
			});
			await showProjects(alex);
			const row = rowOf(alex, made.slug);
			await row.and(alex.locator("[data-agent='background']")).waitFor(T);
			expect(await row.locator("[data-status-label]").innerText()).toBe("Working in background");
			await until("the caption names the command", () => row.locator("[data-progress-caption]").innerText(), (text) => /In background: .*sleep 6\.5.*\+1 more/.test(text));

			await row.locator("button").first().click();
			const pill = alex.locator("[data-project-header] [data-status-pill='background']");
			await pill.waitFor(T);
			expect(await pill.innerText()).toBe("Working in background");

			// The strip under the stage line says the same: the agent is still at work, with Stop, and nothing offers to resume or give up.
			const pane = alex.locator("[data-spec-actions]");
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
			// The row is on the Projects page, which this page left: a second page reads it.
			const projects = await e2e.open("alex", "/:org/w/:workspace/projects");
			try {
				await until("the row says Ready to review", () => rowOf(projects, made.slug).locator("[data-status-label]").innerText(), (text) => text === "Ready to review", 60_000);
			} finally {
				await projects.close();
			}
			await alex.locator("[data-sidebar='right'] [data-chat-message='system']").filter({ hasText: "The background work ended" }).waitFor(T);
			expect(await alex.locator("[data-sidebar='right'] [data-chat-background]").count()).toBe(0);
			// What a done project offers is in the strip under the stage line.
			await alex.locator("[data-spec-actions] [data-done-bar]").waitFor(T);
			expect(await alex.locator("[data-view='container'] [data-working-bar]").count()).toBe(0);
		}),
		180_000,
	);

	test(
		"a dev server the agent leaves running is not waited for: the project is Done and the chat lists it as serving",
		journey("background", () => [alex], async () => {
			const port = 20_000 + Math.floor(Math.random() * 20_000);
			const made = await e2e.api<{ id: string; slug: string }>("alex", `/v1/workspaces/${workspaceId}/containers`, {
				json: { title: "Dev server", flow: "direct", instructions: `Dev server\n@@bg python3 -m http.server ${port} --bind 127.0.0.1\n@@sleep 1500\n@@say The server is up.`, blockIds: [], repos: [] },
			});
			const state = () => e2e.api<{ status: string; agentState: string; background: { command: string; state: string; ports?: number[] }[] }>("alex", `/v1/containers/${made.id}`);
			const done = await until("the project is done with its server still running", state, (c) => c.status === "done" && c.agentState === "idle" && c.background.some((p) => p.state === "running" && p.ports?.includes(port)), 60_000);
			expect(done.background.filter((p) => p.state === "running").map((p) => p.command)).toEqual([expect.stringContaining(`http.server ${port}`)]);

			await showProjects(alex);
			const row = rowOf(alex, made.slug);
			await until("the row says Ready to review", () => row.locator("[data-status-label]").innerText(), (text) => text === "Ready to review");
			await row.locator("button").first().click();
			const list = alex.locator("[data-sidebar='right'] [data-chat-background='serving']");
			await list.filter({ hasText: "Serving in the box (1)" }).waitFor(T);
			expect(await list.innerText()).toContain("The agent does not wait for them.");

			// Stopping it wakes nobody: the chat has nothing left to show, and no turn picks anything up.
			await list.locator("[data-background-stop]").click();
			await until("the server is gone", state, (c) => c.background.every((p) => p.state !== "running"));
			await until("the list is gone", () => alex.locator("[data-sidebar='right'] [data-chat-background]").count(), (n) => n === 0);
			expect(await alex.locator("[data-sidebar='right'] [data-chat-message='system']").filter({ hasText: "The background work ended" }).count()).toBe(0);
			expect((await state()).agentState).toBe("idle");
		}),
		120_000,
	);

	test(
		"Stop in the spec ends the work left running, and the project is back to draft",
		journey("background", () => [alex], async () => {
			const made = await e2e.api<{ id: string; slug: string }>("alex", `/v1/workspaces/${workspaceId}/containers`, {
				json: { title: "Long suite", flow: "direct", instructions: "Long suite\n@@todo Start the suite\n@@todo Read the result\n@@step 1\n@@bg sleep 90.5\n@@say The suite runs in the background.", blockIds: [], repos: [] },
			});
			await showProjects(alex);
			const row = rowOf(alex, made.slug);
			await row.and(alex.locator("[data-agent='background']")).waitFor(T);
			await row.locator("button").first().click();
			await alex.locator("[data-project-header] [data-status-pill='background']").waitFor(T);
			// The header never has a step of its own: what can be done is in the strip under the stage line.
			expect(await alex.locator("[data-project-header]").getByRole("button", { name: /Resume|Start work|Review changes/ }).count()).toBe(0);
			const pane = alex.locator("[data-spec-actions]");
			const bar = pane.locator("[data-working-bar='ready'][data-working-agent='background']");
			await bar.waitFor(T);
			// No turn of the agent runs: the footer names the work left running, not a step of the plan.
			expect(await bar.innerText()).toMatch(/In background: .*sleep 90\.5/);

			await bar.getByRole("button", { name: "Stop" }).click();
			await alex.waitForSelector("[data-view='container'][data-container-status='draft']", T);
			await until("nothing is left running", () => e2e.api<{ agentState: string; background: { state: string }[] }>("alex", `/v1/containers/${made.id}`), (c) => c.agentState === "idle" && c.background.every((p) => p.state !== "running"));
			expect(await alex.locator("[data-view='container'] [data-working-bar]").count()).toBe(0);
		}),
		90_000,
	);

	test(
		"a project stopped back to draft reads Working while its agent runs again, is listed under Running, and Stop ends that turn",
		journey("background", () => [alex], async () => {
			const made = await e2e.api<{ id: string; slug: string }>("alex", `/v1/workspaces/${workspaceId}/containers`, {
				json: { title: "Stopped suite", flow: "direct", instructions: "Stopped suite\n@@todo Start the suite\n@@todo Read the result\n@@step 1\n@@bg sleep 90.5\n@@say The suite runs in the background.", blockIds: [], repos: [] },
			});
			const state = () => e2e.api<{ status: string; agentState: string; chatId: string }>("alex", `/v1/containers/${made.id}`);
			await until("the project works in the background", state, (c) => c.status === "ready" && c.agentState === "background");
			await e2e.api("alex", `/v1/containers/${made.id}/stop`, { method: "POST" });
			const draft = await until("the project is back to draft", state, (c) => c.status === "draft" && c.agentState === "idle");
			await showProjects(alex);
			const row = rowOf(alex, made.slug);
			await alex.locator(`[data-view='projects'] [data-project-group='drafts'] [data-container-row='${made.slug}']`).waitFor(T);
			expect(await row.locator("[data-status-label]").innerText()).toBe("Draft");

			// A message in the draft is a chat turn: the stage stays Draft, what the project reads follows the agent.
			await e2e.api("alex", `/v1/chats/${draft.chatId}/messages`, { json: { text: "@@sleep 60000\n@@say Back at it.", provider: "fake" } });
			await until("the agent runs in the draft", state, (c) => c.status === "draft" && c.agentState === "running");
			await alex.locator(`[data-view='projects'] [data-project-group='running'] [data-container-row='${made.slug}']`).waitFor(T);
			expect(await row.locator("[data-status-label]").innerText()).toBe("Working");

			await row.locator("button").first().click();
			await alex.locator("body:has([data-view='container'][data-container-status='draft']) [data-project-header] [data-status-pill='working']").waitFor(T);
			// A started project's next step is in the strip under the stage line.
			const pane = alex.locator("[data-spec-actions]");
			const bar = pane.locator("[data-working-bar='draft'][data-working-agent='running']");
			await bar.waitFor(T);
			// Nothing is started or discarded under a running agent.
			for (const name of ["Start work", "Discard"]) expect(await pane.getByRole("button", { name }).count()).toBe(0);

			await bar.getByRole("button", { name: "Stop" }).click();
			await until("the turn is stopped and the project is a draft again", state, (c) => c.status === "draft" && c.agentState === "idle");
			await alex.locator("[data-project-header] [data-status-pill='draft']").waitFor(T);
			await pane.getByRole("button", { name: "Start work" }).waitFor(T);
			expect(await pane.locator("[data-working-bar]").count()).toBe(0);
		}),
		120_000,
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

			await showProjects(alex);
			// Timers started from here on are the test's, so the test can move it.
			await alex.clock.install();
			await rowOf(alex, made.slug).locator("button").first().click();
			await alex.locator("[data-project-header] [data-status-pill='background']").waitFor(T);
			// Nothing is closed, pushed or reviewed while files change. A done project's bar is in the strip under the stage line.
			const pane = alex.locator("[data-spec-actions]");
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
			const hannah = await e2e.open("hannah", `/:org/w/:workspace/c/${made.slug}`);
			try {
				const line = hannah.locator("[data-spec-actions] [data-working-line='background']");
				await line.waitFor(T);
				expect(await line.innerText()).toMatch(/Agent working: In background: .*sleep 90\.5/);
				expect(await hannah.locator("[data-spec-actions]").getByRole("button", { name: "Stop" }).count()).toBe(0);
				expect(await hannah.locator("[data-view='container'] [data-done-bar]").count()).toBe(0);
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
