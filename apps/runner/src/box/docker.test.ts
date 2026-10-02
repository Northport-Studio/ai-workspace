import { describe, expect, test } from "bun:test";
import { buildExecArgs, buildRunArgs } from "./docker.ts";
import type { BoxSpec } from "./driver.ts";

const spec: BoxSpec = {
	id: "ws-ws_1",
	kind: "workspace",
	workspaceId: "ws_1",
	container: null,
	user: "hws-1",
	group: "horg-1",
	uid: 62000,
	gid: 61000,
	home: "/var/lib/horus/home/hws-1",
	workdir: "/var/lib/horus/home/hws-1",
	runDir: "/var/lib/horus/run/ws-ws_1",
	gpu: false,
	env: { HORUS_WORKSPACE: "ws_1" },
	limits: {},
};

describe("docker run arguments", () => {
	const args = buildRunArgs(spec, "horus-box:latest");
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
			"/var/lib/horus/home/hws-1:/var/lib/horus/home/hws-1",
			"/var/lib/horus/run/ws-ws_1:/run/horus",
			"/var/lib/horus/run/ws-ws_1/etc/passwd:/etc/passwd:ro",
			"/var/lib/horus/run/ws-ws_1/etc/group:/etc/group:ro",
		]);
		expect(joined).not.toContain("docker.sock");
	});

	test("HOME is the workspace home and the image idles", () => {
		expect(joined).toContain("-e HOME=/var/lib/horus/home/hws-1");
		expect(args.slice(-3)).toEqual(["horus-box:latest", "sleep", "infinity"]);
	});

	test("GPU access is opt-in", () => {
		expect(joined).not.toContain("--gpus");
		expect(buildRunArgs({ ...spec, gpu: true }, "horus-box:latest").join(" ")).toContain("--gpus all");
	});
});

describe("docker exec arguments", () => {
	test("cwd, env and stdin are passed explicitly", () => {
		const args = buildExecArgs(spec, ["git", "status"], { cwd: "/var/lib/horus/home/hws-1/canvas", env: { A: "1" }, stdin: "x" });
		expect(args).toEqual(["exec", "-i", "-w", "/var/lib/horus/home/hws-1/canvas", "-e", "A=1", "horus-ws-ws_1", "git", "status"]);
	});
});

describe("GPU and display", () => {
	test("a box gets the GPU only when its spec asks for it", () => {
		expect(buildRunArgs(spec, "horus-box:latest")).not.toContain("--gpus");
		const args = buildRunArgs({ ...spec, gpu: true }, "horus-box:gpu").join(" ");
		expect(args).toContain("--gpus all -e NVIDIA_DRIVER_CAPABILITIES=all");
		expect(args).toContain("--cap-drop ALL");
	});

	test("the machine's own display is shared only when the runner opted in", () => {
		expect(buildRunArgs(spec, "horus-box:latest").join(" ")).not.toContain("X11-unix");
		const args = buildRunArgs({ ...spec, hostDisplay: ":0" }, "horus-box:latest");
		expect(args.join(" ")).toContain("-v /tmp/.X11-unix:/tmp/.X11-unix -e DISPLAY=:0");
		expect(args).not.toContain("--privileged");
	});
});
