import { describe, expect, test } from "bun:test";
import { commandChain, failureCause, headerLine, lastErrorLine, type PreflightInput, preflight, prompt, resumeSkips, stepLine, tildePath, yesNoPrompt } from "./setup-steps.ts";

describe("the guided setup", () => {
	test("steps are numbered and aligned, marked done, failed or waiting", () => {
		expect(stepLine("Token", "done", "checked and saved")).toBe("  2. Token          ✓ checked and saved");
		expect(stepLine("Online", "failed", "this computer did not come online")).toBe("  7. Online         ✗ this computer did not come online");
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
			cause: expect.stringContaining("refused this computer's token"),
			fix: expect.stringContaining("yard runner config set token"),
		});
		expect(failureCause({ exitCode: 78, logs: ["this computer is not enrolled. Run: yard runner up --token <token> [--server <url>]"], timedOut: false, waitSeconds: 90, dataDirFlag: " --data-dir /srv/b" })).toEqual({
			cause: "this computer is not enrolled: no token is saved for it",
			fix: "yard runner up --token <token> --data-dir /srv/b",
			code: "YRD-TOKEN-001",
		});
		expect(failureCause({ exitCode: 78, logs: [], timedOut: false, waitSeconds: 90 }).cause).toContain("exit code 78");
	});

	test("a data directory of another runner, and a crash with its last error line", () => {
		expect(failureCause({ exitCode: 78, logs: journal({ level: "error", tag: "data_dir_owned_by_other_runner", note: "/var/lib/yard belongs to computer rnr_a" }), timedOut: false, waitSeconds: 90 }).fix).toContain("adopt-data-dir");
		const crash = failureCause({ exitCode: 1, logs: [...journal({ level: "info", tag: "runner_starting" }, { level: "error", tag: "uncaught", error: "EACCES: permission denied, open '/var/lib/yard/state'" }), "yard-runner.service: Main process exited, code=exited, status=1/FAILURE"], timedOut: false, waitSeconds: 90 });
		expect(crash.cause).toBe("the computer stopped with exit code 1: yard-runner.service: Main process exited, code=exited, status=1/FAILURE");
		expect(lastErrorLine(journal({ level: "error", tag: "uncaught", error: "boom" }, { level: "info", tag: "fine" }))).toBe("uncaught: boom");
	});

	test("no connection in time names the wait and the last error", () => {
		const late = failureCause({ exitCode: null, logs: journal({ level: "warn", tag: "link_closed", reason: "Failed to connect" }), timedOut: true, waitSeconds: 90 });
		expect(late.cause).toBe("it did not connect within 90 s");
		expect(late.fix).toContain("yard runner service logs -f");
	});
});

describe("questions and the header", () => {
	test("every question shows its default and says what Enter does, in one style", () => {
		expect(prompt("Data directory  ~/.yard", "Enter to keep, or type a path")).toBe("Data directory  ~/.yard  (Enter to keep, or type a path): ");
		expect(prompt("Mode  1) Docker   2) Direct", "Enter for 1")).toBe("Mode  1) Docker   2) Direct  (Enter for 1): ");
		expect(yesNoPrompt("Run as a background service, started at boot?")).toBe("Run as a background service, started at boot? (Enter for yes, n for no): ");
	});

	test("paths under the home directory are shown as ~/…, and the header names the build and the account", () => {
		expect(tildePath("/home/runner-nps/.yard", "/home/runner-nps")).toBe("~/.yard");
		expect(tildePath("/home/runner-nps", "/home/runner-nps/")).toBe("~");
		expect(tildePath("/home/runner-npsx/.yard", "/home/runner-nps")).toBe("/home/runner-npsx/.yard");
		expect(tildePath("/var/lib/yard", "/")).toBe("/var/lib/yard");
		expect(headerLine({ version: "0.12.2", exe: "/home/runner-nps/.yard/bin/yard", user: "runner-nps", host: "debian-server-hel-1", home: "/home/runner-nps" })).toBe("Setting up Yard on this computer · yard 0.12.2 (~/.yard/bin/yard) · runner-nps@debian-server-hel-1");
	});
});

describe("the pre-flight, before the token is asked for", () => {
	const fine: PreflightInput = { user: "runner-nps", home: "/home/runner-nps", cwd: "/home/runner-nps", cwdEnterable: true, dockerGroup: { listed: true, active: true }, docker: true, userSession: { ok: true, service: true } };

	test("a session that is fine says nothing", () => {
		expect(preflight(fine)).toEqual([]);
		expect(preflight({ ...fine, dockerGroup: null, userSession: null })).toEqual([]);
	});

	test("su from /root: the directory it cannot enter is named, and that it works in the home directory instead", () => {
		const notes = preflight({ ...fine, cwd: "/root", cwdEnterable: false });
		expect(notes).toHaveLength(1);
		expect(notes[0]![0]).toBe("runner-nps cannot enter /root: working in ~ instead.");
	});

	test("in the docker group, but this shell predates it: log in again (only in Docker mode)", () => {
		const notes = preflight({ ...fine, dockerGroup: { listed: true, active: false } });
		expect(notes[0]!.join("\n")).toContain("su - runner-nps");
		expect(notes[0]!.join("\n")).not.toContain("usermod");
		expect(preflight({ ...fine, dockerGroup: { listed: true, active: false }, docker: false })).toEqual([]);
		expect(preflight({ ...fine, dockerGroup: { listed: false, active: false } })).toEqual([]);
	});

	test("no systemd user session that could be started: the root command, up front; with --no-service only a note", () => {
		const notes = preflight({ ...fine, userSession: { ok: false, service: true } });
		expect(notes[0]![0]).toContain("No systemd user session for runner-nps");
		expect(notes[0]!.join("\n")).toContain("loginctl enable-linger runner-nps");
		const note = preflight({ ...fine, userSession: { ok: false, service: false } });
		expect(note).toHaveLength(1);
		expect(note[0]).toHaveLength(1);
		expect(note[0]![0]).toStartWith("(");
	});
});

describe("commands to run in a row", () => {
	test("joined with && for sh, and with ; for PowerShell 5, which does not know &&", () => {
		const steps = ["yard runner service stop", "yard runner adopt-data-dir --yes", "yard runner up --token <token> --replace"];
		expect(commandChain(steps, "linux")).toBe("yard runner service stop && yard runner adopt-data-dir --yes && yard runner up --token <token> --replace");
		expect(commandChain(steps, "win32")).toBe("yard runner service stop; yard runner adopt-data-dir --yes; yard runner up --token <token> --replace");
		expect(commandChain(steps, "win32")).not.toContain("&&");
	});
});
