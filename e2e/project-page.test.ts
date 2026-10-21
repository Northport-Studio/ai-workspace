import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { openCanvasDoc } from "../apps/web/scripts/canvas-doc.ts";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { boardRequest, byId, gotoProject, journey, keepShot, openCanvas, openProjectSpec, closeProjectSpec, requestFromBoard, selectionOf, specTab, toast, TOP } from "./helpers.ts";

/**
 * A project's two pages, each with its chat as a fixed column at the right.
 *
 * The spec page (the spec is written or waits for its review): the request, the spec in its editor, the chat and
 * "Context N" as tabs of the column, Discard and "Start work" at the foot. A message in that chat changes the spec, and
 * the page shows the change as it is written.
 *
 * The project page (the work is started): the stage line, the next step, the tabs Overview, Plan, Changes, Files, Apps
 * and Context, the Overview's cards Spec, Progress, Changes and Git (App only once an app was started), and the agent's
 * chat with Stop and Steer while it works. A block added with "Add blocks" and a file attached with "Attach" are listed
 * on the Context tab, and the agent has both at its next turn. The chat's Attach › Blocks opens the block picker: it
 * lists the library's items and its whole things, shows a canvas as itself, where a dragged box picks blocks, and
 * adds what is picked.
 */
let e2e: E2E;
let alex: Page;
const T = { timeout: 20_000 };

interface Ctr {
	id: string;
	slug: string;
	title: string;
	status: string;
	flow: string;
	agentState: string;
	chatId: string;
	links: string[];
	attachments: { id: string; name: string; path: string; attachedBy: { name: string } | null }[];
	repos: { slug: string; branch: string; dirty: number; commits: number }[];
}
const ws = () => e2e.seeded.workspace!.id;
const containerOf = (id: string) => e2e.api<Ctr>("alex", `/v1/containers/${id}`);
const bySlug = (slug: string) => e2e.api<Ctr>("alex", `/v1/workspaces/${ws()}/containers/by-slug/${slug}`);
const view = () => alex.locator("[data-view='container']");
const card = (id: "spec" | "progress" | "app" | "context" | "changes" | "git") => alex.locator(`[data-view='container'] [data-project-panel] [data-project-card='${id}']`);
/** A tab of the started project's page. */
async function projectTab(id: "overview" | "plan" | "changes" | "files" | "apps" | "context") {
	await view().locator(`[data-project-tabs] [data-project-tab='${id}']`).click();
	await view().locator(`[data-project-panel='${id}']`).waitFor(T);
}
/** The project's chat: a column of the page, never a window over it. */
const chat = () => alex.locator("[data-chat-window][data-chat-pinned]");
const editor = () => alex.locator("[data-spec-page] [data-spec-pane] [data-spec-editor]");
/** Files of a project on the runner's disk, by a pattern under its directory. */
const filesOf = (slug: string, pattern: string) => [...new Glob(`**/${slug}/${pattern}`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })].filter((file) => !file.includes("/.archived/"));
const specOf = async (slug: string) => {
	const file = filesOf(slug, "spec.md")[0];
	return file ? Bun.file(file).text().catch(() => "") : "";
};
const agentSaid = async (chatId: string) => (await e2e.api<{ messages: { role: string; text: string }[] }>("alex", `/v1/chats/${chatId}`)).messages.filter((message) => message.role === "agent").map((message) => message.text);
async function say(text: string) {
	await chat().locator("textarea").fill(text);
	await chat().getByRole("button", { name: "Send", exact: true }).click();
}

beforeAll(async () => {
	e2e = await startE2E();
	alex = await openCanvas(e2e, "alex");
}, 120_000);
afterAll(() => e2e?.stop());

describe("the spec page", () => {
	const REQUEST = "Keyboard shortcuts for the asset grid. Cmd+A selects every visible asset.";
	let spec: Ctr;

	test(
		"a planned spec is one page: the request, the editable spec, the chat and Context N at the right, Discard and Start work",
		journey("spec-page", () => [alex], async () => {
			const { brief, thread } = e2e.seeded.blocks!;
			spec = await e2e.api<Ctr>("alex", `/v1/workspaces/${ws()}/containers`, { json: { title: "Keyboard shortcuts for the asset grid", instructions: REQUEST, blockIds: [brief, thread], repos: [{ repoId: e2e.seeded.repos!.atlas!.id, mode: "worktree" }] } });
			expect(spec.flow).toBe("spec");
			await until("the spec is planned", () => containerOf(spec.id), (c) => c.status === "draft" && c.agentState !== "running", 60_000);
			await gotoProject(e2e, alex, spec.slug);
			await alex.locator("[data-view='container'][data-project-form='spec'] [data-spec-page='draft']").waitFor(T);

			// The header: where the page is, that the spec waits for a review, and that what is typed is saved.
			const head = view().locator("[data-project-header]");
			expect(await head.locator("[data-project-crumb]").innerText()).toBe("Work");
			expect(await head.locator("[data-project-crumb]").getAttribute("href")).toMatch(/\/projects$/);
			expect(await head.locator("[data-project-title]").innerText()).toBe("Keyboard shortcuts for the asset grid");
			expect(await head.locator("[data-status-pill]").innerText()).toBe("Spec to review");
			await until("the header says the spec is saved", () => head.locator("[data-spec-saved]").innerText().catch(() => ""), (line) => /^Planned by the agent .+\. Saved\.$/.test(line.trim()));
			// No row of links to the views, and nothing to open: the spec is the page. The views are in the More menu.
			expect(await alex.locator("[data-project-links], [data-view='container'] [data-view-tab], [data-spec-opened], [data-spec-open], [data-spec-source], [data-project-cards], [data-project-stage]").count()).toBe(0);
			await head.getByRole("button", { name: "More", exact: true }).click();
			expect((await alex.getByRole("menu", { name: "Project menu" }).getByRole("menuitem").allInnerTexts()).slice(0, 4)).toEqual(["Files", "Git", "Apps", "Ports"]);
			await alex.keyboard.press("Escape");

			// The request it was planned from: whose, the text, and how much context it had.
			const request = view().locator("[data-spec-request]");
			expect(await request.innerText()).toContain("Your request");
			expect(await request.locator("[data-spec-request-text]").innerText()).toBe(REQUEST);
			await until("the request counts its context", () => request.locator("[data-spec-request-context]").innerText(), (text) => text.trim() === "2 in context");

			// The spec, in its editor: what is typed there is in the file the agent reads.
			await editor().locator(".paper-doc h1").filter({ hasText: "Keyboard shortcuts for the asset grid" }).waitFor(T);
			expect(await editor().locator(".ProseMirror").getAttribute("contenteditable")).toBe("true");
			expect(await editor().innerText()).toContain("Acceptance criteria");
			await editor().locator(".paper-doc h1").click();
			await alex.keyboard.press("End");
			await alex.keyboard.type(", typed here");
			await until("spec.md has what was typed", () => specOf(spec.slug), (text) => /^# Keyboard shortcuts for the asset grid, typed here$/m.test(text), 15_000);
			expect((await head.locator("[data-spec-saved]").innerText()).trim()).toMatch(/Saved\.$/);

			// At the right: the project's chat as a column that cannot be put away, with "Context N" as its second tab.
			await chat().waitFor(T);
			expect(await chat().getByRole("button", { name: "Minimise chat" }).count()).toBe(0);
			expect(await chat().locator("[data-sidebar='right']").getAttribute("data-chat-id")).toBe(spec.chatId);
			const tabs = chat().locator("[data-chat-pin-tabs] [data-chat-pin-tab]");
			expect((await tabs.allInnerTexts()).map((label) => label.trim())).toEqual(["Chat", "Context 2"]);
			expect(await chat().locator("[data-chat-pin-tab='chat']").getAttribute("aria-selected")).toBe("true");
			// The one composer names the place it writes in.
			expect(await chat().locator("textarea").getAttribute("placeholder")).toMatch(/^Message the .+ project…$/);
			// The Context tab: the two linked blocks with where they are from, what adds more, and the repository it will work in.
			await specTab(alex, "context");
			const context = chat().locator("[data-chat-pin-context] [data-project-section='context']");
			expect((await context.locator("[data-context-block]").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-context-block")))).sort()).toEqual([brief, thread].sort());
			expect(await context.locator(`[data-context-block='${brief}'] [data-project-row-sub]`).innerText()).toMatch(/^In /);
			expect(await context.locator(`[data-context-block='${brief}'] [data-context-unlink]`).getByRole("button", { name: /^Remove .+ from the context$/ }).count()).toBe(1);
			expect((await context.locator("[data-context-add]").innerText()).trim()).toBe("Add blocks");
			const worktrees = chat().locator("[data-chat-pin-context] [data-project-section='worktrees']");
			expect(await worktrees.locator("[data-worktree-row='atlas'] [data-project-row-sub]").innerText()).toContain(`ctr/${spec.slug}`);
			await specTab(alex, "chat");

			// The foot: what starting does, Discard, and the one primary button.
			const foot = view().locator("[data-spec-actions] [data-spec-foot]");
			expect((await foot.locator("[data-spec-foot-text]").innerText()).trim()).toBe("Nothing is built until you start. The agent then works in its own branch of atlas.");
			expect((await foot.getByRole("button").allInnerTexts()).map((label) => label.trim())).toEqual(["Discard", "Start work"]);
			// Discard asks first; nothing is lost by looking.
			await foot.getByRole("button", { name: "Discard", exact: true }).click();
			const confirm = alex.locator("[role='dialog']").filter({ hasText: `Delete project "${spec.title}"?` });
			await confirm.waitFor(T);
			await confirm.getByRole("button", { name: "Cancel" }).click();
			await confirm.waitFor({ state: "detached", ...T });
			expect((await containerOf(spec.id)).status).toBe("draft");
			await keepShot(alex, "impl-spec-page");
		}),
		120_000,
	);

	test(
		"a message in the spec's chat changes the spec, and the page shows the change without a reload",
		journey("spec-page-chat", () => [alex], async () => {
			const CRITERION = "Keyboard users can reach every bulk action";
			// A mark on this page load: it is gone after any reload.
			await alex.evaluate(() => ((window as unknown as { __sameLoad: boolean }).__sameLoad = true));
			const before = (await agentSaid(spec.chatId)).length;
			expect(await editor().innerText()).not.toContain(CRITERION);
			// The scripted agent does what a line that starts with `@@` says: here, what a real one would do with the sentence above it.
			// (Under a heading of its own: the planned spec ends with a bullet list the line would otherwise join.)
			await say(`Add a criterion for keyboard users.\n@@append spec.md\n@@append spec.md ## Keyboard\n@@append spec.md - [ ] ${CRITERION}`);
			await chat().locator("[data-chat-message='user']").filter({ hasText: "Add a criterion for keyboard users." }).waitFor(T);
			// The agent wrote the file; the editor on the page has the new criterion, as an unticked to-do.
			await until("spec.md has the criterion", () => specOf(spec.slug), (text) => text.includes(`- [ ] ${CRITERION}`), 30_000);
			await editor().locator("ul[data-type='taskList'] li").filter({ hasText: CRITERION }).waitFor(T);
			expect(await alex.evaluate(() => (window as unknown as { __sameLoad?: boolean }).__sameLoad === true)).toBe(true);
			// What was typed by hand before is still there: the message changed the spec, it did not replace the page's copy.
			expect(await editor().locator(".paper-doc h1").innerText()).toContain("typed here");
			await until("the agent answered in the chat", () => agentSaid(spec.chatId), (said) => said.length > before, 30_000);
			// Still a spec to review: a message changes the spec, it does not start the work.
			const after = await until("the turn ended", () => containerOf(spec.id), (c) => c.agentState !== "running", 30_000);
			expect(after.status).toBe("draft");
			expect(await view().getAttribute("data-project-form")).toBe("spec");
			expect(await view().locator("[data-spec-foot]").getByRole("button", { name: "Start work", exact: true }).isEnabled()).toBe(true);
		}),
		120_000,
	);
});

describe("the project page", () => {
	const ATTACHED = "notes-for-the-agent.txt";
	const NOTE = "The export must keep the column order.";
	let project: Ctr;

	test(
		"Start work in the board's work composer opens the project page: the stage line, the tabs, the Overview's cards Spec, Progress, Changes and Git, Context on its own tab, and the agent chat with Stop and Steer while it works",
		journey("project-page", () => [alex], async () => {
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`, { waitUntil: "domcontentloaded" });
			await alex.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced'] [data-bid]", T);
			const { brief } = e2e.seeded.blocks!;
			// The brief and the repository's block: the project gets a branch of every repository its context names.
			await byId(alex, brief).locator("[data-note-head]").click();
			await alex.locator(TOP).filter({ hasText: "northport/atlas" }).filter({ hasNotText: "support.northport.dev" }).first().click({ position: { x: 30, y: 10 }, modifiers: ["Shift"] });
			await until("two blocks selected", () => selectionOf(alex), (ids) => ids.length === 2);
			await boardRequest(alex).waitFor(T);
			await boardRequest(alex).waitFor({ timeout: 15_000 });
			expect(await boardRequest(alex).locator("[data-composer-chip]").count()).toBe(2);
			// The scripted agent's turn: a plan with its first step done, a file changed in the worktree, then long enough at work to look at the page.
			await requestFromBoard(alex, "work", ["Tidy the asset grid export.", "@@todo Read the request | Change the export | Check the columns", "@@step 1", "@@run cd atlas && echo changed > export-notes.md", "@@sleep 45000"].join("\n"));
			// Straight to the project's page: no dialog, and no spec to review first.
			await alex.waitForURL(/\/c\/[^/?]+$/, T);
			expect(await alex.locator("[data-dialog]").count()).toBe(0);
			project = await bySlug(new URL(alex.url()).pathname.split("/").pop()!);
			expect(project.flow).toBe("direct");
			await alex.locator("[data-view='container'][data-project-form='project'][data-container-status='ready'][data-container-agent='running']").waitFor({ timeout: 60_000 });
			expect(await alex.locator("[data-spec-page], [data-spec-foot]").count()).toBe(0);

			// The head: the name, one status, and how it started with the way back to where its blocks are.
			const head = view().locator("[data-project-header]");
			expect((await head.locator("[data-project-title]").innerText()).trim().length).toBeGreaterThan(0);
			expect(await head.locator("[data-status-pill]").count()).toBe(1);
			expect(await head.locator("[data-status-pill]").innerText()).toBe("Working");
			// (How it started is the next journey's.)
			expect(await head.locator("[data-project-started]").innerText()).toMatch(/^Started by Alex /);
			// No row of links: the views are the page's tabs, on Overview.
			expect(await head.locator("[data-project-links]").count()).toBe(0);
			expect(await view().locator("[data-project-tabs] [data-project-tab]").evaluateAll((links) => links.map((link) => link.getAttribute("data-project-tab")))).toEqual(["overview", "plan", "changes", "files", "apps", "context"]);
			expect(await view().locator("[data-project-tab='overview']").getAttribute("aria-current")).toBe("page");

			// The stage line: Spec, Work, Review, Merged, at Work.
			expect(await view().locator("[data-project-stage]").getAttribute("data-project-stage")).toBe("Work");
			expect((await view().locator("[data-project-stage]").innerText()).replace(/\s+/g, " ")).toMatch(/Spec.*Work.*Review.*Merged/);
			// What moves it on while the work is not done: the agent is working, with Stop.
			const next = view().locator("[data-project-next]");
			await next.locator("[data-working-bar='ready']").filter({ hasText: "Agent working" }).waitFor(T);
			expect(await next.getByRole("button", { name: "Stop", exact: true }).isEnabled()).toBe(true);

			// The Overview's cards, in their order: no App card, since the project started no app.
			await until("the cards", () => view().locator("[data-project-cards] [data-project-card]").evaluateAll((cards) => cards.map((card) => card.getAttribute("data-project-card"))), (ids) => ids.join() === "spec,progress,changes,git");
			expect(await card("app").count()).toBe(0);
			// Spec: what was asked, and the way to the whole of it.
			expect(await card("spec").locator("[data-spec-summary-goal]").innerText()).toContain("Tidy the asset grid export.");
			expect((await card("spec").locator("[data-spec-open]").innerText()).trim()).toBe("Open the spec");
			// Progress: the agent's plan, one step done, the next one in progress.
			await until("the plan's first step is done", () => card("progress").getAttribute("data-plan-steps"), (steps) => steps === "1/3", 30_000);
			expect(await card("progress").locator("[data-plan-row]").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-plan-row")))).toEqual(["done", "current", "later"]);
			// The agent's own to-do list is counted as tasks, here as on the project's row; one bar says what is done and what is in progress.
			expect((await card("progress").innerText()).replace(/\s+/g, " ")).toContain("1 of 3 tasks");
			expect((await card("progress").locator("[data-progress-legend]").innerText()).replace(/\s+/g, " ")).toBe("1 done, 33% 1 in progress, 33% 1 left");
			expect(await card("progress").locator("[data-plan-row='current']").innerText()).toContain("Change the export");
			// Changes: the file the agent changed in its worktree, and the way to all of them.
			await card("changes").locator("[data-changed-file='export-notes.md']").waitFor({ timeout: 30_000 });
			expect(await card("changes").locator("[data-changes-review]").getAttribute("href")).toContain("tab=changes");
			// Git: the branch, and the road to merged, which opens when the work is done.
			const branch = (await containerOf(project.id)).repos.find((repo) => repo.slug === "atlas")!.branch;
			expect(await card("git").locator("[data-git-branch]").innerText()).toBe(branch);
			// (The uncommitted file adds the Commit step once the worktree's numbers are in.)
			await until("the Git card's steps", () => card("git").locator("[data-git-ladder] [data-git-step]").evaluateAll((items) => items.map((item) => `${item.getAttribute("data-git-step")}:${item.getAttribute("data-step-state")}`).join()), (steps) => steps === "commit:later,push:later,pr:later,merge:later", 30_000);
			expect(await card("git").locator("[data-git-waits]").innerText()).toBe("These steps open when the work is done.");
			expect(await card("git").locator("[data-spec-actions]").count()).toBe(0);

			// The Context tab: the block it started from with where it is from, what adds more, and the worktree with its branch.
			await projectTab("context");
			await card("context").locator(`[data-context-block='${brief}']`).waitFor(T);
			expect(await card("context").locator(`[data-context-block='${brief}'] [data-project-row-sub]`).innerText()).toMatch(/^In /);
			expect((await card("context").locator("[data-context-add]").innerText()).trim()).toBe("Add blocks");
			expect((await card("context").locator("[data-context-attach]").innerText()).trim()).toBe("Attach");
			expect(await card("context").innerText()).toContain("The agent reads what you add at its next step.");
			const atlas = view().locator("[data-project-section='worktrees'] [data-worktree-row='atlas']");
			expect(await atlas.innerText()).toContain("northport/atlas");
			expect(await atlas.innerText()).toContain(branch);
			await projectTab("overview");

			// At the right: the agent's chat, a column that cannot be put away, saying what the agent is at, with Stop.
			await chat().locator(`[data-sidebar='right'][data-chat-id='${project.chatId}'][data-chat-status='running']`).waitFor(T);
			expect(await chat().getByRole("button", { name: "Minimise chat" }).count()).toBe(0);
			expect(await chat().locator("[data-chat-pin-tabs]").count()).toBe(0);
			// The band names the project's room; the switch offers the workspace's.
			expect((await chat().locator("[data-chat-kind]").innerText()).trim()).toBe("Project");
			expect((await chat().locator("[data-chat-scope]").innerText()).trim()).toBe(project.title);
			expect(await chat().locator("[data-chat-room='workspace']").count()).toBe(1);
			expect((await chat().locator("[data-chat-pin-status]").innerText()).trim()).toBe("Working");
			expect(await chat().locator("textarea").getAttribute("placeholder")).toBe(`Message the ${project.title} project…`);
			expect(await chat().getByRole("button", { name: "Stop", exact: true }).isEnabled()).toBe(true);
			// Steer is there once there is something to steer with, and pushes it into the running turn.
			expect(await chat().getByRole("button", { name: "Steer", exact: true }).count()).toBe(0);
			await chat().locator("textarea").fill("Keep the header row.");
			await chat().getByRole("button", { name: "Steer", exact: true }).click();
			await chat().locator("[data-chat-message='user']").filter({ hasText: "Keep the header row." }).waitFor(T);
			await keepShot(alex, "impl-project-page");

			// "Open the spec" opens it over the page as before, and it closes again.
			await openProjectSpec(alex);
			await alex.locator("[data-spec-opened='spec'] [data-spec-pane]").waitFor(T);
			await alex.waitForURL(/[?&]open=spec/, T);
			await closeProjectSpec(alex);
			expect((await containerOf(project.id)).agentState).toBe("running");
		}),
		180_000,
	);

	test(
		"the head says how the project started: by whom, from how many blocks in which place, with the way back to that place",
		journey("project-started", () => [alex], async () => {
			// "Started by <who> from N blocks in <place>, <when>.": the project was started from two blocks selected in the
			// workspace's docs.
			const started = view().locator("[data-project-header] [data-project-started]");
			const line = (await started.innerText()).replace(/\s+/g, " ");
			expect(line).toMatch(/^Started by Alex \S+ from 2 blocks in the docs, .+\./);
			expect((await started.locator("[data-spec-source]").innerText()).trim()).toBe("Open it");
		}),
		60_000,
	);

	test(
		"a block added with Add blocks and a file attached with Attach are listed on the Context tab, and the agent has both at its next turn",
		journey("project-context", () => [alex], async () => {
			const { thread } = e2e.seeded.blocks!;
			await projectTab("context");
			const context = card("context");
			expect(await context.locator(`[data-context-block='${thread}']`).count()).toBe(0);
			expect(await context.locator("[data-context-attachment]").count()).toBe(0);

			// Add blocks: the picker, with what the project already has marked.
			await context.locator("[data-context-add]").click();
			const picker = alex.locator("[data-dialog='context-picker']");
			await picker.waitFor(T);
			await picker.locator(`[data-pick-block='${e2e.seeded.blocks!.brief}'][data-linked]`).waitFor(T);
			await picker.locator(`[data-pick-block='${thread}']`).click();
			await picker.locator(`[data-pick-block='${thread}'][data-picked]`).waitFor(T);
			await keepShot(alex, "project-add-from-library");
			await picker.locator("[data-picker-confirm] button").click();
			await toast(alex, "Added 1 block to the project").waitFor(T);
			const added = context.locator(`[data-context-block='${thread}']`);
			await added.waitFor(T);
			expect(await added.locator("[data-project-row-title]").innerText()).toContain("Support thread #4471");
			expect(await added.locator("[data-project-row-sub]").innerText()).toMatch(/^In /);
			expect((await containerOf(project.id)).links).toContain(thread);

			// Attach: a file from the desktop becomes a row, and one of the project's files.
			expect(await context.locator("[data-context-attach]").isEnabled()).toBe(true);
			await alex.locator("[data-context-attach-input]").setInputFiles({ name: ATTACHED, mimeType: "text/plain", buffer: Buffer.from(`${NOTE}\n`) });
			await toast(alex, "Attached 1 file. The agent reads it at its next step.").waitFor(T);
			const file = context.locator("[data-context-attachment]");
			await file.waitFor(T);
			expect(await file.locator("[data-project-row-title]").innerText()).toBe(ATTACHED);
			expect(await file.locator("[data-project-row-sub]").innerText()).toMatch(/^Attached by Alex/);
			expect(await file.locator("[data-context-detach]").getByRole("button", { name: `Remove ${ATTACHED} from the context` }).count()).toBe(1);
			const attached = (await containerOf(project.id)).attachments;
			expect(attached.map((item) => item.name)).toEqual([ATTACHED]);
			const path = attached[0]!.path;
			expect(path).toMatch(/^\.yard\/attachments\//);
			await until("the file is in the project's directory", () => filesOf(project.slug, path).length, (n) => n === 1, 15_000);
			// Both survive a reload: they are the project's, not this page's.
			await alex.reload({ waitUntil: "domcontentloaded" });
			await card("context").locator(`[data-context-block='${thread}']`).waitFor(T);
			await card("context").locator("[data-context-attachment]").filter({ hasText: ATTACHED }).waitFor(T);

			// The turn that was running when they were added ends; the agent answered what was steered into it.
			await until("the turn ends", () => containerOf(project.id), (c) => c.agentState !== "running" && c.agentState !== "background", 90_000);
			await until("the agent answered the steered message", () => agentSaid(project.chatId), (said) => said.some((text) => text.includes("Steered: Keep the header row.")), 20_000);
			// Its next turn: it says which blocks it was given, and copies the attached file from where the project keeps it.
			const before = (await agentSaid(project.chatId)).length;
			await say(`What do you have?\n@@context\n@@run cp ${path} read-by-the-agent.txt`);
			const said = await until("the agent listed its context", () => agentSaid(project.chatId), (texts) => texts.length > before && texts.slice(before).some((text) => text.includes("Support thread #4471")), 60_000);
			expect(said.slice(before).join("\n")).toContain("Bulk select in the asset library");
			await until("the agent read the attached file", async () => {
				const copy = filesOf(project.slug, "read-by-the-agent.txt")[0];
				return copy ? Bun.file(copy).text().catch(() => "") : "";
			}, (text) => text.trim() === NOTE, 30_000);
			await chat().locator("[data-chat-message='agent']").filter({ hasText: "Support thread #4471" }).first().waitFor(T);

			// Removing the file takes its row away again.
			await card("context").locator("[data-context-attachment] [data-context-detach] button").click();
			await until("the attachment is gone", () => containerOf(project.id), (c) => c.attachments.length === 0, 15_000);
			await until("its row is gone", () => card("context").locator("[data-context-attachment]").count(), (n) => n === 0);
		}),
		240_000,
	);

	test(
		"the chat's attach menu links a block from a board to the project, shows it as a chip, and the next turn names it as newly added",
		journey("project-chat-add-context", () => [alex], async () => {
			await until("the turn ends", () => containerOf(project.id), (c) => c.agentState !== "running" && c.agentState !== "background", 90_000);
			// The paperclip is a menu in a project's chat: this device, a workspace file, a board's blocks, a repository.
			await chat().locator("[data-composer-attach]").click();
			const menu = alex.locator("[role='menu'][aria-label='Attach']");
			await menu.waitFor(T);
			// The same menu as every chat (this device, a workspace file, a screenshot where the browser can, a repository, the search), and this room's own row.
			expect((await menu.locator("[data-attach-from]").evaluateAll((els) => els.map((el) => el.getAttribute("data-attach-from")))).filter((id) => id !== "screenshot")).toEqual(["device", "workspace", "repository", "blocks"]);
			expect(await menu.locator("[data-attach-search]").count()).toBe(1);
			await keepShot(alex, "project-chat-attach-menu");
			await menu.locator("[data-attach-from='blocks']").click();
			const picker = alex.locator("[data-dialog='context-picker']");
			await picker.waitFor(T);
			const questions = picker.locator("[data-pick-block][aria-label^='Open questions']").first();
			await questions.waitFor(T);
			// The library is a list of its items, not the docs' old canvas.
			expect(await picker.locator("[data-picker-library='workspace']").count()).toBe(1);
			expect(await picker.locator("[data-mini-board]").count()).toBe(0);
			await keepShot(alex, "project-chat-add-blocks");
			const blockId = (await questions.getAttribute("data-pick-block"))!;
			await questions.click();
			await picker.locator("[data-picker-confirm] button").click();
			await toast(alex, "Added 1 block to the project").waitFor(T);
			await until("it is linked to the project", () => containerOf(project.id), (c) => c.links.includes(blockId));
			// A chip in the composer until the next message.
			const chip = chat().locator(`[data-composer-chip='${blockId}']`);
			await chip.waitFor(T);
			expect(await chip.innerText()).toContain("Open questions");
			const before = (await agentSaid(project.chatId)).length;
			await say("Look at what I added.\n@@context");
			const said = await until("the agent was told what is new", () => agentSaid(project.chatId), (texts) => texts.slice(before).some((text) => text.includes("Newly added to this project since the last message")), 60_000);
			expect(said.slice(before).join("\n")).toContain(`block “Open questions” (\`${blockId}\`)`);
			await until("the chip is gone once sent", () => chip.count(), (n) => n === 0);
		}),
		180_000,
	);

	test(
		"the chat's Attach › Blocks picks with a click and from a whole thing, says how many are picked where, Cancel changes nothing, and Add N blocks links them all",
		journey("project-chat-picker", () => [alex], async () => {
			const { brief } = e2e.seeded.blocks!;
			// Four notes in the workspace's own library: two research notes and two support threads, the threads pinned.
			const main = await openCanvasDoc({ apiUrl: e2e.apiUrl, origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, docId: `ws:${ws()}` });
			const research = [main.add({ type: "note", x: 80, y: 2400, title: "" }, "# Interview notes\n\nPeople want bulk actions.\n"), main.add({ type: "note", x: 480, y: 2400, title: "" }, "# Competitors\n\nTwo of three have it.\n")];
			const support = [main.add({ type: "note", x: 2400, y: 80, title: "" }, "# Thread 4502\n\nRead-only folders.\n"), main.add({ type: "note", x: 2400, y: 480, title: "" }, "# Thread 4610\n\nShared folders.\n")];
			for (const id of support) main.update(id, { pinned: true });
			// Written to the runner before the socket goes.
			await new Promise((r) => setTimeout(r, 1500));
			main.close();

			const picker = alex.locator("[data-dialog='context-picker']");
			const chosen = () => picker.locator("[data-picker-chosen]").getAttribute("data-picker-chosen").then(Number);
			const chips = () => picker.locator("[data-picker-chosen] [data-picker-chip]").evaluateAll((els) => els.map((el) => el.getAttribute("data-picker-chip")!));
			const block = (id: string) => picker.locator(`[data-picker-library='workspace'] [data-pick-block='${id}']`);
			const openPicker = async () => {
				await chat().locator("[data-composer-attach]").click();
				await alex.locator("[role='menu'][aria-label='Attach'] [data-attach-from='blocks']").click();
				await picker.waitFor(T);
			};
			const before = (await containerOf(project.id)).links;

			// It opens on the workspace's library with nothing picked; what the project has already is marked as in.
			await openPicker();
			await block(research[0]!).waitFor(T);
			expect(await chosen()).toBe(0);
			await block(brief).and(picker.locator("[data-linked]")).waitFor(T);
			// A click picks a block.
			await block(research[0]!).click();
			await block(research[1]!).click();
			await until("both notes are picked", chosen, (n) => n === 2);
			await block(research[0]!).and(picker.locator("[data-picked]")).waitFor(T);
			expect((await picker.locator("[data-picker-confirm] button").innerText()).trim()).toBe("Add 2 blocks");
			// A click takes a block out, and puts it back.
			await block(research[1]!).click();
			await until("the note is out", chosen, (n) => n === 1);
			expect(await block(research[1]!).getAttribute("data-picked")).toBeNull();
			await block(research[1]!).click();
			await until("the note is back", chosen, (n) => n === 2);
			// The library says how many of its blocks are picked.
			expect((await picker.locator("[data-picker-home='workspace'] [data-picker-home-count]").innerText()).trim()).toBe("2 selected");

			// A whole thing: the pinned blocks, as rows with a checkbox each.
			await picker.locator("[data-picker-whole='pinned']").click();
			const pinned = picker.locator("[data-picker-whole-list='pinned']");
			await pinned.locator(`[data-pick-row='${support[1]}']`).waitFor(T);
			await pinned.locator(`[data-pick-row='${support[0]}']`).getByRole("checkbox").click();
			await until("the thread is picked", chosen, (n) => n === 3);
			expect(await pinned.locator(`[data-pick-row='${support[0]}']`).getAttribute("data-picked")).not.toBeNull();
			// The repositories: the one the project works in is in already, and cannot be picked again.
			await picker.locator("[data-picker-whole='repositories']").click();
			await picker.locator("[data-picker-whole-list='repositories'] [data-linked]").first().waitFor(T);
			expect(await picker.locator("[data-picker-whole-list='repositories'] [data-pick-row]").count()).toBe(0);

			// Cancel changes nothing.
			await picker.getByRole("button", { name: "Cancel" }).click();
			await picker.waitFor({ state: "detached", ...T });
			expect((await containerOf(project.id)).links.slice().sort()).toEqual(before.slice().sort());

			// Again: it starts from nothing picked. The four notes, then "Add 4 blocks" links them all.
			await openPicker();
			await block(research[0]!).waitFor(T);
			expect(await chosen()).toBe(0);
			for (const id of [...research, ...support]) await block(id).click();
			await until("the four notes are picked", chips, (ids) => ids.slice().sort().join() === [...research, ...support].sort().join());
			expect((await picker.locator("[data-picker-confirm] button").innerText()).trim()).toBe("Add 4 blocks");
			await picker.locator("[data-picker-confirm] button").click();
			await toast(alex, "Added 4 blocks to the project").waitFor(T);
			await picker.waitFor({ state: "detached", ...T });
			await until("they are linked to the project", () => containerOf(project.id), (c) => [...research, ...support].every((id) => c.links.includes(id)));
			// The next time they are marked as in.
			await openPicker();
			await block(research[0]!).and(picker.locator("[data-linked]")).waitFor(T);
			await picker.getByRole("button", { name: "Cancel" }).click();
			await picker.waitFor({ state: "detached", ...T });
		}),
		120_000,
	);

	test(
		"the chat's Attach › Blocks shows a canvas as itself, its name and how many items it holds, and a box dragged there adds its block",
		journey("project-add-from-canvas", () => [alex], async () => {
			const canvas = (await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws()}/sheets`, { json: { name: "Research" } })).id;
			const doc = await openCanvasDoc({ apiUrl: e2e.apiUrl, origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, docId: `sheet:${ws()}:${canvas}` });
			const note = doc.add({ type: "note", x: 120, y: 120, title: "" }, "# Survey results\n\nMost want undo.\n");
			// Written to the runner before the socket goes.
			await new Promise((r) => setTimeout(r, 1500));
			doc.close();

			await chat().locator("[data-composer-attach]").click();
			await alex.locator("[role='menu'][aria-label='Attach'] [data-attach-from='blocks']").click();
			const picker = alex.locator("[data-dialog='context-picker']");
			await picker.waitFor(T);
			await picker.locator(`[data-picker-canvas='${canvas}']`).click();
			const head = picker.locator("[data-picker-head='canvas']");
			await head.waitFor(T);
			expect(await head.innerText()).toContain("Research");
			await until("it says how many items it holds", () => head.locator("[data-canvas-count]").innerText(), (text) => text.trim() === "1 item", 20_000);
			const block = picker.locator(`[data-mini-board] [data-pick-block='${note}']`);
			await block.waitFor(T);
			// The small view settles on its blocks before it is dragged on.
			let last = "";
			await until("the canvas is laid out", async () => JSON.stringify(await block.boundingBox()), (now) => (now === last ? true : ((last = now), false)), 10_000);
			const at = (await block.boundingBox())!;
			await alex.mouse.move(at.x - 12, at.y - 12);
			await alex.mouse.down();
			await alex.mouse.move(at.x + 20, at.y + 20, { steps: 3 });
			await alex.mouse.move(at.x + at.width + 12, at.y + at.height + 12, { steps: 10 });
			await picker.locator("[data-picker-box]").waitFor({ timeout: 5000 });
			await alex.mouse.up();
			await picker.locator(`[data-pick-block='${note}'][data-picked]`).waitFor(T);
			expect((await picker.locator(`[data-picker-canvas='${canvas}']`).innerText()).replace(/\s+/g, " ")).toContain("1 selected");
			await keepShot(alex, "project-add-from-canvas");
			expect((await picker.locator("[data-picker-confirm] button").innerText()).trim()).toBe("Add 1 block");
			await picker.locator("[data-picker-confirm] button").click();
			await toast(alex, "Added 1 block to the project").waitFor(T);
			await until("it is linked to the project", () => containerOf(project.id), (c) => c.links.includes(note));
		}),
		120_000,
	);
});

test("the project pages logged no errors", () => {
	expect(e2e.errors.filter((error) => !/Failed to load resource/.test(error))).toEqual([]);
});
