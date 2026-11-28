// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { terminalSetup } from "./terminal-setup.ts";

describe("terminalSetup", () => {
	test("while set up: still being set up", () => {
		expect(terminalSetup({ status: "creating", agentState: "idle", error: null })).toEqual({ state: "setting-up", message: "This project is still being set up. Its terminal opens when it is ready." });
	});
	test("setup failed: the reason, not still being set up", () => {
		const view = terminalSetup({ status: "creating", agentState: "error", error: "Cloning northport/game: authentication failed" });
		expect(view).toEqual({ state: "failed", message: "Setup failed: Cloning northport/game: authentication failed" });
		expect(view!.message).not.toContain("still being set up");
	});
	test("set up, or no project: the terminal itself", () => {
		expect(terminalSetup({ status: "ready", agentState: "error", error: "boom" })).toBeNull();
		expect(terminalSetup(null)).toBeNull();
	});
});
