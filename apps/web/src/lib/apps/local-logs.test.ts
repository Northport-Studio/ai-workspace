// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { ndjsonLines, streamLocalLogs } from "./local-logs.ts";

describe("ndjsonLines", () => {
	test("a line cut between chunks waits for its rest; heartbeats and junk pass by", () => {
		const got: unknown[] = [];
		const split = ndjsonLines((value) => got.push(value));
		split.push('{"lines":[{"seq":1');
		expect(got).toEqual([]);
		split.push(',"text":"a"}]}\n{}\nnot json\n{"lines":[]}\n');
		expect(got).toEqual([{ lines: [{ seq: 1, text: "a" }] }, {}, { lines: [] }]);
	});
});

describe("streamLocalLogs", () => {
	test("outside Yard for desktop it asks for nothing, so the drawer reads the API", async () => {
		let fetched = false;
		const opened = await streamLocalLogs(
			{ workspaceId: "ws_1", containerId: "ctr_1", app: { repo: "atlas", name: "web" }, onLines: () => {}, signal: new AbortController().signal },
			(async () => {
				fetched = true;
				return new Response();
			}) as unknown as typeof fetch,
		);
		expect(opened).toBe(false);
		expect(fetched).toBe(false);
	});
});
