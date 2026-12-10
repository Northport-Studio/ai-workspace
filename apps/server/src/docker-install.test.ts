import { describe, expect, test } from "bun:test";
import { DIRECT_HINT, type DockerPlan, type DockerSituation, dockerGroup, dockerPlan, dockerProblem, ENABLE_DOCKER, yes } from "./docker-install.ts";

const failed = (plan: DockerPlan) => {
	if (plan.action !== "fail") throw new Error(`expected a failure, got ${plan.action}`);
	return plan;
};

/** What `yard server up` does about a missing, stopped or unusable Docker, per platform, account and flag. */
describe("diagnosing Docker", () => {
	test("docker version tells the missing CLI, the stopped daemon and a socket this account may not use apart", () => {
		expect(dockerProblem({ code: 0, stdout: "29.0.1\n", stderr: "" })).toBe("ok");
		// What hostExec returns when the program is on no PATH folder, and what Bun says.
		expect(dockerProblem({ code: 127, stdout: "", stderr: "ENOENT: docker not found in $PATH" })).toBe("cli-missing");
		expect(dockerProblem({ code: 127, stdout: "", stderr: 'Executable not found in $PATH: "docker"' })).toBe("cli-missing");
		expect(dockerProblem({ code: 1, stdout: "\n", stderr: "Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?" })).toBe("daemon-down");
		// Docker 29.9 (checked against the real CLI with no daemon).
		expect(dockerProblem({ code: 1, stdout: "\n", stderr: "failed to connect to the docker API at unix:///var/run/docker.sock; check if the path is correct and if the daemon is running: dial unix /var/run/docker.sock: connect: no such file or directory\n" })).toBe("daemon-down");
		expect(dockerProblem({ code: 1, stdout: "", stderr: "permission denied while trying to connect to the Docker daemon socket at unix:///var/run/docker.sock" })).toBe("no-permission");
		// Docker 29 words it differently.
		expect(dockerProblem({ code: 1, stdout: "", stderr: "permission denied while trying to connect to the docker API at unix:///var/run/docker.sock" })).toBe("no-permission");
	});

	test("a docker that cannot be started is never a daemon that is down (the incident: EACCES, posix_spawn)", () => {
		const spawn = { code: 126, stdout: "", stderr: "EACCES: permission denied, posix_spawn '/usr/bin/docker' (program /usr/bin/docker, working directory /root)" };
		expect(dockerProblem(spawn)).toBe("cannot-exec");
		expect(dockerProblem({ code: 1, stdout: "", stderr: "EACCES: permission denied, posix_spawn 'docker'" })).toBe("cannot-exec");
		const plan = failed(dockerPlan({ problem: "cannot-exec", platform: "linux", root: false, tty: true, flag: undefined, user: "runner-nps", dockerPath: "/usr/bin/docker", cwd: "/root", cwdEnterable: false }));
		expect(plan.headline).toBe("could not start docker at /usr/bin/docker");
		expect(plan.lines[0]).toBe('you are in /root, which runner-nps cannot enter: run "cd ~", or log in with "su - runner-nps"');
		expect([plan.headline, ...plan.lines, plan.next].join("\n")).not.toMatch(/daemon|systemctl/);
	});

	test("anything else is shown as docker said it, with no guessed fix", () => {
		expect(dockerProblem({ code: 1, stdout: "", stderr: "context \"remote\" does not exist" })).toBe("unknown");
		const plan = failed(dockerPlan({ problem: "unknown", platform: "linux", root: true, tty: true, flag: undefined, error: 'context "remote" does not exist' }));
		expect(plan.lines[0]).toBe('docker said: context "remote" does not exist');
		expect(plan.lines.join("\n")).not.toMatch(/usermod|systemctl|get\.docker/);
	});

	test("an account in the docker group whose shell predates it is told to log in again, not to run usermod", () => {
		const group = "root:x:0:\nsudo:x:27:alex\ndocker:x:998:runner-nps,alex\n";
		expect(dockerGroup(group, "runner-nps", [1001])).toEqual({ listed: true, active: false });
		expect(dockerGroup(group, "runner-nps", [1001, 998])).toEqual({ listed: true, active: true });
		expect(dockerGroup(group, "bob", [1001])).toEqual({ listed: false, active: false });
		expect(dockerGroup("root:x:0:\n", "bob", [])).toBeNull();
		const refused = { code: 1, stdout: "", stderr: "permission denied while trying to connect to the Docker daemon socket at unix:///var/run/docker.sock" };
		expect(dockerProblem(refused, { listed: true, active: false })).toBe("group-not-active");
		expect(dockerProblem(refused, { listed: false, active: false })).toBe("no-permission");
		const plan = failed(dockerPlan({ problem: "group-not-active", platform: "linux", root: false, tty: true, flag: undefined, user: "runner-nps" }));
		const text = [plan.headline, ...plan.lines, plan.next].join("\n");
		expect(text).toContain("su - runner-nps");
		expect(text).toContain("newgrp docker");
		expect(text).not.toContain("usermod");
	});
});

describe("what to run about it", () => {
	const linux = (over: Partial<DockerSituation>): DockerSituation => ({ problem: "cli-missing", platform: "linux", root: true, tty: true, flag: undefined, user: "alex", ...over });

	test("root on Linux is asked, and yes runs Docker's install script, then enables the daemon", () => {
		const plan = dockerPlan(linux({}));
		expect(plan).toMatchObject({ action: "ask", question: expect.stringContaining("Install Docker Engine now with Docker's install script (get.docker.com)? (Enter for yes, n for no): ") });
		if (plan.action !== "ask") throw new Error("expected a question");
		expect(plan.commands).toEqual([["sh", "-c", "curl -fsSL https://get.docker.com | sh"], ENABLE_DOCKER]);
		expect(yes("")).toBe(true);
		expect(yes("Y")).toBe(true);
		expect(yes("n")).toBe(false);
		expect(yes(null)).toBe(false);
	});

	test("--install-docker installs without asking, even with no terminal; without it and without a terminal nothing is installed", () => {
		expect(dockerPlan(linux({ tty: false, flag: "install" }))).toMatchObject({ action: "run", commands: [["sh", "-c", "curl -fsSL https://get.docker.com | sh"], ENABLE_DOCKER] });
		const plan = failed(dockerPlan(linux({ tty: false })));
		expect(plan.headline).toBe("Docker is not installed");
		expect(plan.lines.join("\n")).toContain("--install-docker");
		expect(dockerPlan(linux({ flag: "never" })).action).toBe("fail");
	});

	test("usermod names the real user, and says sudo only when sudo works for this account", () => {
		const noSudo = failed(dockerPlan(linux({ root: false, problem: "no-permission", user: "runner-nps", sudo: false })));
		expect(noSudo.lines).toContain("As root:");
		expect(noSudo.lines).toContain("  usermod -aG docker runner-nps");
		expect(noSudo.next).toBe('run "usermod -aG docker runner-nps" as root, log in again, then run "yard server up"');
		expect([...noSudo.lines, noSudo.next].join("\n")).not.toMatch(/sudo|\$USER/);

		const withSudo = failed(dockerPlan(linux({ root: false, problem: "no-permission", user: "alex", sudo: true })));
		expect(withSudo.lines).toContain("  sudo usermod -aG docker alex");

		const install = failed(dockerPlan(linux({ root: false, sudo: true })));
		expect(install.lines).toContain("  curl -fsSL https://get.docker.com | sudo sh");
		expect(failed(dockerPlan(linux({ root: false, problem: "daemon-down", sudo: false }))).lines).toEqual(["As root:", "  systemctl enable --now docker", DIRECT_HINT]);
	});

	test("every failure has one headline, its commands, the direct-mode hint once and last, and one next step", () => {
		for (const problem of ["cli-missing", "cannot-exec", "daemon-down", "no-permission", "group-not-active", "unknown"] as const) {
			for (const root of [true, false]) {
				const plan = dockerPlan(linux({ problem, root, flag: "never" }));
				if (plan.action !== "fail") continue;
				expect(plan.lines.filter((l) => l === DIRECT_HINT)).toHaveLength(1);
				expect(plan.lines.at(-1)).toBe(DIRECT_HINT);
				expect(plan.next).not.toContain("\n");
			}
		}
	});

	test("a stopped daemon: root is offered systemctl enable --now docker", () => {
		expect(dockerPlan(linux({ problem: "daemon-down" }))).toMatchObject({ action: "ask", commands: [ENABLE_DOCKER], question: expect.stringContaining("systemctl enable --now docker") });
	});

	test("macOS and Windows: the Docker Desktop link, whatever the flags", () => {
		for (const platform of ["darwin", "win32"] as const) {
			const plan = failed(dockerPlan(linux({ platform, flag: "install" })));
			expect(plan.lines.slice(0, 2)).toEqual(["Install Docker Desktop (macOS, Windows) and make sure it is running:", "https://docs.docker.com/get-docker/"]);
			// Not installed: nothing to start.
			expect(failed(dockerPlan(linux({ platform, problem: "cli-missing" }))).headline).toBe("Docker is not available");
		}
	});

	test("Docker Desktop installed but stopped: named as such, offered to be started and waited for; without a terminal it says what to do", () => {
		// What its CLI prints on Windows while Docker Desktop is not running (the message Docker Desktop users report; no
		// Windows machine here to capture it on), and the older engine pipe.
		const pipe = 'error during connect: Get "http://%2F%2F.%2Fpipe%2FdockerDesktopLinuxEngine/v1.47/version": open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified.';
		expect(dockerProblem({ code: 1, stdout: "", stderr: pipe })).toBe("daemon-down");
		expect(dockerProblem({ code: 1, stdout: "", stderr: "error during connect: open //./pipe/docker_engine: The system cannot find the file specified." })).toBe("daemon-down");
		const windows = dockerPlan(linux({ platform: "win32", problem: "daemon-down" }));
		expect(windows).toMatchObject({ action: "ask", question: expect.stringContaining("Docker Desktop is installed but not running"), waitMs: 120_000 });
		expect(windows.action === "ask" && windows.commands[0]!.join(" ")).toContain("Docker Desktop.exe");
		expect(dockerPlan(linux({ platform: "darwin", problem: "daemon-down" }))).toMatchObject({ action: "ask", commands: [["open", "-a", "Docker"]] });
		for (const platform of ["darwin", "win32"] as const) {
			expect(failed(dockerPlan(linux({ platform, problem: "daemon-down", tty: false }))).headline).toBe("Docker Desktop is installed but not running");
			expect(failed(dockerPlan(linux({ platform, problem: "daemon-down", flag: "never" }))).next).toContain("start Docker Desktop");
		}
	});
});
