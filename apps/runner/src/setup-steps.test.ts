import { describe, expect, test } from "bun:test";
import { failureCause, lastErrorLine, resumeSkips, stepLine } from "./setup-steps.ts";

describe("the guided setup", () => {
	test("steps are numbered and aligned, marked done, failed or waiting", () => {
		expect(stepLine("Token", "done", "checked and saved")).toBe("  2. Token          ✓ checked and saved");
		expect(stepLine("Online", "failed", "the runner did not come online")).toBe("  7. Online         ✗ the runner did not come online");
		expect(stepLine("Data directory", "waiting", "x")).toBe("  1. Data directory … x");
	});

	test("run again, it does not ask again for what was saved", () => {
		expect(resumeSkips({ token: false, mode: null, service: false })).toEqual([]);
		// Failed at Docker after the token was saved (the case that lost the token before).
		expect(resumeSkips({ token: true, mode: "docker", service: false })).toEqual(["Data directory", "Token", "Mode"]);
		expect(resumeSkips({ token: true, mode: "direct", service: true })).toContain("Service");
	});
});

describe("why a service did not come online", () => {
	const journal = (...lines: object[]) => lines.map((l) => JSON.stringify({ t: "2026-10-05T10:00:00.000Z", ...l }));

	test("exit code 78 from a refused token, or from a runner that was never enrolled", () => {
		expect(failureCause({ exitCode: 78, logs: journal({ level: "error", tag: "link_fatal", code: 4001, reason: "token rejected" }, { level: "error", tag: "x", error: "the API rejected this runner's token" }), timedOut: false, waitSeconds: 90 })).toMatchObject({
			cause: expect.stringContaining("refused this runner's token"),
			fix: expect.stringContaining("yard runner config set token"),
		});
		expect(failureCause({ exitCode: 78, logs: ["this runner is not enrolled. Run: yard runner up --token <token> [--api <url>]"], timedOut: false, waitSeconds: 90, dataDirFlag: " --data-dir /srv/b" })).toEqual({
			cause: "this runner is not enrolled: no token is saved for it",
			fix: "yard runner up --token <token> --data-dir /srv/b",
		});
		expect(failureCause({ exitCode: 78, logs: [], timedOut: false, waitSeconds: 90 }).cause).toContain("exit code 78");
	});

	test("a data directory of another runner, and a crash with its last error line", () => {
		expect(failureCause({ exitCode: 78, logs: journal({ level: "error", tag: "data_dir_owned_by_other_runner", note: "/var/lib/yard belongs to runner rnr_a" }), timedOut: false, waitSeconds: 90 }).fix).toContain("adopt-data-dir");
		const crash = failureCause({ exitCode: 1, logs: [...journal({ level: "info", tag: "runner_starting" }, { level: "error", tag: "uncaught", error: "EACCES: permission denied, open '/var/lib/yard/state'" }), "yard-runner.service: Main process exited, code=exited, status=1/FAILURE"], timedOut: false, waitSeconds: 90 });
		expect(crash.cause).toBe("the runner stopped with exit code 1: yard-runner.service: Main process exited, code=exited, status=1/FAILURE");
		expect(lastErrorLine(journal({ level: "error", tag: "uncaught", error: "boom" }, { level: "info", tag: "fine" }))).toBe("uncaught: boom");
	});

	test("no connection in time names the wait and the last error", () => {
		const late = failureCause({ exitCode: null, logs: journal({ level: "warn", tag: "link_closed", reason: "Failed to connect" }), timedOut: true, waitSeconds: 90 });
		expect(late.cause).toBe("it did not connect within 90 s");
		expect(late.fix).toContain("yard runner service logs -f");
	});
});
