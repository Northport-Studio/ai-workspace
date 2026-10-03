import { describe, expect, test } from "bun:test";
import { boxShape, buildExecArgs, buildRunArgs, toBoxPath } from "./docker.ts";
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
