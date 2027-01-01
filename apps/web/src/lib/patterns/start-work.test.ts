// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { AgentAccount, StartWork, WorkResult } from "@yard/shared/contract";
import { DEFAULT_PLACE, menuChoices, startBody, startChoices, StartWorkState } from "./start-work.svelte.ts";

const account = (id: string, provider: AgentAccount["provider"], over: Partial<AgentAccount> = {}): AgentAccount => ({
	id,
	provider,
	label: `${provider} ${id}`,
	status: "active",
	auth: "login",
	isActive: false,
	workspaces: [],
	email: null,
	lastUsedAt: null,
	createdAt: "2026-01-01T00:00:00Z",
	monthlyCapCents: null,
	capAction: "pause",
	monthSpentCents: 0,
	overCap: false,
	...over,
});

describe("start work", () => {
	test("choices: active accounts, the one in use first, with the agent's default model; expired last and flagged", () => {
		const choices = startChoices([account("a3", "claude", { status: "expired" }), account("a1", "codex"), account("a2", "claude", { isActive: true }), account("a4", "codex", { status: "pending" })]);
		expect(choices.map((c) => c.accountId)).toEqual(["a2", "a1", "a3"]);
		expect(choices[0]).toMatchObject({ agent: "claude", model: "opus", owner: "Yours" });
		expect(choices.map((c) => !!c.expired)).toEqual([false, false, true]);
		expect(menuChoices(choices)[2]).toMatchObject({ account: choices[2]!.account, expired: true });
	});

	test("the body: account, Plan first, where it runs", () => {
		expect(startBody(null, true, DEFAULT_PLACE)).toEqual({ agentAccountId: null, planFirst: true, mode: "work", runOn: null });
		const [choice] = startChoices([account("a2", "claude")]);
		expect(startBody(choice!, false, { id: "m_1", label: "Laptop" }, "next_free")).toEqual({ agentAccountId: "a2", planFirst: false, mode: "work", runOn: "m_1", queue: "next_free" });
	});

	test("the state loads, picks and starts", async () => {
		const sent: [string, StartWork][] = [];
		const result: WorkResult = { itemId: "it_1", outcome: "planning", containerId: "c_1", queueEntry: null };
		const state = new StartWorkState({
			accounts: async () => [account("a1", "claude"), account("a2", "codex")],
			places: async () => [{ id: "m_1", label: "Laptop" }],
			start: async (id, body) => (sent.push([id, body]), result),
		});
		await state.load();
		expect(state.choice?.accountId).toBe("a1");
		state.pick({ agent: "codex", account: "codex a2" });
		state.pickPlace("m_1");
		expect(await state.start("it_1")).toEqual(result);
		expect(sent).toEqual([["it_1", { agentAccountId: "a2", planFirst: true, mode: "work", runOn: "m_1" }]]);
	});

	test("a failed start says why", async () => {
		const state = new StartWorkState({ accounts: async () => [], start: () => Promise.reject(new Error("No runner")) });
		expect(await state.start("it_1")).toBeNull();
		expect(state.error).toBe("No runner");
		expect(state.starting).toBe(false);
	});
});
