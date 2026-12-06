// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { appsStatus } from "./apps-status.ts";

type State = "pending" | "fetching" | "building" | "starting" | "running" | "sleeping" | "stopped" | "error";
const app = (name: string, state: State | null, more: { missing?: string[]; noWorktree?: boolean; kind?: string; error?: string } = {}) => ({
	name,
	missing: more.missing ?? [],
	noWorktree: more.noWorktree ?? false,
	spec: { kind: more.kind ?? "service" } as never,
	instance: state ? { state, error: more.error ?? null } : null,
});

describe("the Apps tab's badge", () => {
	test("Live when every app runs or sleeps", () => {
		expect(appsStatus([app("web", "running"), app("db", "sleeping")])).toEqual({ label: "Live", tone: "ok", title: "2 of 2 running" });
		expect(appsStatus([app("web", "running")])?.title).toBe("Running");
	});

	test("Partial when some run and some do not, with what is on its way", () => {
		expect(appsStatus([app("api", "running"), app("web", "building"), app("db", "stopped")])).toEqual({ label: "Partial", tone: "warn", title: "1 of 3 running · web is building" });
		expect(appsStatus([app("api", "running"), app("web", null)])?.label).toBe("Partial");
	});

	test("Offline when none runs", () => {
		expect(appsStatus([app("web", "stopped"), app("api", null)])).toEqual({ label: "Offline", tone: "neutral", title: "0 of 2 running" });
		expect(appsStatus([app("web", "starting")])?.label).toBe("Offline");
	});

	test("Failed whenever one is in error, whatever the others do", () => {
		const status = appsStatus([app("web", "running"), app("api", "error", { error: "\nexit code 1\nstack" }), app("db", "running")]);
		expect(status).toEqual({ label: "Failed", tone: "danger", title: "api failed: exit code 1" });
		expect(appsStatus([app("web", "error"), app("api", "error")])?.title).toBe("2 apps failed");
	});

	test("Offline with the reason while the computer is offline or apps cannot start", () => {
		expect(appsStatus([app("web", "running")], { offline: true })).toEqual({ label: "Offline", tone: "neutral", title: "The computer is offline." });
		expect(appsStatus([app("web", "error")], { blocked: "No computer with hosting" })).toEqual({ label: "Offline", tone: "neutral", title: "No computer with hosting" });
	});

	test("a published port still runs while apps cannot start", () => {
		expect(appsStatus([], { previews: 1, blocked: "No computer with hosting" })).toEqual({ label: "Live", tone: "ok", title: "Running · No computer with hosting" });
		expect(appsStatus([app("web", null)], { previews: 1, blocked: "No computer with hosting" })).toEqual({ label: "Partial", tone: "warn", title: "1 of 2 running · No computer with hosting" });
	});

	test("published previews count as running apps", () => {
		expect(appsStatus([], { previews: 1 })?.label).toBe("Live");
		expect(appsStatus([app("web", "stopped")], { previews: 1 })?.label).toBe("Partial");
	});

	test("no badge when nothing can run on this branch", () => {
		expect(appsStatus([])).toBeNull();
		expect(appsStatus([app("web", "error", { missing: ["web/"] }), app("api", "running", { noWorktree: true })])).toBeNull();
		expect(appsStatus([app("db", "running", { noWorktree: true, kind: "database" })])?.label).toBe("Live");
	});
});
