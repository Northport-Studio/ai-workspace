// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, mock, test } from "bun:test";
import type { AgentAccount } from "#lib/state/agent-accounts.svelte.ts";
import type { AgentAccountUsage, AgentUsageWaiting } from "./accounts.ts";

// The `@yard/shared/ui` barrel loads `.svelte` components, which `bun test` cannot; the usage text is plain TS.
mock.module("@yard/shared/ui", () => import("@yard/shared/ui/app/usage-text.ts"));
const { accountRows, barsOf, highestPercent, tipOf, waitingRows } = await import("./accounts.ts");

const NOW = Date.parse("2026-12-07T12:00:00Z");
const name = (p: string) => ({ claude: "Claude Code", codex: "Codex" })[p] ?? p;

const account = (over: Partial<AgentAccount>): AgentAccount => ({
	id: "a1",
	provider: "claude",
	label: "Work",
	status: "active",
	auth: "login",
	isActive: true,
	workspaces: [],
	email: "me@example.com",
	lastUsedAt: null,
	createdAt: "2026-01-01T00:00:00Z",
	monthlyCapCents: null,
	capAction: "pause",
	monthSpentCents: 0,
	overCap: false,
	...over,
});

const usage = (over: Partial<AgentAccountUsage>): AgentAccountUsage => ({
	key: "a1",
	accountId: "a1",
	provider: "claude",
	windows: [],
	observedAt: "2026-12-07T11:00:00Z",
	limited: false,
	limitedUntil: null,
	monthSpentCents: 0,
	projectSpentCents: 0,
	monthlyCapCents: null,
	capAction: null,
	capPercent: null,
	overCap: false,
	...over,
});

describe("barsOf", () => {
	test("5 hours first, weekly second, at most two, warning at 90%", () => {
		const bars = barsOf(
			usage({
				windows: [
					{ kind: "weekly_opus", usedPercent: 10, resetsAt: null },
					{ kind: "weekly", usedPercent: 61.4, resetsAt: null },
					{ kind: "five_hour", usedPercent: 92, resetsAt: null },
				],
			}),
		);
		expect(bars.map((b) => [b.label, b.text, b.warn])).toEqual([
			["5 hours", "92% used", true],
			["This week", "61%", false],
		]);
	});

	test("a window with no percent is left out, unless the provider refused", () => {
		expect(barsOf(usage({ windows: [{ kind: "five_hour", usedPercent: null, resetsAt: null }] }))).toEqual([]);
		expect(barsOf(usage({ windows: [{ kind: "five_hour", usedPercent: null, resetsAt: null, status: "rejected" }] }))[0]?.percent).toBe(100);
	});
});

describe("accountRows", () => {
	test("active account first, with its place among the agent's accounts", () => {
		const rows = accountRows(
			[account({ id: "a2", label: "Home", email: "home@example.com", isActive: false }), account({})],
			[usage({ windows: [{ kind: "five_hour", usedPercent: 20, resetsAt: null }] })],
			name,
			NOW,
		);
		expect(rows.map((r) => [r.title, r.subtitle])).toEqual([
			["me@example.com", "Claude Code · Work · used first"],
			["home@example.com", "Claude Code · Home · second"],
		]);
		expect(rows[0]!.note).toEqual(["Plenty of room"]);
		expect(rows[1]!.note).toEqual(["No limits reported yet"]);
	});

	test("says when it is out, signed out or on a key, and leaves pending accounts out", () => {
		const rows = accountRows(
			[account({}), account({ id: "a2", provider: "codex", status: "expired" }), account({ id: "a3", provider: "codex", auth: "api_key", isActive: false }), account({ id: "a4", status: "pending" })],
			[usage({ limited: true, limitedUntil: "2026-12-07T14:00:00Z", windows: [{ kind: "five_hour", usedPercent: 100, resetsAt: "2026-12-07T14:00:00Z" }] })],
			name,
			NOW,
		);
		expect(rows).toHaveLength(3);
		expect(rows[0]!.limited).toBe(true);
		expect(rows[0]!.note[0]).toStartWith("Out until ");
		expect(rows.find((r) => r.id === "a2")!.note).toEqual(["Signed out"]);
		expect(rows.find((r) => r.id === "a3")!.note).toEqual(["On an API key", "No plan limits"]);
	});

	test("usage of an agent without an account shows under the agent's name", () => {
		const rows = accountRows([], [usage({ key: "u1:codex", accountId: null, provider: "codex", windows: [{ kind: "five_hour", usedPercent: 40, resetsAt: null }] })], name, NOW);
		expect(rows.map((r) => [r.title, r.subtitle, r.highest])).toEqual([["Codex", "No account of yours", 40]]);
	});
});

test("highestPercent is the fullest window, or null with none", () => {
	expect(highestPercent([])).toBeNull();
	expect(highestPercent([usage({ windows: [{ kind: "five_hour", usedPercent: 12, resetsAt: null }] }), usage({ key: "b", windows: [{ kind: "weekly", usedPercent: 61.6, resetsAt: null }] })])).toBe(62);
});

describe("waitingRows and tipOf", () => {
	const held = (over: Partial<AgentUsageWaiting>): AgentUsageWaiting => ({
		chatId: "c1",
		title: "Rename buckets",
		projectSlug: "rename-buckets",
		key: "a1",
		accountId: "a1",
		provider: "claude",
		resetsAt: "2026-12-07T14:00:00Z",
		messages: 2,
		ask: false,
		moveTo: [{ agentId: "ag2", name: "Codex", provider: "codex" }],
		...over,
	});

	test("Resume now, then Move to each other agent", () => {
		const [row] = waitingRows([held({})], [account({})], name, "/o/w/ws", NOW);
		expect(row!.href).toBe("/o/w/ws/c/rename-buckets");
		expect(row!.actions.map((a) => [a.label, a.kind, a.agentId])).toEqual([
			["Resume now", "resume", undefined],
			["Move to Codex", "move", "ag2"],
		]);
		expect(row!.detail).toContain("the 2 messages that wait");
	});

	test("a chat with no project has no link", () => {
		expect(waitingRows([held({ projectSlug: null, title: null })], [], name, "/b", NOW)[0]).toMatchObject({ href: null, title: "Workspace chat" });
	});

	test("tip: a second account for the one near its limit, else moving a waiting chat, else nothing", () => {
		const rows = accountRows([account({})], [usage({ windows: [{ kind: "five_hour", usedPercent: 85, resetsAt: null }] })], name, NOW);
		expect(tipOf(rows, [], name)?.title).toBe("Add a second Claude Code account.");
		const calm = accountRows([account({})], [], name, NOW);
		const waiting = waitingRows([held({})], [], name, "/b", NOW);
		expect(tipOf(calm, waiting, name)?.title).toBe("Nothing has to wait.");
		expect(tipOf(calm, [], name)).toBeNull();
	});
});
