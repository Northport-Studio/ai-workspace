/* W43: a run's artifacts open and download through `GET /v1/runs/{id}/artifact`. */
// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { RunPage } from "./run.svelte.ts";
import { runArtifactUrl, type RunApi } from "./runs-api.ts";

const base: RunApi = { detail: async () => Promise.reject(new Error("unused")), fix: async () => Promise.reject(new Error("unused")) };

describe("run artifacts", () => {
	test("the address names the run and the path, and asks to save only for Download", () => {
		const shown = new URL(runArtifactUrl("run_1", "report/out file.txt"));
		expect(shown.pathname).toBe("/v1/runs/run_1/artifact");
		expect(shown.searchParams.get("path")).toBe("report/out file.txt");
		expect(shown.searchParams.has("download")).toBe(false);
		expect(new URL(runArtifactUrl("run_1", "a.png", true)).searchParams.get("download")).toBe("1");
	});

	test("the page links each artifact through its client, and not at all without one", () => {
		const page = new RunPage({ ...base, artifactUrl: (id, path, download) => `${id}|${path}|${download ? 1 : 0}` }, () => "run_9");
		expect(page.artifactHref("out.txt")).toBe("run_9|out.txt|0");
		expect(page.artifactHref("out.txt", true)).toBe("run_9|out.txt|1");
		expect(new RunPage(base, () => "run_9").artifactHref("out.txt")).toBeNull();
		expect(new RunPage({ ...base, artifactUrl: runArtifactUrl }, () => null).artifactHref("out.txt")).toBeNull();
	});
});
