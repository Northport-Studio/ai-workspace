import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { gotoProject, journey, keepShot } from "./helpers.ts";

/**
 * Workspace settings → Agents, as round 38 lays it out: Ask before (what agents stop and ask about on every project,
 * saved as it changes; Merging to main offered back once removed) and Who reviews (an agent that reads each changed diff
 * before you do). Once a reviewer is picked, a turn of the project's agent that changes a file is reviewed: the Changes
 * tab says so and shows the reviewer's comment under the changed line.
 */
let e2e: E2E;
let alex: Page;
const T = { timeout: 20_000 };
const pages = () => [alex];

type Settings = { settings: { askBefore: { kind: string; label: string }[]; reviewerAgentId: string | null } };
const settings = () => e2e.api<Settings>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/crew`);
const project = () => e2e.seeded.container!;

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
}, 180_000);
afterAll(() => e2e?.stop());

describe("ask before and who reviews", () => {
	test(
		"Ask before starts with deleting data, new secrets and merging to main; a chip is removed, one added, merging offered back",
		journey("ask-before", pages, async () => {
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}?settings=agents`, { waitUntil: "domcontentloaded" });
			const list = alex.locator("[data-ask-before]");
			await list.locator("[data-goal-ask]").first().waitFor(T);
			expect(await list.locator("[data-goal-ask]").allInnerTexts()).toEqual(["Deleting data", "New secrets", "Merging to main"]);
			// The rows of round 38, in order, with where agent pages go after Who reviews.
			const titles = await alex.locator("[data-settings-panel='agents'] h3, [data-settings-panel='agents'] [data-section-title]").allInnerTexts();
			expect(titles.slice(0, 5).map((t) => t.trim())).toEqual(["Who builds", "Who reviews", "Pages agents make", "Accounts", "Ask before"]);

			await list.getByRole("button", { name: "Remove New secrets" }).click();
			await until("New secrets is off the list", settings, (r) => !r.settings.askBefore.some((a) => a.kind === "secrets"));
			await list.locator("[data-goal-ask-add]").click();
			await list.locator("[data-goal-ask-input]").fill("Sending email to customers");
			await alex.keyboard.press("Enter");
			await until("the custom one is saved", settings, (r) => r.settings.askBefore.some((a) => a.kind === "custom" && a.label === "Sending email to customers"));

			// Without Merging to main a finished project could be merged without a person: it is offered back.
			await list.getByRole("button", { name: "Remove Merging to main" }).click();
			await until("merging is off", settings, (r) => !r.settings.askBefore.some((a) => a.kind === "merge"));
			await list.locator("[data-goal-ask-offer='merge']").click();
			await until("merging is back", settings, (r) => r.settings.askBefore.some((a) => a.kind === "merge"));
			await list.locator("[data-goal-ask-offer]").waitFor({ state: "detached", ...T });
			await alex.locator("[data-dialog='workspace-settings']").getByText("Changes save as you make them.").waitFor(T);
			await keepShot(alex, "ask-before");
		}),
	);

	test(
		"Who reviews: a turn that changes a file is read by the reviewer, whose comment shows under the line in Changes",
		journey("who-reviews", pages, async () => {
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}?settings=agents`, { waitUntil: "domcontentloaded" });
			// The scripted agent reviews: the account signed in for the journeys is its.
			const { agents } = await e2e.api<{ agents: { id: string; provider: string; name: string }[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/agents`);
			const name = agents.find((agent) => agent.provider === "fake")!.name;
			const picker = alex.locator("[data-reviewer-agent]").getByRole("combobox");
			await picker.waitFor(T);
			await picker.click();
			await alex.getByRole("option", { name }).click();
			await until("the reviewer is saved", settings, (r) => r.settings.reviewerAgentId !== null);
			await alex.keyboard.press("Escape");

			// A turn of the project's agent that adds a file and commits it.
			const chat = await e2e.api<{ chatId: string }>("alex", `/v1/containers/${project().id}`);
			await e2e.api("alex", `/v1/chats/${chat.chatId}/messages`, { json: { text: "Add the answer\n@@write atlas/answer.ts\nexport const answer = 42;\n@@end\n@@run cd atlas && git add -A && git commit -q -m answer" } });
			await until("the review", () => e2e.api<{ review: { state: string; comments: number } | null }>("alex", `/v1/containers/${project().id}`), (c) => c.review?.state === "done" || c.review?.state === "failed");
			expect((await e2e.api<{ review: { state: string; comments: number } }>("alex", `/v1/containers/${project().id}`)).review).toMatchObject({ state: "done", comments: 1 });

			await gotoProject(e2e, alex, project().slug, "?tab=changes");
			await alex.locator("[data-reviewer-status='done']").filter({ hasText: "left 1 comment" }).waitFor(T);
			const file = alex.locator("[data-worktree='atlas'] [data-git-diff] [data-file-path='answer.ts']");
			await file.waitFor(T);
			const head = file.locator("section > div").first();
			if ((await head.getByRole("button", { name: /^Unfold/ }).count()) > 0) await head.getByRole("button", { name: /^Unfold/ }).click();
			const thread = file.locator("[data-diff-thread]").filter({ hasText: "Check this line" });
			await thread.waitFor(T);
			expect(await thread.innerText()).toContain(name);
			await keepShot(alex, "who-reviews");
		}),
	);
});
