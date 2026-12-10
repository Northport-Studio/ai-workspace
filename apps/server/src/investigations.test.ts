import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { docFilePrefix, docIds, pageFragment, readBlocks, readDocs } from "@yard/shared/canvas";
import { fragmentToMarkdown } from "@yard/shared/doc";
import type { Chat, Investigation, Sheet } from "@yard/shared/contract";
import { startFakeGithub, type FakeGithub } from "@yard/shared/testing";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";
import type { TestRunner } from "./testing/harness.ts";

/**
 * An investigation end to end without a browser: asking adds a doc to the workspace and a chat bound to the
 * investigation; the scripted agent (prompt mode `investigate`) fills the doc's file and ends with a suggested next
 * step, the runner takes the file into the doc, and the investigation is finished with the answer. Nothing is posted
 * to a tab. A follow-up in the same chat adds to the same doc.
 */
let gh: FakeGithub;
let stack: TestStack;
let alex: Person;
let wsId: string;
let runner: { runnerId: string; test: TestRunner };
let made: Investigation;

const rooms = () => stack.api.deps.rooms;
const home = () => runner.test.runner.account(wsId).home;
/** The investigation's doc page, as the workspace's document has it. */
const page = () => rooms().read(docIds.workspace(wsId), runner.runnerId, (doc) => fragmentToMarkdown(pageFragment(doc, made.docId!)));
const state = async () => (await alex.json<{ investigations: Investigation[] }>(`/v1/workspaces/${wsId}/investigations`)).investigations.find((i) => i.sheetId === made.sheetId)!;

beforeAll(async () => {
	gh = startFakeGithub();
	stack = await bootStack({ GITHUB_API_URL: gh.url, GITHUB_WEB_URL: gh.url, YARD_ENABLE_FAKE_AGENT: "1" });
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	runner = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
}, 90_000);

afterAll(async () => {
	await stack?.stop();
});

describe("investigations", () => {
	test("asking adds a doc and its chat; the agent fills the doc and ends with a suggested next step", async () => {
		made = await alex.json<Investigation>(`/v1/workspaces/${wsId}/investigations`, { json: { question: "Why are thumbnails regenerated on every deploy?" } });
		expect(made).toMatchObject({ state: "running", question: "Why are thumbnails regenerated on every deploy?" });
		expect(made.docId).toStartWith("doc_");
		const record = (await alex.json<{ sheets: Sheet[] }>(`/v1/workspaces/${wsId}/sheets`)).sheets.find((s) => s.id === made.sheetId)!;
		expect(record).toMatchObject({ kind: "investigation", investigation: { chatId: made.chatId, docId: made.docId } });
		const meta = await rooms().read(docIds.workspace(wsId), runner.runnerId, (doc) => readDocs(doc).find((d) => d.id === made.docId));
		expect(meta?.title).toBe("Investigate: Why are thumbnails regenerated on every deploy?");

		await until(async () => (await state()).state !== "running", 60_000, "the investigation to end");
		expect(await state()).toMatchObject({ state: "finished", error: null, blocksPosted: null });
		expect((await state()).answer).toContain("Why are thumbnails regenerated on every deploy?");
		// The answer is in the doc's file and its page; nothing was posted to a tab or the first tab's canvas.
		const file = join(home(), "docs", `${docFilePrefix(made.docId!)}-investigate-why-are-thumbnails-regenerated-on-every-deploy.md`);
		expect(readFileSync(file, "utf8")).toContain("## Answer\n\nWhy are thumbnails regenerated on every deploy?");
		await until(async () => (await page()).includes("The code does this in one place."), 20_000, "the answer in the doc's page");
		expect(await page()).toContain("- [ ] Should it also happen for archived items?");
		expect(await rooms().read(docIds.sheet(wsId, made.sheetId), runner.runnerId, (doc) => readBlocks(doc).length)).toBe(0);
		expect(existsSync(join(home(), "canvas", "answer.md"))).toBe(false);

		const chat = await alex.json<Chat>(`/v1/chats/${made.chatId}`);
		expect(chat).toMatchObject({ sheetId: made.sheetId, blockId: null, docId: made.docId });
		const reply = chat.messages.filter((m) => m.role === "agent").at(-1)!;
		expect(reply.actions).toEqual([{ kind: "next", title: "Make the fix the investigation points to", why: "The answer names one place to change.", suggest: "work" }]);
	}, 120_000);

	test("a follow-up in the same chat adds to the same doc", async () => {
		await alex.json(`/v1/chats/${made.chatId}/messages`, { json: { text: "Does the worker do the same?" } });
		await until(async () => (await page()).includes("Does the worker do the same?: nothing in the code contradicts the answer."), 60_000, "the follow-up in the doc");
		await until(async () => (await state()).state === "finished", 30_000, "the investigation to finish again");
		expect(await page()).toContain("The code does this in one place.");
	}, 120_000);
});
