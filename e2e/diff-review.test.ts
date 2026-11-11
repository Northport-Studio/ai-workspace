import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { gotoProject, journey } from "./helpers.ts";

/**
 * Reviewing a project's diff on its Changes tab: a comment on a line (the + at its start), answered, sent to the agent,
 * resolved and reopened, with the count on the file's head; "Revert this change" takes one hunk out of the worktree and
 * leaves the other, and the comment on the reverted line is then listed as outdated under the file.
 */
let e2e: E2E;
let alex: Page;
const T = { timeout: 20_000 };
const SHOTS = join(import.meta.dir, "../test-results/screenshots");
const shot = (p: Page, name: string) => p.screenshot({ path: join(SHOTS, `${name}.png`) });
/** The box's `yard`, as the scripted agent runs it from a shell. */
const YARD = `bun ${join(import.meta.dir, "../docker/box/yard.ts")}`;

const FILE = "src/lib/assets/grid.ts";
const BEFORE = Array.from({ length: 14 }, (_, i) => `export const line${i + 1} = ${i + 1};`);
const AFTER = BEFORE.map((line, i) => (i === 1 ? "export const line2 = 'two';" : i === 12 ? "export const line13 = 'thirteen';" : line));

const project = () => e2e.seeded.container!;
const q = () => `scope=worktree&container=${project().slug}&repo=atlas`;
const ws = () => `/v1/workspaces/${e2e.seeded.workspace!.id}`;
const put = (content: string) => e2e.api("alex", `${ws()}/fs/file?${q()}&path=${encodeURIComponent(FILE)}`, { method: "PUT", json: { content } });
const read = async () => (await e2e.api<{ content: string }>("alex", `${ws()}/fs/file?${q()}&path=${encodeURIComponent(FILE)}`)).content;
const file = () => alex.locator(`[data-worktree='atlas'] [data-git-diff] [data-file-path='${FILE}']`);
const row = (no: number) => file().locator(`[data-diff-line='${no}'][data-diff-side='new']`);

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 });
	// A file committed as it was, then changed in two places: two hunks of the uncommitted diff.
	await put(`${BEFORE.join("\n")}\n`);
	await e2e.api("alex", `${ws()}/git/commit?${q()}`, { json: { message: "Add the grid" } });
	await put(`${AFTER.join("\n")}\n`);
}, 240_000);
afterAll(() => e2e?.stop());

describe("diff review", () => {
	test(
		"a comment on a line: written, answered, sent to the agent, resolved and reopened; one hunk reverted, the comment then outdated",
		journey("diff-review", () => [alex], async () => {
			await gotoProject(e2e, alex, project().slug, "?tab=changes");
			await alex.locator("[data-worktree='atlas'][data-git-selected='uncommitted']").waitFor(T);
			const head = file().locator("section > div").first();
			if ((await head.getByRole("button", { name: /^Unfold/ }).count()) > 0) await head.getByRole("button", { name: /^Unfold/ }).click();
			await row(13).waitFor(T);

			// The + at the start of line 13, on hover, opens a box under the line.
			await row(13).hover();
			await row(13).locator("[data-diff-comment]").click();
			const fresh = file().locator("[data-diff-thread]").first();
			await fresh.getByText("Comment on line 13").waitFor(T);
			await fresh.locator("textarea, [contenteditable='true']").first().fill("Thirteen should stay a number.");
			await fresh.getByRole("button", { name: "Comment" }).click();
			const thread = file().locator("[data-diff-thread]").filter({ hasText: "on line 13" });
			await thread.getByText("Thirteen should stay a number.").waitFor(T);
			await file().locator("[data-diff-comments='1']").waitFor(T);
			await alex.locator("[data-diff-send-all]").getByText(/Send 1 comment to/).waitFor(T);

			// Answered in the thread.
			await thread.getByRole("button", { name: "Answer" }).click();
			await thread.locator("textarea, [contenteditable='true']").first().fill("Agreed, keep it 13.");
			await thread.getByRole("button", { name: "Answer" }).click();
			await thread.getByText("Agreed, keep it 13.").waitFor(T);

			// Sent to the agent: the project's chat gets the file, the line and what was said, and how to resolve it.
			await thread.getByRole("button", { name: /^Send to / }).click();
			await until("the message in the project's chat", () => alex.locator("[data-chat-side]").innerText().catch(() => ""), (text) => text.includes(`${FILE}:13`) && text.includes("yard comments resolve"));
			// The thread says it was sent; Send N comments leaves it out until someone writes in it again.
			await thread.locator("[data-diff-thread-sent]").getByText(/^Sent to .+ just now$/).waitFor(T);
			await thread.getByRole("button", { name: "Send again" }).waitFor(T);
			await alex.locator("[data-diff-send-all]").waitFor({ state: "detached", ...T });
			await alex.locator("[data-diff-sent-before]").getByText(/^1 sent to /).waitFor(T);
			await shot(alex, "diff-review-thread-1440");

			// Resolved, then reopened; resolved, the file's head counts no open comment.
			await thread.getByRole("button", { name: "Resolve" }).click();
			await file().locator("[data-diff-thread][data-resolved]").waitFor(T);
			await file().locator("[data-diff-comments]").waitFor({ state: "detached", ...T });
			await thread.getByRole("button", { name: "Reopen" }).click();
			await file().locator("[data-diff-comments='1']").waitFor(T);

			// Revert this change on the second hunk, after asking: the worktree keeps the first change only.
			await file().locator("[data-diff-hunk]").nth(1).locator("[data-diff-revert] button").click();
			await alex.getByRole("dialog").getByRole("button", { name: "Revert this change" }).click();

			await until("the file without the second change", read, (text) => text === `${AFTER.map((line, i) => (i === 12 ? BEFORE[12] : line)).join("\n")}\n`);
			await until("one hunk left", () => file().locator("[data-diff-hunk]").count(), (n) => n === 1);
			// Line 13 no longer reads as commented: the thread is listed as outdated under the file.
			await file().locator("[data-diff-outdated] [data-diff-thread][data-outdated]").waitFor(T);
			expect(await file().locator("[data-diff-outdated]").innerText()).toContain("export const line13 = 'thirteen';");
			await shot(alex, "diff-review-outdated-1440");

			// The agent works through it: `yard comments resolve <id> --note …` from its turn, and the thread shows it
			// resolved by the agent, with its note, live.
			const { threads } = await e2e.api<{ threads: { id: string; anchor: { line: number } }[] }>("alex", `${ws()}/comments?container=${project().slug}`);
			const id = threads.find((t) => t.anchor.line === 13)!.id;
			const chat = await e2e.api<{ id: string }>("alex", `${ws()}/chat?container=${project().id}`);
			await e2e.api("alex", `/v1/chats/${chat.id}/messages`, { json: { text: `@@run ${YARD} comments resolve ${id} --note "Kept line 13 as a number."`, provider: "fake" } });
			const resolved = file().locator("[data-diff-thread][data-resolved]");
			await resolved.getByText(/^Resolved by Scripted agent/).waitFor({ timeout: 60_000 });
			await resolved.getByText("Kept line 13 as a number.").waitFor(T);
			await shot(alex, "diff-review-resolved-by-agent-1440");
		}),
		180_000,
	);
});
