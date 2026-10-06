// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { components } from "@yard/shared/client";
import { containerProgress, openCriteria } from "./progress.ts";

type Container = components["schemas"]["Container"];
type Todo = Container["plan"][number];

const todo = (text: string, status: Todo["status"]): Todo => ({ text, status }) as Todo;
const project = (patch: Partial<Container>): Container =>
	({ status: "ready", agentState: "running", flow: "spec", plan: [], activity: null, criteria: { done: 0, total: 0, open: [], acceptedAt: null }, ...patch }) as Container;

describe("containerProgress", () => {
	test("while the agent works, its to-do list is counted, as tasks", () => {
		const plan = [todo("Read", "completed"), todo("Edit", "in_progress"), todo("Test", "pending")];
		expect(containerProgress(project({ plan, criteria: { done: 0, total: 10, open: [], acceptedAt: null } }))).toEqual({ done: 1, total: 3, percent: 33, source: "plan", current: "Edit" });
	});

	test("a done project counts its criteria, whatever a later chat turn's to-do list says", () => {
		const criteria = { done: 9, total: 10, open: [{ text: "The e2e covers it", reason: null }], acceptedAt: null };
		const later = [todo("Look into it", "completed"), todo("Answer", "pending")];
		const done = project({ status: "done", agentState: "idle", criteria, plan: later });
		expect(containerProgress(done)).toEqual({ done: 9, total: 10, percent: 90, source: "criteria", current: null });
		expect(containerProgress({ ...done, criteria: { ...criteria, done: 10, open: [] } })).toMatchObject({ done: 10, total: 10, percent: 100, source: "criteria" });
	});

	test("a done project without criteria (no spec) still counts its list", () => {
		const plan = [todo("Do it", "completed")];
		expect(containerProgress(project({ status: "done", agentState: "idle", flow: "direct", plan }))).toMatchObject({ done: 1, total: 1, source: "plan" });
	});

	test("nothing is counted before the work starts", () => {
		expect(containerProgress(project({ status: "draft" }))).toBeNull();
	});
});

describe("openCriteria", () => {
	const criteria = { done: 9, total: 10, open: [], acceptedAt: null };
	test("counts what a done project still has open, until someone accepts it", () => {
		expect(openCriteria(project({ status: "done", criteria }))).toBe(1);
		expect(openCriteria(project({ status: "done", criteria: { ...criteria, acceptedAt: "2026-10-05T10:00:00Z" } }))).toBe(0);
		expect(openCriteria(project({ status: "done", criteria: { ...criteria, done: 10 } }))).toBe(0);
		expect(openCriteria(project({ status: "ready", criteria }))).toBe(0);
	});
});
