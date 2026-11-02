import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, openCanvas, showProjects } from "./helpers.ts";

/**
 * A test run's progress: the agent starts a (fake) test run through `yard run` and leaves it running. The project's
 * status line and the chat's list count its tests as they finish, the first failure shows by name while the run still
 * goes, and the run keeps its result when it ends, until the agent's reply reports it. Nothing about the run is set up in Yard: the tool is recognised
 * from what it prints (TAP here), and the repository has no test config.
 */
let e2e: E2E;
let alex: Page;
let workspaceId: string;

const YARD = join(import.meta.dir, "..", "docker", "box", "yard.ts");
/** Four tests, a few seconds apart, the second failing: slow enough to be seen at each count. */
const SUITE = ['echo "TAP version 13"', 'echo "1..4"', "sleep 4", 'echo "ok 1 - signs in"', "sleep 4", 'echo "not ok 2 - pays by card"', "sleep 4", 'echo "ok 3 - signs out"', "sleep 3", 'echo "ok 4 - exports a list"', "exit 1"].join("\n");

beforeAll(async () => {
	e2e = await startE2E();
	workspaceId = e2e.seeded.workspace!.id;
	alex = await openCanvas(e2e, "alex");
	await showProjects(alex);
}, 120_000);
afterAll(() => e2e?.stop());

const T = { timeout: 30_000 };

describe("test progress", () => {
	test(
		"a test run through yard run counts up in the status line and the chat, names its failure while it runs, and keeps its result",
		journey("test-progress", () => [alex], async () => {
			const made = await e2e.api<{ id: string; slug: string }>("alex", `/v1/workspaces/${workspaceId}/containers`, {
				json: { title: "Checkout suite", flow: "direct", instructions: `Checkout suite\n@@todo Run the suite\n@@write e2e.sh\n${SUITE}\n@@end\n@@step 1\n@@bg bun ${YARD} run -- sh e2e.sh\n@@say The suite runs in the background.`, blockIds: [], repos: [] },
			});
			await showProjects(alex);
			const row = alex.locator(`[data-view='projects'] [data-container-row='${made.slug}']`);
			await row.and(alex.locator("[data-agent='background']")).waitFor(T);
			// The row names the run with its counts and its total, not the command and its minutes.
			await until("the row counts the run", () => row.locator("[data-progress-caption]").innerText(), (text) => /^e2e\.sh: \d of 4, /.test(text));

			await row.locator("button").first().click();
			const bar = alex.locator("[data-spec-actions] [data-working-bar='ready'][data-working-agent='background']");
			await bar.waitFor(T);
			const list = alex.locator("[data-sidebar='right'] [data-chat-background='running']");
			const run = list.locator("[data-background-process][data-test-run='running']");
			await run.waitFor(T);
			expect(await run.getAttribute("data-test-source")).toBe("output");
			expect(await run.locator("[data-background-command]").innerText()).toBe("sh e2e.sh");

			// The first failure: the counts change, the failure is listed by name while the run still goes, and the line says "failed".
			await until("the chat's row counts the failure", () => run.locator("[data-test-counts]").innerText(), (text) => /^[23] of 4, 1 failed, \d+ s$/.test(text));
			expect(Number(await run.locator("[data-test-bar]").getAttribute("aria-valuemax"))).toBe(4);
			const toggle = run.locator("[data-test-failures-toggle]");
			await toggle.focus();
			await alex.keyboard.press("Enter");
			expect(await run.locator("[data-test-failure]").allInnerTexts()).toEqual(["pays by card"]);
			await until("the status line says how many failed", () => bar.innerText(), (text) => /e2e\.sh: [23] of 4, 1 failed/.test(text));
			await bar.locator("[data-working-failing]").waitFor(T);
			// Stop is where it always was.
			await run.locator("[data-background-stop]").waitFor(T);

			// The run ends: the agent picks its result up, and the list keeps how it went.
			const ended = alex.locator("[data-sidebar='right'] [data-chat-tests='ended'] [data-test-run='failed']");
			await ended.waitFor({ timeout: 60_000 });
			expect(await ended.locator("[data-test-counts]").innerText()).toMatch(/^1 of 4 failed in \d+ s$/);
			await until("the project carries the result", () => e2e.api<{ testRuns: { state: string; passed: number; failed: number; total: number | null; tool: string | null }[] }>("alex", `/v1/containers/${made.id}`), (c) => c.testRuns[0]?.state === "failed");
			const kept = (await e2e.api<{ testRuns: { passed: number; failed: number; total: number | null; tool: string | null; exitCode: number | null }[] }>("alex", `/v1/containers/${made.id}`)).testRuns[0]!;
			expect(kept).toMatchObject({ passed: 3, failed: 1, total: 4, tool: "tap", exitCode: 1 });
			// The agent picks the result up and replies: nothing is working any more, and the list leaves the bottom of the
			// chat, where it would cover the feed for good.
			await until("the agent has finished", () => alex.locator("[data-view='container'] [data-working-bar]").count(), (n) => n === 0, 60_000);
			await alex.locator("[data-sidebar='right'] [data-chat-tests]").waitFor({ state: "detached", ...T });
		}),
		180_000,
	);
});
