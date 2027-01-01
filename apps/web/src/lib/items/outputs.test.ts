// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { CommentThread } from "@yard/shared/contract";
import type { RunCardView } from "#lib/runs/run-card.ts";
import { ItemOutputsView, latestTests, outputSets, projectRecordings, recordingBody, recordingComments, type OutputsApi } from "./outputs.svelte.ts";

/* W13: the Outputs tab's report, screenshot sets, recordings with comments at times, last tests, and Capture. */

const thread = (id: string, body: string, at = 4.2, kind: "time" | "point" = "time"): CommentThread =>
	({
		id,
		workspaceId: "ws_1",
		containerId: null,
		anchor: kind === "time" ? { kind: "time", at } : { kind: "point", x: 0, y: 0 },
		resolved: false,
		resolvedBy: null,
		createdAt: "2026-12-30T12:00:00Z",
		comments: [{ id: `${id}_c`, body, author: { id: "u_1", name: "Sam" } }],
		sent: null,
	}) as unknown as CommentThread;

describe("projectRecordings", () => {
	test("keeps videos under the screenshot and upload folders, newest name first", () => {
		const paths = [".yard/screenshots/recording-1.webm", ".yard/screenshots/recording-2.webm", ".yard/screenshots/home.png", "uploads/demo.mp4", "src/clip.webm"];
		expect(projectRecordings(paths)).toEqual([".yard/screenshots/recording-2.webm", ".yard/screenshots/recording-1.webm", "uploads/demo.mp4"]);
	});
});

describe("outputSets", () => {
	test("loads each shot from where the browser reads it", () => {
		const sets = outputSets([".yard/screenshots/home.png"], (p) => `/files/${p}`);
		expect(sets.length).toBe(1);
		expect(sets[0]?.shots[0]?.src).toBe("/files/.yard/screenshots/home.png");
	});
	test("no screenshots, no sets", () => {
		expect(outputSets(["src/a.ts"], (p) => p)).toEqual([]);
	});
});

describe("recording comments", () => {
	test("the body names the recording", () => {
		expect(recordingBody(".yard/screenshots/recording-1.webm", "  the menu jumps ")).toBe("[recording-1.webm] the menu jumps");
	});
	test("only time threads about this recording, without the tag", () => {
		const threads = [thread("t1", "[recording-1.webm] the menu jumps", 3.5), thread("t2", "[recording-2.webm] other"), thread("t3", "[recording-1.webm] a pin", 0, "point"), thread("t4", "no tag")];
		expect(recordingComments(threads, ".yard/screenshots/recording-1.webm")).toEqual([{ id: "t1", at: 3.5, author: "Sam", text: "the menu jumps" }]);
	});
});

describe("latestTests", () => {
	test("the newest turn that ran tests", () => {
		const card = (passed: number) => ({ tests: { passed, failed: 0, failures: [] } }) as unknown as RunCardView;
		expect(latestTests([card(1), null, card(5), { tests: null } as unknown as RunCardView])?.passed).toBe(5);
		expect(latestTests([null])).toBeNull();
	});
});

function fake(over: Partial<OutputsApi> = {}) {
	const calls: string[] = [];
	const api: OutputsApi = {
		files: async () => [".yard/screenshots/home.png", ".yard/screenshots/recording-1.webm"],
		report: async () => "# Done\n\nFixed the parser.",
		capture: async (_ws, body) => (calls.push(`capture ${body.mode} ${body.width}`), { path: ".yard/screenshots/new.png", warnings: [] }),
		record: async (_ws, body) => (calls.push(`record ${body.url} ${body.seconds}`), { path: ".yard/screenshots/recording-2.webm", warnings: ["slow page"] }),
		fileUrl: (_ws, path) => `/f/${path}`,
		threads: async () => [thread("t1", "[recording-1.webm] jumps", 2)],
		comment: async (_id, at, body) => (calls.push(`comment ${at} ${body}`), thread("t9", body, at)),
		...over,
	};
	return { api, calls };
}

const target = { workspaceId: "ws_1", container: "fix-parser", containerId: "ctr_1", objectId: "obj_1", reportAt: "2026-12-30T12:00:00Z" };

describe("ItemOutputsView", () => {
	test("load reads files, the report and the recordings' comments", async () => {
		const { api } = fake();
		const view = new ItemOutputsView(api, () => target);
		await view.load();
		expect(view.loaded).toBe(true);
		expect(view.reportState).toBe("read");
		expect(view.reportParts?.title).toBe("Done");
		expect(view.recordings.map((r) => [r.title, r.comments.length])).toEqual([["recording-1.webm", 1]]);
		expect(view.sets.length).toBe(1);
	});

	test("no report written: none, and it is not asked for", async () => {
		const { api } = fake({ report: async () => { throw new Error("asked"); } });
		const view = new ItemOutputsView(api, () => ({ ...target, reportAt: null }));
		await view.load();
		expect(view.reportState).toBe("none");
	});

	test("reading the same box again keeps the report and shots on screen; another box starts empty", async () => {
		const texts = ["# One\n\nFirst.", "# Two\n\nSecond."];
		const { api } = fake({ report: async () => texts.shift() ?? null });
		let now: { [K in keyof typeof target]: string } = target;
		const view = new ItemOutputsView(api, () => now);
		await view.load();
		const again = view.load();
		expect([view.reportState, view.reportParts?.title, view.sets.length, view.loaded]).toEqual(["read", "One", 1, true]);
		await again;
		expect(view.reportParts?.title).toBe("Two");
		now = { ...target, containerId: "ctr_2" };
		const other = view.load();
		expect([view.reportState, view.report, view.sets.length, view.loaded]).toEqual(["loading", null, 0, false]);
		await other;
	});

	test("record adds the new recording and shows its warnings", async () => {
		const { api, calls } = fake();
		const view = new ItemOutputsView(api, () => target);
		await view.load();
		view.setForm({ url: " http://localhost:5173 ", seconds: 8 });
		expect(await view.capture("record")).toBe(true);
		expect(calls).toEqual(["record http://localhost:5173 8"]);
		expect(view.recordings.map((r) => r.title)).toEqual(["recording-2.webm", "recording-1.webm"]);
		expect(view.form.warnings).toEqual(["slow page"]);
		expect(view.form.busy).toBeNull();
	});

	test("a failed screenshot says why and frees the form", async () => {
		const { api } = fake({ capture: async () => { throw new Error("the page did not load"); } });
		const view = new ItemOutputsView(api, () => target);
		view.setForm({ viewport: "phone" });
		expect(await view.capture("url")).toBe(false);
		expect(view.form.error).toBe("the page did not load");
		expect(view.form.busy).toBeNull();
	});

	test("comment at a time tags the body and keeps the thread", async () => {
		const { api, calls } = fake();
		const view = new ItemOutputsView(api, () => target);
		await view.load();
		expect(await view.comment(".yard/screenshots/recording-1.webm", 12.345, "the toast overlaps")).toBe(true);
		expect(calls).toEqual(["comment 12.3 [recording-1.webm] the toast overlaps"]);
		expect(view.recordings[0]?.comments.map((c) => c.at)).toEqual([2, 12.3]);
		expect(await view.comment(".yard/screenshots/recording-1.webm", 1, "   ")).toBe(false);
	});
});
