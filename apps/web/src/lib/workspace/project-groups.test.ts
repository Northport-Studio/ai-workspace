// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";
import { nextProject } from "./project-groups.ts";

type Row = Pick<ContainerDto, "id" | "status" | "agentState" | "flow" | "criteria" | "updatedAt">;

const row = (id: string, status: Row["status"], agentState: Row["agentState"], updatedAt: string): Row => ({ id, status, agentState, flow: "spec", criteria: null, updatedAt }) as unknown as Row;

describe("nextProject", () => {
	// In the sidebar's order: "ask" (Needs you), "draft" (Drafts), "run-new" then "run-old" (Running).
	const list = [
		row("draft", "draft", "idle", "2026-01-04"),
		row("run-old", "ready", "running", "2026-01-01"),
		row("ask", "ready", "awaiting_input", "2026-01-02"),
		row("run-new", "ready", "running", "2026-01-03"),
	];

	test("goes to the project listed after the one closed", () => {
		expect(nextProject(list, "ask")?.id).toBe("draft");
		expect(nextProject(list, "draft")?.id).toBe("run-new");
		expect(nextProject(list, "run-new")?.id).toBe("run-old");
	});

	test("goes to the one before when the last one is closed", () => {
		expect(nextProject(list, "run-old")?.id).toBe("run-new");
	});

	test("is null when no other project is open", () => {
		expect(nextProject([list[0]!], "draft")).toBeNull();
		expect(nextProject([], "draft")).toBeNull();
	});
});
