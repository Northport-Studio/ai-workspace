// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { AgentItemResult } from "@yard/shared/contract";
import { DocWork, type DocWorkClient } from "./start-from-selection.svelte.ts";

const result = (over: Partial<AgentItemResult> = {}): AgentItemResult => ({ itemId: "itm_53", key: "SHED-53", title: "Plan from Recorder spec", work: null, notStarted: null, ...over });

function setup(client: Partial<DocWorkClient> = {}) {
	const calls: unknown[] = [];
	const said: { text: string; action?: { label: string; run: () => void } }[] = [];
	const opened: string[] = [];
	const full: DocWorkClient = {
		start: async (...a) => (calls.push(["start", ...a]), result()),
		issue: async (...a) => (calls.push(["issue", ...a]), result({ title: "Record in stereo", key: "SHED-54", itemId: "itm_54" })),
		trash: async (id) => void calls.push(["trash", id]),
		...client,
	};
	const work = new DocWork(() => ({ project: "prj_shed", doc: "doc_rec", title: "Recorder spec" }), { client: full, notify: (text, _tone, action) => said.push({ text, action }), open: (k) => opened.push(k) });
	return { work, calls, said, opened };
}

describe("doc Start work (A32)", () => {
	test("Start work asks for a plan and says Claude is on it", async () => {
		const { work, calls, said, opened } = setup();
		await work.start("plan");
		expect(calls).toEqual([["start", "prj_shed", "doc_rec", { kind: "plan", title: "Recorder spec", planFirst: true }]]);
		expect(said[0]!.text).toBe("Claude is turning Recorder spec into a plan");
		said[0]!.action!.run();
		expect(opened).toEqual(["SHED-53"]);
	});

	test("Make a prototype asks for kind prototype", async () => {
		const { work, calls, said } = setup();
		await work.start("prototype");
		expect((calls[0] as unknown[])[3]).toMatchObject({ kind: "prototype" });
		expect(said[0]!.text).toContain("prototype from Recorder spec");
	});

	test("an offline computer keeps the item and says so", async () => {
		const { work, said } = setup({ start: async () => result({ notStarted: { code: "runner_offline", message: "The project's computer is offline." } }) });
		await work.start("plan");
		expect(said[0]!.text).toContain("Made SHED-53");
		expect(said[0]!.text).toContain("offline");
	});

	test("Create issue on a selection, with Undo", async () => {
		const { work, calls, said } = setup();
		expect(await work.selectionActions()!.task!("Record in stereo")).toBeNull();
		expect(said[0]!.text).toBe("Created SHED-54 from the selection");
		expect(said[0]!.action!.label).toBe("Undo");
		said[0]!.action!.run();
		await Promise.resolve();
		expect(calls.at(-1)).toEqual(["trash", "itm_54"]);
	});
});
