// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { ConversationMessageRun } from "@yard/shared/contract";
import { askRunCard, runConcerns } from "./ask-run-card.ts";

const run = (over: Partial<ConversationMessageRun> = {}): ConversationMessageRun => ({
	id: "run_1",
	number: 14,
	title: "Research for LTN-12",
	status: "succeeded",
	research: [
		{ id: "res_csm", title: "Cascaded shadow maps", layer: "topic", version: 3, docId: "doc_csm", homeProjectId: "p-ltn" },
		{ id: "res_gi", title: "Global illumination", layer: "foundation", version: 1, docId: "doc_gi", homeProjectId: "p-lib" },
	],
	...over,
});
const at = { org: "northport", scope: "LTN", projectId: "p-ltn", keyOf: (id: string) => (id === "p-ltn" ? "LTN" : null) };
const agent = { label: "Claude · Alex's agent", provider: "claude", read: [] };

describe("Ask run card", () => {
	test("the run, linking to its page, with the research it used as chips to each doc", () => {
		const card = askRunCard({ agent, run: run() }, at)!;
		expect(card).toMatchObject({ title: "Research for LTN-12", status: "done", sub: "Run #14 · 2 research docs used", href: "/northport/LTN/runs/run_1" });
		expect(card.agent.title).toBe("Claude Code");
		expect(card.research).toEqual([
			{ id: "res_csm", title: "Cascaded shadow maps", href: "/northport/LTN/docs/doc_csm", label: "Topic · v3" },
			// Org research in the library project (no key): the doc opens with its home.
			{ id: "res_gi", title: "Global illumination", href: "/northport/LTN/docs/doc_gi?home=p-lib", label: "Overview · v1" },
		]);
	});

	test("statuses, a run without research, and no run", () => {
		expect(askRunCard({ agent, run: run({ status: "running", research: [] }) }, at)).toMatchObject({ status: "running", sub: "Run #14", research: [] });
		expect(askRunCard({ agent, run: run({ status: "queued" }) }, at)!.status).toBe("waiting");
		expect(askRunCard({ agent, run: run({ status: "cancelled" }) }, at)!.status).toBe("failed");
		expect(askRunCard({ agent, run: run({ status: "warning", title: "" }) }, at)).toMatchObject({ status: "done", title: "Run #14" });
		expect(askRunCard({ agent, run: null }, at)).toBeNull();
		expect(askRunCard({ agent: null }, at)).toBeNull();
	});

	test("a run event reads the conversation again for its run, or for a fresh answer with none yet", () => {
		const now = Date.parse("2027-01-01T12:00:00Z");
		const answer = { byAgent: true, run: run(), createdAt: "2027-01-01T11:00:00Z" };
		const question = { byAgent: false, run: null, createdAt: "2027-01-01T11:59:00Z" };
		expect(runConcerns([question, answer], "run_1", now)).toBe(true);
		expect(runConcerns([question, answer], "run_2", now)).toBe(false);
		expect(runConcerns([{ byAgent: true, run: null, createdAt: "2027-01-01T11:58:00Z" }], "run_9", now)).toBe(true);
		expect(runConcerns([{ byAgent: true, run: null, createdAt: "2027-01-01T10:00:00Z" }], "run_9", now)).toBe(false);
	});
});
