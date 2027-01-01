// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { hasReferenceLine } from "./reference-shown.ts";
import { appEmbed, runEmbed, type AppEmbedRow, type RunEmbedRow } from "./object-embeds.ts";

const NOW = Date.parse("2027-01-01T12:00:00Z");
const run = (over: Partial<RunEmbedRow> = {}): RunEmbedRow => ({ id: "run_1", number: 12, kind: "test", title: "Fix the door", status: "succeeded", queuedAt: null, startedAt: "2027-01-01T10:00:00Z", endedAt: "2027-01-01T10:00:41Z", durationMs: 41_000, testsPassed: 12, testsFailed: 0, ...over });
const app = (over: Partial<AppEmbedRow> = {}): AppEmbedRow => ({ id: "app_1", title: "Shed site", name: "shed", projectName: "Shed", status: "live", url: "https://shed.apps.example", error: null, updatedAt: "2027-01-01T11:00:00Z", ...over });

describe("runEmbed", () => {
	test("a finished run: its number and title, kind, time and tests, a tone, Open", () => {
		expect(runEmbed(run(), "/acme/shed/runs/run_1", NOW)).toEqual({ id: "run_1", kind: "run", icon: "activity", label: "Run", title: "Run #12: Fix the door", meta: "Tests · 41s · 12 passed · 2h ago", status: "Succeeded", tone: "ok", href: "/acme/shed/runs/run_1" });
	});

	test("a failed run says why, a running one has no duration, no page means no href", () => {
		const failed = runEmbed(run({ status: "failed", testsPassed: 3, testsFailed: 2, diagnosis: { cause: "test", text: "2 tests failed in door.test.ts", fixes: [] } }), null, NOW);
		expect(failed).toMatchObject({ status: "Failed", tone: "danger", text: "2 tests failed in door.test.ts", meta: "Tests · 41s · 3 passed, 2 failed · 2h ago" });
		expect(failed.href).toBeUndefined();
		const going = runEmbed(run({ status: "running", kind: "agent", title: "", endedAt: null, durationMs: 5000, testsPassed: null, testsFailed: null }), "/r", NOW);
		expect(going).toMatchObject({ title: "Run #12", meta: "Agent turn · 2h ago", status: "Running", tone: "info" });
	});
});

describe("appEmbed", () => {
	test("a live app: title, project and address, Live", () => {
		expect(appEmbed(app(), "/acme/shed/apps/app_1", NOW)).toEqual({ id: "app_1", kind: "app", icon: "app-window", label: "App", title: "Shed site", meta: "Shed · shed.apps.example · updated 1h ago", status: "Live", tone: "ok", href: "/acme/shed/apps/app_1" });
	});

	test("a crashing app shows its error; one with no address or title uses its name", () => {
		expect(appEmbed(app({ status: "crashing", error: "exit 1: port in use", url: null, title: "" }), null, NOW)).toMatchObject({ title: "shed", meta: "Shed · updated 1h ago", status: "Crashing", tone: "danger", text: "exit 1: port in use" });
		expect(appEmbed(app({ status: "stopped" }), null, NOW)).toMatchObject({ status: "Stopped", tone: "neutral" });
	});
});

describe("a reference pasted into a doc", () => {
	test("alone on its line it is read as Markdown (its card); inside a sentence, or plain words, stay text", () => {
		expect(hasReferenceLine("[[run:run_1]](Nightly tests)")).toBe(true);
		expect(hasReferenceLine("Before\n\n[[app:app_1]](Shed site)\n")).toBe(true);
		expect(hasReferenceLine("See [[run:run_1]](the run) today")).toBe(false);
		expect(hasReferenceLine("Just words")).toBe(false);
	});
});
