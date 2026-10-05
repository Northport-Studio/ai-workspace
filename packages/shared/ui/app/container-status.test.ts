import { describe, expect, test } from "bun:test";
import { containerStatusInfo, type ContainerAgentState, type ContainerStatus } from "./container-status.ts";

const AGENT: ContainerAgentState[] = ["idle", "running", "awaiting_input", "error"];
const of = (status: ContainerStatus, agentState: ContainerAgentState, direct = false) => {
	const { label, tone } = containerStatusInfo(status, { direct, agentState });
	return `${label} ${tone}`;
};

describe("containerStatusInfo", () => {
	test("an agent waiting for an answer reads NEEDS INPUT at every stage but done", () => {
		for (const status of ["creating", "draft", "ready"] as const) expect(of(status, "awaiting_input")).toBe("NEEDS INPUT amber");
		expect(of("creating", "awaiting_input", true)).toBe("NEEDS INPUT amber");
	});

	test("a setup that failed reads SETUP FAILED, with or without a spec", () => {
		expect(of("creating", "error")).toBe("SETUP FAILED red");
		expect(of("creating", "error", true)).toBe("SETUP FAILED red");
	});

	test("a run that failed reads ERROR, one that stopped short reads STOPPED", () => {
		expect(of("ready", "error")).toBe("ERROR red");
		expect(of("ready", "idle")).toBe("STOPPED muted");
	});

	test("a project being created reads WRITING SPEC, or SETTING UP when it skips the spec", () => {
		for (const agentState of ["running", "idle"] as const) {
			expect(of("creating", agentState)).toBe("WRITING SPEC accent");
			expect(of("creating", agentState, true)).toBe("SETTING UP accent");
		}
	});

	test("a draft reads DRAFT whatever the agent does short of asking, a failed draft included", () => {
		for (const agentState of ["idle", "running", "error"] as const) expect(of("draft", agentState)).toBe("DRAFT amber");
	});

	test("WORKING only while the agent runs", () => {
		expect(of("ready", "running")).toBe("WORKING accent");
		for (const agentState of AGENT.filter((state) => state !== "running")) expect(of("ready", agentState)).not.toContain("WORKING");
	});

	test("a done project reads DONE, or WORKING while an agent is at it again", () => {
		for (const agentState of AGENT.filter((state) => state !== "running")) expect(of("done", agentState)).toBe("DONE green");
		expect(containerStatusInfo("done", { agentState: "running" })).toEqual({ kind: "working", label: "WORKING", tone: "accent", stageIndex: 3 });
	});

	test("the kind names the case and the stage follows the status", () => {
		expect(containerStatusInfo("ready", { agentState: "error" })).toEqual({ kind: "error", label: "ERROR", tone: "red", stageIndex: 2 });
		expect(containerStatusInfo("creating", { agentState: "error" }).kind).toBe("setup_failed");
		expect(containerStatusInfo("ready", { agentState: "idle" }).kind).toBe("stopped");
		expect((["creating", "draft", "ready", "done"] as const).map((status) => containerStatusInfo(status, { agentState: "running" }).stageIndex)).toEqual([0, 1, 2, 3]);
	});
});
