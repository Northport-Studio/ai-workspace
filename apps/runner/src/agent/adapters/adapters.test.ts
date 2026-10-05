import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import type { AgentEvent } from "@yard/shared/contract";
import { newParseState } from "../adapter.ts";
import { ADAPTERS } from "./index.ts";

const parseFixture = (provider: "claude" | "codex" | "cursor"): AgentEvent[] => {
	const state = newParseState();
	return readFileSync(join(import.meta.dir, "__fixtures__", `${provider}.jsonl`), "utf8")
		.split("\n")
		.flatMap((line) => ADAPTERS[provider].parse(line, state));
};

describe("agent adapters", () => {
	test("claude: session, streamed text, tools with results, the plan, usage", () => {
		const events = parseFixture("claude");
		expect(events[0]).toEqual({ type: "session", id: "3f1c2a6e-0f0e-4d39-9a51-2f5a7b0e9c11", model: "claude-opus-4" });
		expect(events.filter((e) => e.type === "text.delta").map((e) => (e as { text: string }).text).join("")).toBe("I'll start by reading the spec.");
		expect(events).toContainEqual({ type: "tool", id: "toolu_01", phase: "start", kind: "read", label: "Read spec.md", detail: "/home/yws-1/bulk-select/spec.md", input: `{\n  "file_path": "/home/yws-1/bulk-select/spec.md"\n}` });
		expect(events).toContainEqual(expect.objectContaining({ type: "tool", id: "toolu_01", phase: "end", ok: true, output: "# Bulk select" }));
		expect(events).toContainEqual(expect.objectContaining({ type: "tool", id: "toolu_03", phase: "end", kind: "run", ok: false }));
		expect(events.find((e) => e.type === "todos")).toEqual({
			type: "todos",
			items: [
				{ text: "Read spec.md and linked blocks", status: "completed" },
				{ text: "Selection state + shift-range", status: "in_progress" },
				{ text: "Run tests", status: "pending" },
			],
		});
		expect(events.at(-1)).toEqual({ type: "usage", inputTokens: 1200, outputTokens: 340, costUsd: 0.1234 });
	});

	test("claude: a captured rate_limit_event becomes the account's 5-hour and weekly windows", () => {
		const limits = parseFixture("claude").find((e) => e.type === "limits");
		expect(limits).toEqual({
			type: "limits",
			windows: [
				{ kind: "five_hour", usedPercent: 8, resetsAt: "2026-10-05T23:00:00.000Z", status: "allowed" },
				{ kind: "weekly", usedPercent: 42, resetsAt: "2026-10-09T18:00:00.000Z" },
			],
		});
		// An older CLI's single window, and a rejected one.
		const one = ADAPTERS.claude.parse(JSON.stringify({ type: "rate_limit_event", rate_limit_info: { status: "rejected", rateLimitType: "seven_day_opus", utilization: 1, resetsAt: 1791568800 } }), newParseState());
		expect(one).toEqual([{ type: "limits", windows: [{ kind: "weekly_opus", usedPercent: 100, resetsAt: "2026-10-09T18:00:00.000Z", status: "rejected" }] }]);
		expect(ADAPTERS.claude.parse('{"type":"rate_limit_event","rate_limit_info":{}}', newParseState())).toEqual([]);
	});

	test("codex: thread id, commands, file changes, plan and final message", () => {
		const events = parseFixture("codex");
		// Codex counts cached tokens inside its input: they are taken out and counted apart.
		expect(events.find((e) => e.type === "usage")).toEqual({ type: "usage", inputTokens: 315, outputTokens: 122, cacheReadTokens: 24448 });
		expect(events[0]).toEqual({ type: "session", id: "0199a213-81c0-7800-8aa1-bbab2a035a53" });
		expect(events).toContainEqual(expect.objectContaining({ type: "tool", id: "item_1", phase: "start", input: "bash -lc 'cat spec.md'" }));
		expect(events).toContainEqual(expect.objectContaining({ type: "tool", id: "item_1", phase: "end", kind: "run", ok: true, output: "# Bulk select\n" }));
		expect(events).toContainEqual(expect.objectContaining({ type: "tool", kind: "edit", label: "Edited useAssetSelection.ts", phase: "end" }));
		expect((events.find((e) => e.type === "todos") as { items: { status: string }[] }).items.map((i) => i.status)).toEqual(["completed", "in_progress", "pending"]);
		expect(events).toContainEqual({ type: "message", text: "Selection state is in place." });
	});

	test("cursor: session, tool calls and the reply", () => {
		const events = parseFixture("cursor");
		expect(events[0]).toEqual({ type: "session", id: "c6b62c6f-7ead-4fd6-9922-e952131177ff", model: "auto" });
		expect(events).toContainEqual(expect.objectContaining({ type: "tool", id: "toolu_vrtx_01", phase: "start", kind: "read", label: "Read spec.md" }));
		expect(events).toContainEqual(expect.objectContaining({ type: "tool", id: "toolu_vrtx_01", phase: "end", output: "# Bulk select" }));
		expect(events).toContainEqual({ type: "message", text: "Selection state is in place." });
	});

	test("garbage, partial JSON and unknown events never throw", () => {
		for (const adapter of Object.values(ADAPTERS)) {
			const state = newParseState();
			for (const line of ["", "not json", "{", '{"type":"mystery"}', '{"type":"assistant"}', '{"type":"assistant","message":{"content":"text"}}', "[1,2]", '{"type":"item.completed"}']) {
				expect(() => adapter.parse(line, state)).not.toThrow();
			}
		}
	});

	test("headless turns never use plan mode, and credentials go through a config dir", () => {
		const request = { credsDir: "/run/yard/creds/t1", toolsDir: "/opt/yard", model: "opus", resume: "abc" };
		const argv = ADAPTERS.claude.argv(request).join(" ");
		expect(argv).toContain("--permission-mode bypassPermissions");
		expect(argv).toContain("--resume abc");
		expect(argv).not.toContain("plan");
		expect(ADAPTERS.claude.env(request).CLAUDE_CONFIG_DIR).toBe("/run/yard/creds/t1");
		expect(ADAPTERS.codex.env(request).CODEX_HOME).toBe("/run/yard/creds/t1");
		expect(ADAPTERS.codex.argv(request).slice(0, 4)).toEqual(["codex", "exec", "resume", "abc"]);
	});

	test("an API key reaches each CLI through the variable it reads, and only when there is one", () => {
		const request = { credsDir: "/run/yard/creds/t1", toolsDir: "/opt/yard", apiKey: "sk-test-key" };
		expect(ADAPTERS.claude.env(request).ANTHROPIC_API_KEY).toBe("sk-test-key");
		expect(ADAPTERS.codex.env(request)).toMatchObject({ CODEX_API_KEY: "sk-test-key", OPENAI_API_KEY: "sk-test-key" });
		expect(ADAPTERS.cursor.env(request).CURSOR_API_KEY).toBe("sk-test-key");
		const without = { credsDir: "/run/yard/creds/t1", toolsDir: "/opt/yard" };
		for (const adapter of [ADAPTERS.claude, ADAPTERS.codex, ADAPTERS.cursor]) expect(Object.keys(adapter.env(without)).some((k) => k.endsWith("API_KEY"))).toBe(false);
	});

	test("sign-in problems are recognised", () => {
		expect(ADAPTERS.claude.isAuthError("Invalid API key · Please run /login")).toBe(true);
		expect(ADAPTERS.claude.isAuthError("File not found")).toBe(false);
		// Out of credit is not signed out.
		expect(ADAPTERS.claude.isAuthError("Credit balance is too low")).toBe(false);
		expect(ADAPTERS.codex.isAuthError("Not logged in. Run `codex login`")).toBe(true);
	});
});
