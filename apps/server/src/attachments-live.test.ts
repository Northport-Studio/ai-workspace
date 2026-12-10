/** Kept as Live: an attachment is copied again at turn start when its origin changed and the copy has no edits. A real runner and the scripted agent. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { AgentAccount, AgentLoginState, Chat, Container, ContainerAttachment } from "@yard/shared/contract";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

let stack: TestStack;
let alex: Person;
let wsId: string;
let home: string;
let project: Container;
const YES = { keptAs: "live", origin: "uploads/brief.md" };

const inHome = (path: string, text: string) => {
	mkdirSync(dirname(join(home, path)), { recursive: true });
	writeFileSync(join(home, path), text);
};
const inProject = (path: string) => join(home, project.slug, path);
const turn = async (text: string) => {
	await alex.json(`/v1/chats/${project.chatId}/messages`, { json: { text } });
	await until(async () => (await alex.json<Chat>(`/v1/chats/${project.chatId}`)).status === "idle" && (await alex.json<Chat>(`/v1/chats/${project.chatId}`)).messages.some((m) => m.text === text), 30_000, "the turn");
};

beforeAll(async () => {
	stack = await bootStack({ YARD_ENABLE_FAKE_AGENT: "1" });
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const runner = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Research", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 15_000, "workspace");
	const account = await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake" } });
	await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`, { json: {} });
	await until(async () => (await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`)).phase === "awaiting_code", 10_000, "the sign-in");
	await alex.json(`/v1/agent-accounts/${account.id}/login/code`, { json: { code: "letmein" } });
	await until(async () => (await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts[0]?.status === "active", 10_000, "signed in");
	home = runner.test.runner.account(wsId).home;
	inHome("uploads/brief.md", "first\n");
	project = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { title: "Live", instructions: "Hold", repos: [], flow: "direct", start: false } });
	await until(async () => (await alex.json<Container>(`/v1/containers/${project.id}`)).status === "draft", 20_000, "the project to be set up");
	project = await alex.json<Container>(`/v1/containers/${project.id}`);
}, 120_000);
afterAll(() => stack.stop());

describe("attachments kept live", () => {
	let att: ContainerAttachment;
	test("a changed origin is copied at turn start, and shows under Since then before that", async () => {
		const { attachments } = await alex.json<{ attachments: ContainerAttachment[] }>(`/v1/containers/${project.id}/attachments/from-origin`, { json: { ...YES, addedBecause: "It is the brief" } });
		att = attachments[0]!;
		expect(att).toMatchObject({ keptAs: "live", originPath: "uploads/brief.md", addedBecause: "It is the brief" });
		expect(readFileSync(inProject(att.path), "utf8")).toBe("first\n");

		inHome("uploads/brief.md", "second\n");
		const since = await alex.json<{ since: { id: string; changed: boolean; localEdits: boolean }[] }>(`/v1/containers/${project.id}/attachments/since`);
		expect(since.since).toEqual([expect.objectContaining({ id: att.id, changed: true, localEdits: false })]);
		await turn("@@say one");
		expect(readFileSync(inProject(att.path), "utf8")).toBe("second\n");
		const after = await alex.json<{ since: { changed: boolean }[] }>(`/v1/containers/${project.id}/attachments/since`);
		expect(after.since[0]!.changed).toBe(false);
	}, 60_000);

	test("a copy with local edits is left alone; Update refuses until told to discard them", async () => {
		writeFileSync(inProject(att.path), "edited here\n");
		inHome("uploads/brief.md", "third\n");
		await turn("@@say two");
		expect(readFileSync(inProject(att.path), "utf8")).toBe("edited here\n");
		const since = await alex.json<{ since: { changed: boolean; localEdits: boolean }[] }>(`/v1/containers/${project.id}/attachments/since`);
		expect(since.since[0]).toMatchObject({ changed: true, localEdits: true });
		const refused = await alex.request(`/v1/containers/${project.id}/attachments/${att.id}/update`, { json: {} });
		expect(refused.status).toBe(409);
		await alex.json(`/v1/containers/${project.id}/attachments/${att.id}/update`, { json: { force: true } });
		expect(readFileSync(inProject(att.path), "utf8")).toBe("third\n");
	}, 60_000);

	test("a path out of the workspace is refused by the schema", async () => {
		expect((await alex.request(`/v1/containers/${project.id}/attachments/from-origin`, { json: { origin: "../../etc/passwd" } })).status).toBe(400);
	});
});
