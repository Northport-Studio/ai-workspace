// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { Incident, IncidentDraft } from "@yard/shared/contract";
import { IncidentsState, type UpdateDraftClient } from "./incidents.svelte.ts";

const incident: Incident = {
	id: "inc_1",
	pageId: "stp_1",
	workspaceId: "p1",
	title: "Slow API",
	status: "investigating",
	impact: "minor",
	componentIds: [],
	published: true,
	autoCreated: false,
	internalNote: null,
	startedAt: "2026-12-30T10:00:00Z",
	resolvedAt: null,
	updates: [],
} as unknown as Incident;

const row = (over: Partial<IncidentDraft> = {}): IncidentDraft => ({ id: "idrf_1", incidentId: "inc_1", evidenceId: "iev_1", kind: "update", status: "pending", draft: null, dropped: 0, error: null, agent: null, model: null, requestedBy: "u1", reviewedBy: null, reviewedAt: null, createdAt: "2026-12-30T10:05:00Z", ...over });
const ready = row({ status: "ready", draft: { observations: [], hypotheses: [], update: "The API is slow; a fix is rolling out.", nextStatus: "identified" } });

function fake(answers: IncidentDraft[] = [ready]) {
	const calls: string[] = [];
	const client: UpdateDraftClient = {
		request: async (id) => {
			calls.push(`request ${id}`);
			return row();
		},
		get: async (id) => {
			calls.push(`get ${id}`);
			return answers.shift() ?? ready;
		},
		accept: async (id, edits) => {
			calls.push(`accept ${id} ${JSON.stringify(edits)}`);
			return { draft: { ...ready, status: "applied" }, update: { id: "iu_1", status: "identified", body: "x", createdBy: "u1", createdAt: "2026-12-30T10:06:00Z" } };
		},
		discard: async (id) => {
			calls.push(`discard ${id}`);
			return { ...ready, status: "discarded" };
		},
	};
	const notes: string[] = [];
	const state = new IncidentsState(() => "stp_1", (text) => notes.push(text), { drafts: client, wait: async () => {} });
	state.incident = incident;
	return { state, calls, notes };
}

describe("update drafts", () => {
	test("Draft update waits for the agent, then shows the draft", async () => {
		const { state, calls } = fake([row(), ready]);
		await state.draftUpdate();
		expect(calls).toEqual(["request inc_1", "get idrf_1", "get idrf_1"]);
		expect(state.draft?.status).toBe("ready");
		expect(state.draft?.draft?.update).toBe("The API is slow; a fix is rolling out.");
	});

	test("Edit turns the draft into a form, and Accept posts the edits", async () => {
		const { state, calls } = fake();
		await state.draftUpdate();
		state.editDraft();
		expect(state.draftEdit).toEqual({ status: "identified", body: "The API is slow; a fix is rolling out." });
		state.changeDraft({ body: "  Fixed soon.  ", status: "monitoring" });
		// The incident is re-read after posting; the generated client is not reachable in a unit test, so it is refused.
		await state.acceptDraft();
		expect(calls.at(-1)).toBe(`accept idrf_1 {"status":"monitoring","body":"Fixed soon."}`);
		expect(state.draft).toBeNull();
		expect(state.draftEdit).toBeNull();
	});

	test("Accept as written sends no edits; Discard marks it discarded and posts nothing", async () => {
		const accepting = fake();
		await accepting.state.draftUpdate();
		await accepting.state.acceptDraft();
		expect(accepting.calls.at(-1)).toBe("accept idrf_1 {}");

		const discarding = fake();
		await discarding.state.draftUpdate();
		await discarding.state.discardDraft();
		expect(discarding.calls.at(-1)).toBe("discard idrf_1");
		expect(discarding.calls.some((c) => c.startsWith("accept"))).toBe(false);
		expect(discarding.state.draft).toBeNull();
	});

	test("an agent that could not write it says why", async () => {
		const { state, notes } = fake([row({ status: "error", error: "runner offline" })]);
		await state.draftUpdate();
		expect(state.draft?.status).toBe("error");
		expect(notes).toEqual(["runner offline"]);
	});
});
