import { describe, expect, test } from "bun:test";
import type { CheckResult } from "@yard/shared/desktop";
import { checksReady, engineName, type Probe, runChecks } from "./check.ts";
import { dockerDmgUrl, installPlan, WINGET_ALREADY } from "./install.ts";

const GB = 1e9;
const ok = (stdout: string) => ({ code: 0, stdout, stderr: "" });
const no = (stderr: string, code = 1) => ({ code, stdout: "", stderr });

/** A stand-in machine: what each command answers, by its first two words. */
function probe(platform: NodeJS.Platform, answers: Record<string, ReturnType<typeof ok>>, over: Partial<Probe> = {}): Probe {
	return {
		platform,
		cpus: 8,
		memBytes: 16 * 1024 ** 3,
		diskFree: () => 200 * GB,
		// As hostExec answers for a program that is not there.
		run: async (argv) => answers[argv.slice(0, 2).join(" ")] ?? no(`ENOENT: ${argv[0]} not found in $PATH`, 127),
		which: (tool) => (tool === "git" ? "C:\\Program Files\\Git\\cmd\\git.exe" : null),
		...over,
	};
}

const byId = (checks: CheckResult[]) => Object.fromEntries(checks.map((c) => [c.id, c]));
const opts = { dataDir: "C:\\Users\\alex\\yard", mode: "docker" as const, boxImage: "yard-box:latest" };

describe("yard server check", () => {
	test("a clean Windows PC: Docker Desktop and WSL missing, both installable, each with its code", async () => {
		const checks = byId(
			await runChecks(
				probe("win32", {
					"git --version": ok("git version 2.47.0.windows.1"),
					"wsl --status": no("The Windows Subsystem for Linux is not installed. You can install by running 'wsl.exe --install'."),
					"powershell -NoProfile": ok("False True"),
				}),
				opts,
			),
		);
		expect(checks.resources).toMatchObject({ state: "ready", detail: "8 CPUs, 16 GB of memory. Enough for 4 agents at once." });
		expect(checks.git).toMatchObject({ state: "ready" });
		expect(checks.engine).toMatchObject({ state: "missing", install: "docker", error: { code: "YRD-DOCKER-001", fix: "install-docker" } });
		expect(checks.wsl).toMatchObject({ state: "missing", install: "wsl", error: { code: "YRD-WSL-001" } });
		expect(checks.virtualization).toMatchObject({ state: "ready" });
		expect(checks.image).toMatchObject({ state: "skipped" });
		expect(checksReady(Object.values(checks))).toBe(false);
	});

	test("Docker Desktop installed but stopped is YRD-DOCKER-002; virtualization off is YRD-VIRT-001", async () => {
		const checks = byId(
			await runChecks(
				probe("win32", {
					"docker version": no("error during connect: Get \"http://%2F%2F.%2Fpipe%2FdockerDesktopLinuxEngine/v1.47/version\": open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified."),
					"wsl --status": ok("Default Version: 2"),
					"powershell -NoProfile": ok("False False"),
				}),
				opts,
			),
		);
		expect(checks.engine).toMatchObject({ state: "failed", install: null, error: { code: "YRD-DOCKER-002", fix: "start-docker" } });
		expect(checks.engine!.error!.detail).toContain("dockerDesktopLinuxEngine");
		expect(checks.wsl).toMatchObject({ state: "ready" });
		expect(checks.virtualization).toMatchObject({ state: "failed", error: { code: "YRD-VIRT-001" } });
	});

	test("a Mac with OrbStack running and the image built is ready", async () => {
		const checks = await runChecks(probe("darwin", { "docker version": ok("28.3.1\n"), "docker context": ok("orbstack\n"), "docker image": ok("sha256:abc") }), { ...opts, dataDir: "/Users/alex/.yard" });
		expect(byId(checks).engine).toMatchObject({ state: "ready", detail: "OrbStack 28.3.1" });
		expect(byId(checks).image).toMatchObject({ state: "ready" });
		expect(byId(checks).wsl).toBeUndefined();
		expect(checksReady(checks)).toBe(true);
	});

	test("little memory is a warning, a full disk a failure", async () => {
		const checks = byId(await runChecks(probe("darwin", { "docker version": ok("28.3.1"), "docker image": no("No such image") }, { memBytes: 2 * 1024 ** 3, diskFree: () => 3 * GB }), opts));
		expect(checks.resources).toMatchObject({ state: "warn", error: { code: "YRD-MEM-001" } });
		expect(checks.disk).toMatchObject({ state: "failed", error: { code: "YRD-DISK-001" } });
		// A missing image is made by setup: it does not stop "ready".
		expect(checks.image).toMatchObject({ state: "missing" });
	});

	test("without containers, Git is needed and no engine is checked", async () => {
		const checks = byId(await runChecks(probe("win32", {}), { ...opts, mode: "direct" }));
		expect(checks.git).toMatchObject({ state: "missing", install: "git", error: { code: "YRD-GIT-001" } });
		expect(checks.engine).toMatchObject({ state: "skipped" });
		expect(checks.python).toMatchObject({ state: "missing", install: "python", error: { code: "YRD-PY-001" } });
	});

	test("without containers on Windows, Docker, WSL and virtualization are never asked; the Store's python stub is not Python", async () => {
		const asked: string[] = [];
		const checks = await runChecks(
			probe("win32", {}, {
				run: async (argv) => {
					asked.push(argv.join(" "));
					const answers: Record<string, ReturnType<typeof ok>> = { "git --version": ok("git version 2.47.0.windows.1"), "py -3 --version": ok("Python 3.13.1\n") };
					return answers[argv.join(" ")] ?? no("Python was not found; run without arguments to install from the Microsoft Store", 9009);
				},
			}),
			{ ...opts, mode: "direct" },
		);
		expect(byId(checks).python).toMatchObject({ state: "ready", detail: "Python 3.13.1" });
		expect(asked.some((a) => /^(docker|wsl|powershell)/.test(a))).toBe(false);
		expect(checksReady(checks)).toBe(true);
	});

	test("engines are named from their docker context", () => {
		const names = { "desktop-linux": "Docker Desktop", colima: "Colima", "rancher-desktop": "Rancher Desktop", default: "Docker" };
		for (const [context, name] of Object.entries(names)) expect(engineName(context)).toBe(name);
	});
});

describe("yard server install", () => {
	const base = { arch: "arm64", root: false, tmpDir: "/tmp/yard-install-x" };

	test("Windows uses winget, silently, and treats already installed as done", () => {
		const plan = installPlan("docker", { ...base, platform: "win32" });
		expect(plan.ok && plan.steps[0]).toMatchObject({ argv: ["winget", "install", "--id", "Docker.DockerDesktop", "-e", "--silent", "--accept-package-agreements", "--accept-source-agreements", "--disable-interactivity"], elevated: true, okCodes: WINGET_ALREADY });
		expect(installPlan("git", { ...base, platform: "win32" })).toMatchObject({ ok: true, steps: [{ argv: expect.arrayContaining(["Git.Git"]) }] });
		expect(installPlan("wsl", { ...base, platform: "win32", wslPresent: false })).toMatchObject({ ok: true, steps: [{ argv: ["wsl", "--install", "--no-distribution"] }] });
		expect(installPlan("wsl", { ...base, platform: "win32", wslPresent: true })).toMatchObject({ ok: true, steps: [{ argv: ["wsl", "--update"] }] });
	});

	test("a Mac downloads Docker Desktop for its processor and copies it to Applications", () => {
		expect(dockerDmgUrl("arm64")).toBe("https://desktop.docker.com/mac/main/arm64/Docker.dmg");
		expect(dockerDmgUrl("x64")).toBe("https://desktop.docker.com/mac/main/amd64/Docker.dmg");
		const plan = installPlan("docker", { ...base, platform: "darwin" });
		expect(plan.ok && plan.steps.map((s) => s.argv[0])).toEqual(["curl", "hdiutil", "ditto", "hdiutil", "open"]);
		expect(installPlan("git", { ...base, platform: "darwin" })).toMatchObject({ ok: true, steps: [{ argv: ["xcode-select", "--install"] }] });
		expect(installPlan("wsl", { ...base, platform: "darwin" })).toMatchObject({ ok: false, code: "YRD-WSL-001" });
	});

	test("Linux installs Docker Engine through pkexec unless root, and leaves Git to the package manager", () => {
		expect(installPlan("docker", { ...base, platform: "linux" })).toMatchObject({ ok: true, steps: [{ argv: ["pkexec", "sh", "-c", expect.stringContaining("get.docker.com")] }] });
		expect(installPlan("docker", { ...base, platform: "linux", root: true })).toMatchObject({ ok: true, steps: [{ argv: ["sh", "-c", expect.any(String)] }] });
		expect(installPlan("git", { ...base, platform: "linux" })).toMatchObject({ ok: false, code: "YRD-GIT-001" });
	});
});
