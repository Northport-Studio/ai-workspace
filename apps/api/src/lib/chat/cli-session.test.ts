import { describe, expect, test } from "bun:test";
import { agentKey, cliSessionParams } from "./engine";

const agent = { provider: "claude", accountId: "acc1", agentId: null } as const;
const seen = (phase?: number | null) => ({ [agentKey(agent)]: { provider: "claude", accountId: "acc1", agentId: null, sessionId: "s1", seq: 4, ...(phase === undefined ? {} : { phase }) } });

describe("cliSessionParams and the plan's phase", () => {
	test("a turn in the same phase resumes the session", () => {
		expect(cliSessionParams({ id: "c1", cliSession: null, cliSessions: seen(2) }, agent, "9.0.0", 2)).toEqual({ chatId: "c1", resume: "s1" });
	});

	test("a new phase starts a fresh session in the same chat folder", () => {
		expect(cliSessionParams({ id: "c1", cliSession: null, cliSessions: seen(1) }, agent, "9.0.0", 2)).toEqual({ chatId: "c1" });
	});

	test("without a phase on either side the session is resumed as before", () => {
		expect(cliSessionParams({ id: "c1", cliSession: null, cliSessions: seen() }, agent, "9.0.0", 2)).toEqual({ chatId: "c1", resume: "s1" });
		expect(cliSessionParams({ id: "c1", cliSession: null, cliSessions: seen(1) }, agent, "9.0.0", null)).toEqual({ chatId: "c1", resume: "s1" });
		expect(cliSessionParams({ id: "c1", cliSession: null, cliSessions: seen(1) }, agent, "9.0.0")).toEqual({ chatId: "c1", resume: "s1" });
	});
});
