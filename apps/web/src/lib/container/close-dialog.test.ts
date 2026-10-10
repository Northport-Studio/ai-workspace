// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { components } from "@yard/shared/client";
import { CLOSE_BODY, closeBody } from "./close-dialog.ts";

type Container = components["schemas"]["Container"];

const project = (agentState: Container["agentState"]): Container => ({ status: "ready", agentState, repos: [] }) as unknown as Container;
const WORKING = "The agent is still working on it: closing stops the agent.";

describe("closeBody", () => {
	test("says the agent is still working while a turn runs, waits on an answer, or left work running in the box", () => {
		for (const agentState of ["running", "background", "awaiting_input"] as const) expect(closeBody(project(agentState))).toBe(`${CLOSE_BODY}\n${WORKING}`);
	});

	test("says nothing of the agent once it stopped", () => {
		for (const agentState of ["idle", "error"] as const) expect(closeBody(project(agentState))).toBe(CLOSE_BODY);
		expect(closeBody(null)).toBe(CLOSE_BODY);
	});
});
