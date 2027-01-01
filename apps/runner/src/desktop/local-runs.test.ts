import { describe, expect, test } from "bun:test";
import { appToRun, LocalRuns, type RunApp, toLocalRun } from "./local-runs.ts";

const app = (id: string, runner: string | null, status: RunApp["status"] = "live"): RunApp => ({ id, projectId: `ws_${id}`, title: id, url: `https://${id}.example.test`, status, runsOn: runner ? { id: runner } : null, updatedAt: "2026-12-30T10:00:00.000Z" });

describe("local runs", () => {
	test("an app's status in the Run page's words; only a live one has an address", () => {
		expect(toLocalRun(app("a", "r", "deploying"))).toMatchObject({ state: "starting", url: null });
		expect(toLocalRun(app("a", "r", "crashing"))).toMatchObject({ state: "failed", note: "It stopped answering" });
		expect(toLocalRun(app("a", "r"), "playtest")).toMatchObject({ state: "running", kind: "playtest", url: "https://a.example.test" });
		expect(appToRun([app("a", null, "stopped"), app("b", null)])?.id).toBe("b");
	});

	test("lists only the apps on this computer's runner, across the account's orgs", async () => {
		const runs = new LocalRuns(
			{ orgApps: async (org) => (org === "np" ? [app("here", "me"), app("there", "box")] : [app("other", "me")]), projectApps: async () => [], move: async () => app("x", "me"), wake: async () => app("x", "me"), stop: async () => app("x", "me") },
			() => "me",
			() => ["np", "acme"],
		);
		await runs.refresh();
		expect(runs.list().map((r) => r.id)).toEqual(["here", "other"]);
	});

	test("not connected: nothing listed, nothing started", async () => {
		const runs = new LocalRuns({} as never, () => null, () => []);
		await runs.refresh();
		expect(runs.list()).toEqual([]);
		await expect(runs.start("ws_a")).rejects.toThrow(/not connected/);
	});
});
