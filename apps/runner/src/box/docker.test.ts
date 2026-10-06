import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { boxShape, buildExecArgs, buildRunArgs, dataDirNotOnHost, DockerDriver, hostPathMismatch, toBoxPath } from "./docker.ts";
import type { BoxSpec } from "./driver.ts";

const spec: BoxSpec = {
	id: "ws-ws_1",
	kind: "workspace",
	workspaceId: "ws_1",
	container: null,
	user: "yws-1",
	group: "yorg-1",
	uid: 62000,
	gid: 61000,
	home: "/var/lib/yard/home/yws-1",
	workdir: "/var/lib/yard/home/yws-1",
	runDir: "/var/lib/yard/run/ws-ws_1",
	gpu: false,
	env: { YARD_WORKSPACE: "ws_1" },
	limits: {},
};

describe("docker run arguments", () => {
	const args = buildRunArgs(spec, "yard-box:latest");
	const joined = args.join(" ");

	test("the box runs as the workspace uid with no capabilities and no privilege escalation", () => {
		expect(joined).toContain("--user 62000:61000");
		expect(joined).toContain("--cap-drop ALL");
		expect(joined).toContain("--security-opt no-new-privileges");
		expect(joined).toContain("--pids-limit 2048");
		expect(args).not.toContain("--privileged");
	});

	test("only the workspace home and the run dir are mounted, never the Docker socket", () => {
		const mounts = args.flatMap((a, i) => (a === "-v" ? [args[i + 1]!] : []));
		expect(mounts).toEqual([
			// The user's own $HOME (dotfiles, caches), the workspace inside it, and the workspace at its host path.
			"/var/lib/yard/home/yws-1/.yard/userhome:/home/yws-1",
			"/var/lib/yard/home/yws-1:/home/yws-1/workspace",
			"/var/lib/yard/home/yws-1:/var/lib/yard/home/yws-1",
			"/var/lib/yard/run/ws-ws_1:/run/yard",
			"/var/lib/yard/run/ws-ws_1/etc/passwd:/etc/passwd:ro",
			"/var/lib/yard/run/ws-ws_1/etc/group:/etc/group:ro",
		]);
		expect(joined).not.toContain("docker.sock");
	});

	test("HOME is /home/<user> and the work happens in ~/workspace, not at the host's path; the image idles", () => {
		expect(joined).toContain("-e HOME=/home/yws-1 ");
		expect(joined).toContain("-w /home/yws-1/workspace ");
		expect(toBoxPath(spec, "/var/lib/yard/home/yws-1/repos/app")).toBe("/home/yws-1/workspace/repos/app");
		// Only the home is translated: a sibling whose name merely starts the same is not inside it.
		expect(toBoxPath(spec, "/var/lib/yard/home/yws-12/x")).toBe("/var/lib/yard/home/yws-12/x");
		expect(args.slice(-3)).toEqual(["yard-box:latest", "sleep", "infinity"]);
	});

	test("GPU access is opt-in", () => {
		expect(joined).not.toContain("--gpus");
		expect(buildRunArgs({ ...spec, gpu: true }, "yard-box:latest").join(" ")).toContain("--gpus all");
	});
});

describe("limits and names", () => {
	test("a workspace's ceilings and hostname become docker run arguments; memory and swap are capped together", () => {
		const shaped = { ...spec, hostname: "asset-library", limits: { memory: "2048m", cpus: "1.5" } };
		const joined = buildRunArgs(shaped, "yard-box:latest").join(" ");
		expect(joined).toContain("--hostname asset-library");
		expect(joined).toContain("--memory 2048m --memory-swap 2048m");
		expect(joined).toContain("--cpus 1.5");
		// Without limits nothing is capped.
		expect(buildRunArgs(spec, "yard-box:latest").join(" ")).not.toContain("--memory");
	});

	test("a box made with other settings is recognised, so it is replaced rather than started again", () => {
		expect(boxShape(spec)).toBe(boxShape({ ...spec }));
		expect(boxShape({ ...spec, limits: { memory: "2048m" } })).not.toBe(boxShape(spec));
		expect(boxShape({ ...spec, gpu: true })).not.toBe(boxShape(spec));
		expect(boxShape({ ...spec, hostname: "renamed" })).not.toBe(boxShape(spec));
		expect(buildRunArgs(spec, "yard-box:latest").join(" ")).toContain(`--label yard.shape=${boxShape(spec)}`);
	});
});

describe("docker exec arguments", () => {
	test("cwd, env and stdin are passed explicitly", () => {
		const args = buildExecArgs(spec, ["git", "status"], { cwd: "/var/lib/yard/home/yws-1/canvas", env: { A: "1" }, stdin: "x" });
		expect(args).toEqual(["exec", "-i", "-w", "/var/lib/yard/home/yws-1/canvas", "-e", "A=1", "yard-ws-ws_1", "git", "status"]);
	});
});

describe("GPU and display", () => {
	test("a box gets the GPU only when its spec asks for it", () => {
		expect(buildRunArgs(spec, "yard-box:latest")).not.toContain("--gpus");
		const args = buildRunArgs({ ...spec, gpu: true }, "yard-box:gpu").join(" ");
		expect(args).toContain("--gpus all -e NVIDIA_DRIVER_CAPABILITIES=all");
		expect(args).toContain("--cap-drop ALL");
	});

	test("the machine's own display is shared only when the runner opted in", () => {
		expect(buildRunArgs(spec, "yard-box:latest").join(" ")).not.toContain("X11-unix");
		const args = buildRunArgs({ ...spec, hostDisplay: ":0" }, "yard-box:latest");
		expect(args.join(" ")).toContain("-v /tmp/.X11-unix:/tmp/.X11-unix -e DISPLAY=:0");
		expect(args).not.toContain("--privileged");
	});
});

describe("the box image", () => {
	const dockerfile = readFileSync(join(import.meta.dir, "..", "..", "..", "..", "docker", "box", "Dockerfile"), "utf8");
	const TOOLS = ["yard", "yard-canvas", "yard-shot", "yard-display"];

	test("the yard tools are on the PATH of a login shell, which is what a terminal starts", () => {
		// `bash -l` runs /etc/profile, which replaces the image's PATH with the system default: /usr/local/bin is
		// on it, /opt/yard/bin is not. Each tool exists in /opt/yard/bin and is linked into /usr/local/bin.
		for (const tool of TOOLS) expect(dockerfile).toMatch(new RegExp(`/opt/yard/bin/${tool}(\\s|$)`, "m"));
		const linked = dockerfile.match(/for tool in ([a-z -]+); do ln -s "\/opt\/yard\/bin\/\$tool" "\/usr\/local\/bin\/\$tool"; done/);
		expect(linked?.[1]?.split(" ").sort()).toEqual([...TOOLS].sort());
	});

	test.skipIf(!Bun.which("docker") || !process.env.YARD_TEST_BOX_IMAGE)("in a real box, a login shell finds every tool", () => {
		for (const tool of TOOLS) {
			const found = Bun.spawnSync(["docker", "run", "--rm", process.env.YARD_TEST_BOX_IMAGE!, "bash", "-lc", `command -v ${tool}`]);
			expect([tool, found.exitCode, found.stdout.toString().trim()]).toEqual([tool, 0, `/usr/local/bin/${tool}`]);
		}
	});
});

describe("a data directory the Docker host cannot see", () => {
	test("the daemon's directory-onto-file mount error is recognised", () => {
		const stderr =
			'docker: Error response from daemon: failed to create task for container: failed to create shim task: OCI runtime create failed: runc create failed: unable to start container process: error during container init: error mounting "/var/lib/yard-x/run/ws-ws_agentlogin/etc/group" to rootfs at "/etc/group": mount /var/lib/yard-x/run/ws-ws_agentlogin/etc/group:/etc/group (via /proc/self/fd/6), flags: 0x5000: not a directory: unknown: Are you trying to mount a directory onto a file (or vice-versa)? Check if the specified host path exists and is the expected type.';
		expect(hostPathMismatch(stderr)).toBe(true);
		expect(hostPathMismatch("docker: Error response from daemon: Conflict. The container name is already in use")).toBe(false);
	});

	test("the message names the run directory and the fix", () => {
		const message = dataDirNotOnHost("/var/lib/yard-x/run/ws-ws_agentlogin", "/var/lib/yard-x");
		expect(message).toContain("/var/lib/yard-x/run/ws-ws_agentlogin");
		expect(message).toContain("RUNNER_DATA_DIR is /var/lib/yard-x");
		expect(message).toContain("/var/lib/yard/runner-2");
	});

	test("while the start-up check found a problem, a box is refused with it before Docker is asked anything", async () => {
		const calls: string[][] = [];
		const driver = new DockerDriver("yard-box:latest", async (argv) => (calls.push(argv), { code: 0, stdout: "", stderr: "" }), "owner", () => "RUNNER_DATA_DIR is /var/lib/yard-130p, but …");
		const refused = await driver.ensure(spec).catch((err: unknown) => err as { code?: string; message: string });
		expect(refused).toMatchObject({ code: "box_mounts_unseen", message: "RUNNER_DATA_DIR is /var/lib/yard-130p, but …" });
		expect(calls).toEqual([]);
	});
});
