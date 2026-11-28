import { describe, expect, test } from "bun:test";
import { dockerErrorCode, RUNNER_ERROR_CODES, RUNNER_ERRORS, runnerError, runnerErrorGuide, windowsToolErrorCode } from "./runner-errors.ts";

describe("the runner error catalog", () => {
	test("codes are stable-looking, unique, and each has its own guide", () => {
		for (const code of RUNNER_ERROR_CODES) expect(code).toMatch(/^YRD-[A-Z]+-\d{3}$/);
		const slugs = Object.values(RUNNER_ERRORS).map((e) => e.slug);
		expect(new Set(slugs).size).toBe(slugs.length);
		for (const slug of slugs) expect(slug).toMatch(/^troubleshooting\/[a-z0-9-]+$/);
	});

	test("every Docker problem the setup tells apart has a code", () => {
		expect(dockerErrorCode("ok")).toBeNull();
		for (const p of ["cli-missing", "cannot-exec", "daemon-down", "no-permission", "group-not-active", "unknown"] as const) expect(dockerErrorCode(p)).toMatch(/^YRD-DOCKER-/);
		expect(dockerErrorCode("daemon-down")).toBe("YRD-DOCKER-002");
		expect(windowsToolErrorCode("Python 3")).toBe("YRD-PY-001");
		expect(windowsToolErrorCode("Git for Windows")).toBe("YRD-GIT-001");
	});

	test("a report carries the fix and an absolute guide, or a path for the web app", () => {
		expect(runnerError("YRD-DOCKER-001", "docker: not found")).toMatchObject({ fix: "install-docker", guide: "https://useyard.app/docs/troubleshooting/docker-not-installed", detail: "docker: not found" });
		expect(runnerErrorGuide("YRD-WSL-001", "")).toBe("/docs/troubleshooting/wsl");
	});
});
