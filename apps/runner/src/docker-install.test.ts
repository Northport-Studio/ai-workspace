import { describe, expect, test } from "bun:test";
import { type DockerSituation, dockerPlan, dockerProblem, ENABLE_DOCKER, yes } from "./docker-install.ts";

/** What `yard runner up` does about a missing or stopped Docker, per platform, account and flag. */
describe("installing Docker", () => {
	test("docker version tells the missing CLI, the stopped daemon and a socket this account may not use apart", () => {
		expect(dockerProblem({ code: 0, stdout: "29.0.1\n", stderr: "" })).toBe("ok");
		// What hostExec returns when Bun cannot find the program.
		expect(dockerProblem({ code: 127, stdout: "", stderr: 'Executable not found in $PATH: "docker"' })).toBe("cli-missing");
		expect(dockerProblem({ code: 1, stdout: "\n", stderr: "Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?" })).toBe("daemon-down");
		expect(dockerProblem({ code: 1, stdout: "", stderr: "permission denied while trying to connect to the Docker daemon socket at unix:///var/run/docker.sock" })).toBe("no-permission");
	});

	const linux = (over: Partial<DockerSituation>): DockerSituation => ({ problem: "cli-missing", platform: "linux", root: true, tty: true, flag: undefined, ...over });

	test("root on Linux is asked, and yes runs Docker's install script, then enables the daemon", () => {
		const plan = dockerPlan(linux({}));
		expect(plan).toMatchObject({ action: "ask", question: expect.stringContaining("Install Docker Engine now with Docker's install script (get.docker.com)? [Y/n]") });
		if (plan.action !== "ask") throw new Error("expected a question");
		expect(plan.commands).toEqual([["sh", "-c", "curl -fsSL https://get.docker.com | sh"], ENABLE_DOCKER]);
		expect(yes("")).toBe(true);
		expect(yes("Y")).toBe(true);
		expect(yes("n")).toBe(false);
		expect(yes(null)).toBe(false);
	});

	test("--install-docker installs without asking, even with no terminal; without it and without a terminal nothing is installed", () => {
		expect(dockerPlan(linux({ tty: false, flag: "install" }))).toMatchObject({ action: "run", commands: [["sh", "-c", "curl -fsSL https://get.docker.com | sh"], ENABLE_DOCKER] });
		const plan = dockerPlan(linux({ tty: false }));
		expect(plan.action).toBe("fail");
		if (plan.action !== "fail") throw new Error("expected a failure");
		expect(plan.lines[0]).toStartWith("Docker is not available.");
		expect(plan.lines.join("\n")).toContain("--install-docker");
		expect(plan.lines.join("\n")).toContain("yard runner up --mode direct");
		expect(dockerPlan(linux({ flag: "never" })).action).toBe("fail");
	});

	test("a non-root account gets the sudo and usermod commands, and nothing is run", () => {
		const plan = dockerPlan(linux({ root: false }));
		expect(plan.action).toBe("fail");
		if (plan.action !== "fail") throw new Error("expected a failure");
		expect(plan.lines).toContain("  curl -fsSL https://get.docker.com | sudo sh");
		expect(plan.lines).toContain("  sudo usermod -aG docker $USER");
		expect(dockerPlan(linux({ root: false, problem: "daemon-down" }))).toMatchObject({ action: "fail", lines: expect.arrayContaining(["  sudo systemctl enable --now docker"]) });
		expect(dockerPlan(linux({ problem: "no-permission" }))).toMatchObject({ action: "fail", lines: expect.arrayContaining(["  sudo usermod -aG docker $USER"]) });
	});

	test("a stopped daemon: root is offered systemctl enable --now docker", () => {
		expect(dockerPlan(linux({ problem: "daemon-down" }))).toMatchObject({ action: "ask", commands: [ENABLE_DOCKER], question: expect.stringContaining("systemctl enable --now docker") });
	});

	test("macOS and Windows: the Docker Desktop link, as before, whatever the flags", () => {
		for (const platform of ["darwin", "win32"] as const) {
			const plan = dockerPlan(linux({ platform, flag: "install" }));
			expect(plan.action).toBe("fail");
			if (plan.action !== "fail") throw new Error("expected a failure");
			expect(plan.lines.slice(0, 2)).toEqual(["Docker is not available. Install Docker Desktop (macOS, Windows) or Docker Engine (Linux) and make sure it is running:", "  https://docs.docker.com/get-docker/"]);
		}
	});
});
