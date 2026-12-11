// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { SETUP_STUCK_MS, setupView, type SetupFacts } from "./setup-state.ts";

const now = Date.parse("2026-11-04T12:00:00Z");
const facts = (over: Partial<SetupFacts> = {}): SetupFacts => ({ status: "provisioning", error: null, updatedAt: new Date(now - 10_000).toISOString(), runnerName: "de-threadripper-1", runnerOnline: true, isOwner: true, ...over });

describe("setupView", () => {
	test("just started: a spinner and no actions", () => {
		expect(setupView(facts(), now)).toMatchObject({ state: "provisioning", slow: false, actions: [], title: "Setting up the workspace on de-threadripper-1" });
	});
	test("after two minutes owners get Retry, Reset files and Settings, with what it waits on", () => {
		const view = setupView(facts({ updatedAt: new Date(now - SETUP_STUCK_MS - 1000).toISOString() }), now)!;
		expect(view.slow).toBe(true);
		expect(view.detail).toContain("longer than usual");
		expect(view.actions).toEqual(["retry", "reset", "settings"]);
	});
	test("members see why it waits but get no actions", () => {
		const view = setupView(facts({ isOwner: false, updatedAt: new Date(now - SETUP_STUCK_MS - 1000).toISOString() }), now)!;
		expect(view.actions).toEqual([]);
		expect(view.detail).toContain("owner");
	});
	test("an offline runner is what it waits on", () => {
		expect(setupView(facts({ runnerOnline: false }), now)!.detail).toContain("to come online");
	});
	test("failed: the reason, and the three actions for owners", () => {
		const view = setupView(facts({ status: "error", error: "Setup did not finish on de-threadripper-1 within 10 minutes." }), now)!;
		expect(view).toMatchObject({ state: "error", detail: "Setup did not finish on de-threadripper-1 within 10 minutes.", actions: ["retry", "reset", "settings"] });
	});
	test("waiting for the computer's owner: says so, who and where to approve, and offers nothing to retry", () => {
		const view = setupView(facts({ waitingForOwner: true, ownerApproves: true, ownerName: "Henrik S.", updatedAt: new Date(now - SETUP_STUCK_MS - 1000).toISOString() }), now)!;
		expect(view).toMatchObject({ state: "provisioning", waitingForOwner: true, title: "Waiting for approval on de-threadripper-1", slow: false, actions: [] });
		expect(view.detail).toContain("its owner, Henrik S.,");
		expect(view.detail).toContain("Privacy & control");
		expect(view.detail).toContain("approve this workspace");
		expect(view.detail).toContain("5 minutes");
	});
	test("an offline runner holds no approval: it waits to come online", () => {
		expect(setupView(facts({ runnerOnline: false, waitingForOwner: true }), now)!.title).toBe("Setting up the workspace on de-threadripper-1");
	});
	test("slow on a computer that approves workspaces (a runner that does not say what waits): points at the approval", () => {
		const view = setupView(facts({ ownerApproves: true, updatedAt: new Date(now - SETUP_STUCK_MS - 1000).toISOString() }), now)!;
		expect(view.detail).toContain("asks for approval");
		expect(setupView(facts({ updatedAt: new Date(now - SETUP_STUCK_MS - 1000).toISOString() }), now)!.detail).not.toContain("approval");
	});
	test("a ready workspace has no setup screen", () => {
		expect(setupView(facts({ status: "ready" }), now)).toBeNull();
	});
});
