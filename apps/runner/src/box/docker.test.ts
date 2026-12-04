import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { effectiveLimits } from "@yard/shared";
import { BOX_BRIDGE_PREFIX, BOX_LAYOUT, BOX_PIDS_LIMIT, boxPasswd, boxShape, buildExecArgs, buildJobArgs, buildRunArgs, dataDirNotOnHost, DockerDriver, hostPathMismatch, isWindowsPath, toBoxPath, boxBridge } from "./docker.ts";
import { buildSidecarArgs, DockerSidecars, hasSysbox, sidecarName, sidecarPaths, workspaceBridge, workspaceNetwork } from "./docker-sidecar.ts";
import { BoxManager, limitsEnv, lxcfsAvailable } from "./manager.ts";
import { BOX_TOOLS_MARKER, boxContextHash } from "./context.ts";
import type { BoxSpec } from "./driver.ts";

/** Every command in a box starts with umask 002 (`withSharedUmask`). */
const UMASK = ["sh", "-c", 'umask 002; exec "$@"', "sh"];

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
		expect(joined).toContain("--pids-limit 8192");
		expect(joined).toContain("--oom-score-adj 500");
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

/** A runner started natively on Windows with Docker Desktop: its home and run directory are Windows paths. */
const windowsSpec: BoxSpec = {
	...spec,
	home: "C:\\Users\\andre\\.yard\\home\\yws-1",
	workdir: "C:\\Users\\andre\\.yard\\home\\yws-1",
	runDir: "C:\\Users\\andre\\.yard\\run\\ws-ws_1",
};

describe("docker run arguments on Windows", () => {
	const args = buildRunArgs(windowsSpec, "yard-box:latest");
	const mounts = args.flatMap((a, i) => (a === "-v" ? [args[i + 1]!] : []));
	/** A `-v` value split into source, target and mode, where the source may start with a drive letter. */
	const target = (mount: string) => mount.replace(/^[A-Za-z]:/, "").split(":").slice(1);

	test("Windows paths are told apart from POSIX ones", () => {
		expect(isWindowsPath("C:\\Users\\andre")).toBe(true);
		expect(isWindowsPath("d:/yard/home")).toBe(true);
		expect(isWindowsPath("\\\\server\\share\\yard")).toBe(true);
		expect(isWindowsPath("/var/lib/yard/home/yws-1")).toBe(false);
		expect(isWindowsPath("C:relative")).toBe(false);
	});

	test("the workspace is not mounted at its host path, which cannot be a target in a Linux box", () => {
		expect(mounts).toEqual([
			"C:\\Users\\andre\\.yard\\home\\yws-1\\.yard\\userhome:/home/yws-1",
			"C:\\Users\\andre\\.yard\\home\\yws-1:/home/yws-1/workspace",
			"C:\\Users\\andre\\.yard\\run\\ws-ws_1:/run/yard",
			"C:\\Users\\andre\\.yard\\run\\ws-ws_1\\etc\\passwd:/etc/passwd:ro",
			"C:\\Users\\andre\\.yard\\run\\ws-ws_1\\etc\\group:/etc/group:ro",
		]);
	});

	test("every mount target is a Linux path, and nothing after it but a :ro mode", () => {
		for (const mount of mounts) {
			const [to, mode, ...rest] = target(mount);
			expect(to!.startsWith("/")).toBe(true);
			expect(mode === undefined || mode === "ro").toBe(true);
			expect(rest).toEqual([]);
		}
		expect(args.join(" ")).toContain("-w /home/yws-1/workspace ");
	});

	test("the host's display is not shared: Windows has no X11 socket", () => {
		const shared = buildRunArgs({ ...windowsSpec, hostDisplay: ":0" }, "yard-box:latest").join(" ");
		expect(shared).not.toContain("X11-unix");
	});

	test("the layout is the one with member directories, so Linux boxes made before them are replaced once", () => {
		expect(BOX_LAYOUT).toBe("6");
	});
});

describe("host paths inside a box on Windows", () => {
	test("paths under the home become ~/workspace paths, whatever the separators and case", () => {
		expect(toBoxPath(windowsSpec, "C:\\Users\\andre\\.yard\\home\\yws-1")).toBe("/home/yws-1/workspace");
		expect(toBoxPath(windowsSpec, "C:\\Users\\andre\\.yard\\home\\yws-1\\")).toBe("/home/yws-1/workspace");
		expect(toBoxPath(windowsSpec, "C:\\Users\\andre\\.yard\\home\\yws-1\\repos\\app")).toBe("/home/yws-1/workspace/repos/app");
		expect(toBoxPath(windowsSpec, "c:/users/andre/.yard/home/yws-1/repos\\App/src")).toBe("/home/yws-1/workspace/repos/App/src");
		// A sibling whose name merely starts the same is not inside the home.
		expect(toBoxPath(windowsSpec, "C:\\Users\\andre\\.yard\\home\\yws-12\\x")).toBe("C:\\Users\\andre\\.yard\\home\\yws-12\\x");
	});

	test("paths under the run directory become /run/yard paths", () => {
		expect(toBoxPath(windowsSpec, "C:\\Users\\andre\\.yard\\run\\ws-ws_1")).toBe("/run/yard");
		expect(toBoxPath(windowsSpec, "C:\\Users\\andre\\.yard\\run\\ws-ws_1\\creds\\t1")).toBe("/run/yard/creds/t1");
		expect(toBoxPath(windowsSpec, "C:\\Users\\andre\\.yard\\run\\ws-ws_10")).toBe("C:\\Users\\andre\\.yard\\run\\ws-ws_10");
		// On Linux the run directory is not translated, as before.
		expect(toBoxPath(spec, "/var/lib/yard/run/ws-ws_1/creds")).toBe("/var/lib/yard/run/ws-ws_1/creds");
	});

	test("docker exec gets the working directory, path arguments and path variables as box paths", () => {
		const args = buildExecArgs(windowsSpec, ["bun", "/opt/yard/yard-shot.ts", "-o", "C:\\Users\\andre\\.yard\\home\\yws-1\\uploads\\shot.png", "--flag"], {
			cwd: "C:\\Users\\andre\\.yard\\home\\yws-1\\repos\\app",
			env: { CREDS: "C:\\Users\\andre\\.yard\\run\\ws-ws_1\\creds\\t1", A: "1" },
		});
		expect(args).toEqual([
			"exec",
			"-w",
			"/home/yws-1/workspace/repos/app",
			"-e",
			"CREDS=/run/yard/creds/t1",
			"-e",
			"A=1",
			"yard-ws-ws_1",
			...UMASK,
			"bun",
			"/opt/yard/yard-shot.ts",
			"-o",
			"/home/yws-1/workspace/uploads/shot.png",
			"--flag",
		]);
		// Without a cwd the box's own working directory is translated.
		expect(buildExecArgs(windowsSpec, ["ls"]).slice(0, 3)).toEqual(["exec", "-w", "/home/yws-1/workspace"]);
	});

	test("on Linux docker exec still gets host paths, which the host-path mount keeps valid", () => {
		const args = buildExecArgs(spec, ["git", "-C", "/var/lib/yard/home/yws-1/repos/app", "status"], { cwd: "/var/lib/yard/home/yws-1/repos/app", env: { P: "/var/lib/yard/home/yws-1/x" } });
		expect(args).toEqual(["exec", "-w", "/var/lib/yard/home/yws-1/repos/app", "-e", "P=/var/lib/yard/home/yws-1/x", "yard-ws-ws_1", ...UMASK, "git", "-C", "/var/lib/yard/home/yws-1/repos/app", "status"]);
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

describe("box size: /dev/shm, what the box is told, LXCFS", () => {
	test("/dev/shm, CPUs and memory become docker run arguments, with the environment that tells tools about them; never the socket or --privileged", () => {
		const limits = effectiveLimits({ cpus: 2, memoryMb: 4096, shmMb: null }, { cpus: null, memoryMb: 8192, shmMb: 2048 });
		const sized: BoxSpec = { ...spec, id: "ctr-ws_1-menu", kind: "container", container: "menu", limits: { cpus: "2", memory: "8192m", shm: "2048m" }, env: { ...spec.env, ...limitsEnv(limits) } };
		const args = buildRunArgs(sized, "yard-box:latest");
		const joined = args.join(" ");
		expect(joined).toContain("--cpus 2");
		expect(joined).toContain("--memory 8192m --memory-swap 8192m");
		expect(joined).toContain("--shm-size 2048m");
		for (const env of ["YARD_CPUS=2", "YARD_MEMORY_MB=8192", "YARD_SHM_MB=2048", "OMP_NUM_THREADS=2", "UV_THREADPOOL_SIZE=4"]) expect(args[args.indexOf(env) - 1]).toBe("-e");
		expect(joined).toContain("--cap-drop ALL");
		expect(joined).toContain("--security-opt no-new-privileges");
		expect(joined).not.toContain("docker.sock");
		expect(args).not.toContain("--privileged");
		// No LXCFS on this machine: /proc is left alone.
		expect(joined).not.toContain("/proc/");
		// /dev/shm is part of the box's shape: changing it replaces the box.
		expect(boxShape(sized)).not.toBe(boxShape({ ...sized, limits: { ...sized.limits, shm: "1024m" } }));
	});

	test("without a CPU or memory limit only /dev/shm is said; fractions of a core round down to whole threads", () => {
		expect(limitsEnv(effectiveLimits(null))).toEqual({ YARD_SHM_MB: "1024" });
		expect(limitsEnv({ cpus: 1.5, memoryMb: null, shmMb: 512 })).toEqual({ YARD_SHM_MB: "512", YARD_CPUS: "1.5", OMP_NUM_THREADS: "1", UV_THREADPOOL_SIZE: "4" });
	});

	test("with LXCFS on the host, its /proc files are mounted read-only over the box's", () => {
		const args = buildRunArgs({ ...spec, lxcfs: "/var/lib/lxcfs" }, "yard-box:latest");
		const mounts = args.flatMap((a, i) => (a === "-v" ? [args[i + 1]!] : []));
		for (const file of ["cpuinfo", "meminfo", "stat", "loadavg"]) expect(mounts).toContain(`/var/lib/lxcfs/proc/${file}:/proc/${file}:ro`);
		expect(boxShape({ ...spec, lxcfs: "/var/lib/lxcfs" })).not.toBe(boxShape(spec));
		const dir = mkdtempSync(join(tmpdir(), "yard-lxcfs-"));
		try {
			expect(lxcfsAvailable(dir)).toBe(false);
			mkdirSync(join(dir, "proc"));
			expect(lxcfsAvailable(dir)).toBe(true);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("a project's own limits override the workspace's for its box only", () => {
		const dir = mkdtempSync(join(tmpdir(), "yard-boxes-"));
		try {
			const boxes = new BoxManager({ dataDir: dir, boxIdleMinutes: 0 }, { name: "docker" } as never);
			const account = { workspaceId: "ws_1", orgId: "org_1", user: "yws-1", group: "yorg-1", uid: 62000, gid: 61000, home: "/var/lib/yard/home/yws-1" };
			expect(boxes.setShape("ws_1", { limits: { cpus: 2, memoryMb: 4096, shmMb: null } })).toEqual({ all: true, projects: [] });
			expect(boxes.setShape("ws_1", { projects: { menu: { cpus: 8, memoryMb: 16384, shmMb: null } } })).toEqual({ all: false, projects: ["menu"] });
			const menu = boxes.spec(account as never, "menu");
			expect(menu.limits).toEqual({ cpus: "8", memory: "16384m", shm: "1024m" });
			expect(menu.env.YARD_MEMORY_MB).toBe("16384");
			const other = boxes.spec(account as never, "icons");
			expect(other.limits).toEqual({ cpus: "2", memory: "4096m", shm: "1024m" });
			expect(boxes.spec(account as never, null).limits).toEqual({ cpus: "2", memory: "4096m", shm: "1024m" });
			// The same set again changes nothing; taking the override away restarts that box only.
			expect(boxes.setShape("ws_1", { projects: { menu: { cpus: 8, memoryMb: 16384, shmMb: null } } })).toEqual({ all: false, projects: [] });
			expect(boxes.setShape("ws_1", { projects: {} })).toEqual({ all: false, projects: ["menu"] });
			expect(boxes.spec(account as never, "menu").limits.memory).toBe("4096m");
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe("Docker inside containers: a Sysbox sidecar per workspace", () => {
	const paths = sidecarPaths("/var/lib/yard", "ws_1");
	const sidecar = buildSidecarArgs({ workspaceId: "ws_1", gid: 61000, limits: { cpus: "2", memory: "4096m" }, ...paths }, "yard-docker:latest", "inst_1");
	const flag = (args: string[], name: string) => args.flatMap((a, i) => (a === name ? [args[i + 1]!] : []));

	test("the sidecar runs under sysbox-runc, never privileged, with no added capability and no host socket", () => {
		expect(flag(sidecar, "--runtime")).toEqual(["sysbox-runc"]);
		expect(sidecar).not.toContain("--privileged");
		expect(sidecar.some((a) => a.startsWith("--cap-add"))).toBe(false);
		expect(sidecar.join(" ")).not.toContain("/var/run/docker.sock");
		// Only its own /var/lib/docker and the socket directory it shares with the boxes.
		expect(flag(sidecar, "-v")).toEqual(["/var/lib/yard/docker/ws_1:/var/lib/docker", "/var/lib/yard/run/ws_1/docker:/run/yard/docker"]);
		expect(flag(sidecar, "--network")).toEqual(["yard-ws-ws_1"]);
		expect(flag(sidecar, "--network-alias")).toEqual(["docker"]);
		expect(flag(sidecar, "--label")).toEqual(["yard.kind=docker", "yard.workspace=ws_1", "yard.runner=inst_1"]);
		expect(flag(sidecar, "-e")).toEqual(["YARD_SOCKET_GID=61000"]);
		// The workspace's ceilings hold for what its boxes start in it.
		expect(flag(sidecar, "--memory")).toEqual(["4096m"]);
		expect(flag(sidecar, "--cpus")).toEqual(["2"]);
		expect(sidecar.at(-1)).toBe("yard-docker:latest");
		// Nothing published: dockerd listens on the socket only.
		expect(sidecar).not.toContain("-p");
		expect(sidecar.some((a) => a.startsWith("--publish"))).toBe(false);
	});

	test("a box with Docker gains only the socket mount, the network and DOCKER_HOST, and keeps every restriction", () => {
		const plain = buildRunArgs(spec, "yard-box:latest");
		const withDocker = buildRunArgs({ ...spec, docker: { socketDir: paths.socketDir, network: workspaceNetwork("ws_1") } }, "yard-box:latest");
		const extra = ["-v", "/var/lib/yard/run/ws_1/docker:/run/yard/docker", "--network", "yard-ws-ws_1", "-e", "DOCKER_HOST=unix:///run/yard/docker/docker.sock"];
		const at = withDocker.findIndex((_, i) => extra.every((a, j) => withDocker[i + j] === a));
		expect(at).toBeGreaterThan(-1);
		// Take those six away (and the shape label, which records the change): what is left is the plain box, as it was,
		// without its own workspace network (the sidecar's takes its place).
		const rest = [...withDocker.slice(0, at), ...withDocker.slice(at + extra.length)].map((a) => (a.startsWith("yard.shape=") ? "shape" : a));
		const net = plain.indexOf("--network");
		expect(rest).toEqual([...plain.slice(0, net), ...plain.slice(net + 2)].map((a) => (a.startsWith("yard.shape=") ? "shape" : a)));
		expect(withDocker.join(" ")).toContain("--cap-drop ALL");
		expect(withDocker.join(" ")).toContain("--security-opt no-new-privileges");
		expect(withDocker).not.toContain("--privileged");
		expect(withDocker.join(" ")).not.toContain("/var/run/docker.sock");
		// Turning it on or off makes a new box.
		expect(boxShape({ ...spec, docker: { socketDir: paths.socketDir, network: "yard-ws-ws_1" } })).not.toBe(boxShape(spec));
	});

	test("with the setting off (the default), a box has no DOCKER_HOST, no socket and no sidecar network", () => {
		const args = buildRunArgs(spec, "yard-box:latest");
		expect(args.join(" ")).not.toContain("DOCKER_HOST");
		expect(args.join(" ")).not.toContain("docker.sock");
		expect(args.join(" ")).not.toContain("/run/yard/docker");
		expect(args.filter((a, i) => args[i - 1] === "--network")).not.toContain("yard-ws-ws_1");
	});

	test("a box runs on its workspace's own bridge, never Docker's default one shared with other workspaces", () => {
		const args = buildRunArgs(spec, "yard-box:latest");
		expect(args.filter((a, i) => args[i - 1] === "--network")).toEqual(["yard-box-ws_1"]);
		expect(buildRunArgs({ ...spec, workspaceId: "ws_2" }, "yard-box:latest").join(" ")).toContain("--network yard-box-ws_2");
		// Its Linux bridge is named so the metadata block can match it, within the 15 characters an interface name has.
		expect(boxBridge("ws_1")).toMatch(/^yardb[0-9a-f]{10}$/);
		expect(boxBridge("ws_1")).not.toBe(boxBridge("ws_2"));
	});

	test("the box manager gives a box Docker only when the workspace asked and the runner has Sysbox", () => {
		const dir = mkdtempSync(join(tmpdir(), "yard-boxes-"));
		try {
			const boxes = new BoxManager({ dataDir: dir, boxIdleMinutes: 0 }, { name: "docker" } as never);
			const account = { workspaceId: "ws_1", orgId: "org_1", user: "yws-1", group: "yorg-1", uid: 62000, gid: 61000, home: "/var/lib/yard/home/yws-1" };
			boxes.sidecars = new DockerSidecars(async () => ({ code: 0, stdout: "", stderr: "" }), dir);
			expect(boxes.spec(account as never, "menu").docker).toBeUndefined();
			expect(boxes.setDocker("ws_1", true)).toBe(true);
			expect(boxes.setDocker("ws_1", true)).toBe(false);
			// Asked for, but no Sysbox here: still nothing.
			expect(boxes.spec(account as never, "menu").docker).toBeUndefined();
			boxes.dockerAvailable = true;
			const menu = boxes.spec(account as never, "menu");
			expect(menu.docker).toEqual({ socketDir: join(dir, "run", "ws_1", "docker"), network: "yard-ws-ws_1" });
			expect(boxes.spec(account as never, null).docker?.network).toBe("yard-ws-ws_1");
			expect(boxes.setDocker("ws_1", false)).toBe(true);
			expect(boxes.spec(account as never, "menu").docker).toBeUndefined();
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("the sidecar starts with the network first, waits for dockerd, and is removed with its network and data", async () => {
		const dir = mkdtempSync(join(tmpdir(), "yard-sidecar-"));
		const calls: string[][] = [];
		let up = false;
		const exec = async (argv: string[]) => {
			calls.push(argv);
			const line = argv.join(" ");
			if (line.startsWith("docker network inspect")) return { code: 1, stdout: "", stderr: "no such network" };
			if (line.startsWith("docker inspect")) return up ? { code: 0, stdout: "true", stderr: "" } : { code: 1, stdout: "", stderr: "no such container" };
			if (line.startsWith("docker run")) {
				up = true;
				return { code: 0, stdout: "abc", stderr: "" };
			}
			return { code: 0, stdout: "", stderr: "" };
		};
		try {
			const sidecars = new DockerSidecars(exec, dir, "yard-docker:latest", "inst_1", 1_000);
			await Promise.all([sidecars.ensure({ workspaceId: "ws_1", gid: 61000, limits: {} }), sidecars.ensure({ workspaceId: "ws_1", gid: 61000, limits: {} })]);
			const lines = calls.map((c) => c.slice(0, 3).join(" "));
			expect(lines.indexOf("docker network create")).toBeLessThan(lines.indexOf("docker run -d"));
			// Its bridge is a `yardb…` one, so the metadata rule (`-i yardb+`) covers boxes with Docker inside too.
			const created = calls.find((c) => c.slice(0, 3).join(" ") === "docker network create")!;
			expect(created).toContain(`com.docker.network.bridge.name=${workspaceBridge("ws_1")}`);
			// A subnet of the runner's pool, never one of Docker's default pools.
			expect(created[created.indexOf("--subnet") + 1]).toMatch(/^10\.213\.\d+\.0\/24$/);
			expect(workspaceBridge("ws_1")).toMatch(new RegExp(`^${BOX_BRIDGE_PREFIX}[0-9a-f]{10}$`));
			expect(workspaceBridge("ws_1")).not.toBe(boxBridge("ws_1"));
			// Two boxes starting at once share one start.
			expect(lines.filter((l) => l === "docker run -d")).toHaveLength(1);
			expect(calls.some((c) => c.includes("exec") && c.includes(sidecarName("ws_1")) && c.includes("version"))).toBe(true);
			expect(readdirSync(join(dir, "run", "ws_1"))).toEqual(["docker"]);
			await sidecars.remove("ws_1");
			expect(calls.some((c) => c.join(" ") === `docker rm -f ${sidecarName("ws_1")}`)).toBe(true);
			expect(calls.some((c) => c.join(" ") === `docker network rm ${workspaceNetwork("ws_1")}`)).toBe(true);
			expect(readdirSync(join(dir, "run", "ws_1"))).toEqual([]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("Sysbox is found in docker info's runtimes, nothing else counts", () => {
		expect(hasSysbox('{"io.containerd.runc.v2":{"path":"runc"},"runc":{"path":"runc"},"sysbox-runc":{"path":"/usr/bin/sysbox-runc"}}')).toBe(true);
		expect(hasSysbox('{"runc":{"path":"runc"},"nvidia":{"path":"nvidia-container-runtime"}}')).toBe(false);
		expect(hasSysbox('{"runc":{"path":"/usr/bin/sysbox-runc-wrapper"}}')).toBe(false);
		expect(hasSysbox("")).toBe(false);
	});
});

describe("free reports the box's cgroup limit", () => {
	const free = join(import.meta.dir, "..", "..", "..", "..", "docker", "box", "free");
	const dockerfile = readFileSync(join(import.meta.dir, "..", "..", "..", "..", "docker", "box", "Dockerfile"), "utf8");

	test("with a memory limit, free -m prints it as the total; without one it is procps' free", () => {
		const dir = mkdtempSync(join(tmpdir(), "yard-cgroup-"));
		try {
			writeFileSync(join(dir, "memory.max"), "4294967296\n");
			writeFileSync(join(dir, "memory.current"), "1073741824\n");
			writeFileSync(join(dir, "memory.stat"), "anon 805306368\nfile 268435456\nshmem 1048576\ninactive_file 134217728\n");
			const run = (...args: string[]) => Bun.spawnSync(["sh", free, ...args], { env: { ...process.env, YARD_CGROUP_DIR: dir } });
			const out = run("-m").stdout.toString();
			expect(out.split("\n")[1]).toMatch(/^Mem:\s+4096\s+768\s+3072\s+1\s+256\s+3200$/);
			expect(run("-h").stdout.toString()).toContain("4.0Gi");
			writeFileSync(join(dir, "memory.max"), "max\n");
			const host = run("-m");
			// No limit: the machine's numbers, from procps itself.
			if (Bun.which("free")) expect(host.stdout.toString().split("\n")[0]).toBe(Bun.spawnSync(["free", "-m"]).stdout.toString().split("\n")[0]!);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
		// Found before /usr/bin/free, in a login shell too.
		expect(dockerfile).toContain("ln -s /opt/yard/free /opt/yard/bin/free");
		expect(dockerfile).toMatch(/for tool in [a-z -]*\bfree\b[a-z -]*; do ln -s/);
	});
});

describe("docker exec arguments", () => {
	test("cwd, env and stdin are passed explicitly", () => {
		const args = buildExecArgs(spec, ["git", "status"], { cwd: "/var/lib/yard/home/yws-1/canvas", env: { A: "1" }, stdin: "x" });
		expect(args).toEqual(["exec", "-i", "-w", "/var/lib/yard/home/yws-1/canvas", "-e", "A=1", "yard-ws-ws_1", ...UMASK, "git", "status"]);
	});

	test("a member's command runs as their uid with the workspace group, their own home, and paths in their directory translated", () => {
		const member = { id: "usr_a", user: "ym-1-a", uid: 62005, dir: "/var/lib/yard/home/yws-1.members/ym-1-a" };
		const withMembers = { ...spec, membersDir: "/var/lib/yard/home/yws-1.members", member };
		const args = buildExecArgs(withMembers, ["tar", "-xzf", "/var/lib/yard/home/yws-1.members/ym-1-a/run/creds/t1.tgz"], { env: { CLAUDE_CONFIG_DIR: "/var/lib/yard/home/yws-1.members/ym-1-a/run/creds/t1" } });
		const at = args.indexOf("-u");
		expect(args.slice(at, at + 6)).toEqual(["-u", "62005:61000", "-e", "HOME=/home/members/ym-1-a/home", "-e", "USER=ym-1-a"]);
		expect(args).toContain("GIT_CONFIG_VALUE_0=*");
		expect(args).toContain("CLAUDE_CONFIG_DIR=/home/members/ym-1-a/run/creds/t1");
		expect(args.slice(-8)).toEqual(["yard-ws-ws_1", ...UMASK, "tar", "-xzf", "/home/members/ym-1-a/run/creds/t1.tgz"]);
		// Without a member: the box's own user, no -u.
		expect(buildExecArgs({ ...withMembers, member: undefined }, ["id"])).not.toContain("-u");
		// The member directories are mounted, and every member known is in the box's passwd.
		expect(buildRunArgs(withMembers, "yard-box:latest").join(" ")).toContain("-v /var/lib/yard/home/yws-1.members:/home/members");
		expect(boxPasswd({ ...withMembers, peers: [member] })).toContain("ym-1-a:x:62005:61000:Yard member:/home/members/ym-1-a/home:/bin/bash");
	});
});

describe("git job arguments", () => {
	const TOKEN = "ghs_secret_value";
	const args = buildJobArgs(spec, "yard-box:latest", "/var/lib/yard/box-tools", "yard-job-abc", ["python3", "/opt/yard/yard-git-auth.py", "git", "fetch"], { cwd: "/var/lib/yard/home/yws-1/menu/atlas", env: { YARD_GIT_TOKEN: TOKEN, GIT_ASKPASS: "/opt/yard/askpass.sh" } });
	const line = args.join(" ");

	test("a container of its own, removed when done, as the box's user with every restriction", () => {
		expect(args.slice(0, 4)).toEqual(["run", "--rm", "--name", "yard-job-abc"]);
		expect(line).toContain("--user 62000:61000");
		expect(line).toContain("--cap-drop ALL");
		expect(line).toContain("--security-opt no-new-privileges");
		expect(line).toContain("--network yard-box-ws_1");
		expect(line).toContain("-w /var/lib/yard/home/yws-1/menu/atlas");
		expect(line).not.toMatch(/--pid[ =]/);
		expect(line).not.toContain("--privileged");
	});

	test("the token is named, never on the command line, and the run directory is not mounted", () => {
		expect(line).not.toContain(TOKEN);
		expect(args).toContain("YARD_GIT_TOKEN");
		expect(line).not.toContain(":/run/yard");
		expect(line).not.toContain("docker.sock");
		expect(line).toContain("-v /var/lib/yard/box-tools:/opt/yard:ro");
		// Run with the box's shared umask, so files git writes stay the group's.
		expect(args.slice(-9)).toEqual(["yard-box:latest", "sh", "-c", 'umask 002; exec "$@"', "sh", "python3", "/opt/yard/yard-git-auth.py", "git", "fetch"]);
	});

	test("for a member, the job runs as their uid with their own $HOME, as their commands in the box do", () => {
		const member = { id: "usr_alex", user: "ym-1-alex", uid: 62001 } as BoxSpec["member"];
		const asAlex = buildJobArgs({ ...spec, member, membersDir: "/var/lib/yard/members/yws-1" }, "yard-box:latest", "/var/lib/yard/box-tools", "yard-job-def", ["git", "fetch"], { env: { YARD_GIT_TOKEN: TOKEN } }).join(" ");
		expect(asAlex).toContain("--user 62001:61000");
		expect(asAlex).toContain("HOME=/home/members/ym-1-alex/home");
		expect(asAlex).toContain("USER=ym-1-alex");
		expect(asAlex).toContain("-v /var/lib/yard/members/yws-1:/home/members");
		expect(asAlex).not.toContain(TOKEN);
	});
});

describe("KVM", () => {
	test("a box gets /dev/kvm and its group only when its spec asks for it, and keeps every restriction", () => {
		const plain = buildRunArgs(spec, "yard-box:latest").join(" ");
		expect(plain).not.toContain("/dev/kvm");
		expect(plain).not.toContain("--group-add");
		const args = buildRunArgs({ ...spec, kvm: { gid: 993 } }, "yard-box:latest");
		const joined = args.join(" ");
		expect(joined).toContain("--device /dev/kvm --group-add 993");
		expect(joined).toContain("--cap-drop ALL");
		expect(joined).toContain("--security-opt no-new-privileges");
		expect(joined).not.toContain("docker.sock");
		expect(args).not.toContain("--privileged");
		expect(args.filter((a) => a === "--device")).toHaveLength(1);
	});

	test("turning it on or off changes the box's shape; boxes made before it keep theirs", () => {
		expect(boxShape({ ...spec, kvm: { gid: 993 } })).not.toBe(boxShape(spec));
		expect(boxShape(spec)).toBe("////////net1");
	});

	test("the preference is remembered per workspace and used only when the machine has KVM", () => {
		const dir = mkdtempSync(join(tmpdir(), "yard-boxes-"));
		try {
			const account = { workspaceId: "ws_1", orgId: "org_1", user: "yws-1", group: "yorg-1", uid: 62000, gid: 61000, home: "/var/lib/yard/home/yws-1" } as never;
			const boxes = new BoxManager({ dataDir: dir, boxIdleMinutes: 0 }, { name: "docker" } as never);
			expect(boxes.setKvm("ws_1", true)).toBe(true);
			expect(boxes.setKvm("ws_1", true)).toBe(false);
			// The machine has no KVM: asking for it must not make `docker run` fail.
			expect(boxes.spec(account, null).kvm).toBeUndefined();
			boxes.kvmGid = 993;
			expect(boxes.spec(account, null).kvm).toEqual({ gid: 993 });
			expect(boxes.spec(account, "menu").kvm).toEqual({ gid: 993 });
			// A runner restart over the same data directory still knows.
			const again = new BoxManager({ dataDir: dir, boxIdleMinutes: 0 }, { name: "docker" } as never);
			again.kvmGid = 993;
			expect(again.spec(account, null).kvm).toEqual({ gid: 993 });
			expect(boxes.setKvm("ws_1", false)).toBe(true);
			expect(boxes.spec(account, null).kvm).toBeUndefined();
			// Another workspace on a machine with KVM never gets it without asking.
			expect(boxes.spec({ ...(account as object), workspaceId: "ws_2" } as never, null).kvm).toBeUndefined();
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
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
	const TOOLS = ["yard", "yard-acp", "yard-canvas", "yard-shot", "yard-display", "free"];

	test("the yard tools are on the PATH of a login shell, which is what a terminal starts", () => {
		// `bash -l` runs /etc/profile, which replaces the image's PATH with the system default: /usr/local/bin is
		// on it, /opt/yard/bin is not. Each tool exists in /opt/yard/bin and is linked into /usr/local/bin.
		for (const tool of TOOLS) expect(dockerfile).toMatch(new RegExp(`/opt/yard/bin/${tool}(\\s|$)`, "m"));
		const linked = dockerfile.match(/for tool in ([a-z -]+); do ln -s "\/opt\/yard\/bin\/\$tool" "\/usr\/local\/bin\/\$tool"; done/);
		expect(linked?.[1]?.split(" ").sort()).toEqual([...TOOLS].sort());
	});

	test("bun is the wrapper that opens node_modules to the group, in a login shell too, and it runs the real bun", () => {
		expect(dockerfile).toContain("ln -s /opt/yard/yard-bun.sh /opt/yard/bin/bun");
		expect(dockerfile).toContain("ln -sf /opt/yard/bin/bun /usr/local/bin/bun");
		const wrapper = readFileSync(join(import.meta.dir, "..", "..", "..", "..", "docker", "box", "yard-bun.sh"), "utf8");
		// By its full path: never itself again through PATH or /usr/local/bin.
		expect(wrapper).toContain("real=/opt/bun/bin/bun");
		expect(wrapper).not.toMatch(/^\s*(exec )?bun /m);
	});

	test.skipIf(!Bun.which("docker") || !process.env.YARD_TEST_BOX_IMAGE)("in a real box, a login shell finds every tool", () => {
		for (const tool of TOOLS) {
			const found = Bun.spawnSync(["docker", "run", "--rm", process.env.YARD_TEST_BOX_IMAGE!, "bash", "-lc", `command -v ${tool}`]);
			expect([tool, found.exitCode, found.stdout.toString().trim()]).toEqual([tool, 0, `/usr/local/bin/${tool}`]);
		}
	});
});

describe("memory kills are named in the command's own output (yard-oom.sh)", () => {
	const hook = join(import.meta.dir, "..", "..", "..", "..", "docker", "box", "yard-oom.sh");
	const dockerfile = readFileSync(join(import.meta.dir, "..", "..", "..", "..", "docker", "box", "Dockerfile"), "utf8");

	test("every non-interactive bash and every login shell in the box sources the hook", () => {
		expect(dockerfile).toContain("BASH_ENV=/opt/yard/yard-oom.sh");
		expect(dockerfile).toContain("ln -s /opt/yard/yard-oom.sh /etc/profile.d/yard-oom.sh");
		expect(dockerfile).toMatch(/COPY [^\n]*yard-oom\.sh[^\n]* \/opt\/yard\//);
	});

	/** Runs `script` as Claude Code does, in a bash with the hook and a stand-in cgroup whose oom_kill count the script may raise. */
	function run(script: string, cgroup: { limit?: string; peak?: string } = {}) {
		const dir = mkdtempSync(join(tmpdir(), "yard-oom-"));
		try {
			writeFileSync(join(dir, "memory.events"), "low 0\nhigh 0\nmax 3\noom 1\noom_kill 1\n");
			writeFileSync(join(dir, "memory.max"), `${cgroup.limit ?? "268435456"}\n`);
			writeFileSync(join(dir, "memory.peak"), `${cgroup.peak ?? "268431360"}\n`);
			const quoted = `'${script.replaceAll("'", `'\\''`)}'`;
			const env: Record<string, string> = { PATH: process.env.PATH ?? "", BASH_ENV: hook, YARD_OOM_CGROUP: dir, YARD_OOM_RECORDS: join(dir, "oom"), KILL: `printf 'oom_kill 2\\n' > ${dir}/memory.events` };
			const res = Bun.spawnSync(["bash", "-c", `source /dev/null 2>/dev/null || true && eval ${quoted} < /dev/null && pwd -P >| /dev/null`], { env });
			const records = (() => {
				try {
					return readdirSync(join(dir, "oom")).map((name) => JSON.parse(readFileSync(join(dir, "oom", name), "utf8")));
				} catch {
					return [];
				}
			})();
			return { code: res.exitCode, stderr: res.stderr.toString(), records };
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	}

	test.skipIf(!Bun.which("bash"))("a kill names the command, the limit and the peak, keeps the exit status, and leaves a record for the runner", () => {
		const res = run(`echo 'checking' && eval "$KILL" && exit 137`);
		expect(res.code).toBe(137);
		expect(res.stderr).toContain(`yard: \`echo 'checking' && eval "$KILL" && exit 137\` was killed: the box hit its 256 MB memory limit (peak 256 MB). Run the tests in smaller batches or one file at a time.`);
		expect(res.records).toEqual([expect.objectContaining({ command: `echo 'checking' && eval "$KILL" && exit 137`, exit: 137, limitBytes: 268435456, peakBytes: 268431360, kills: 1 })]);
		// Gigabytes the way people pick limits, the peak to a tenth.
		expect(run(`eval "$KILL"; exit 137`, { limit: "4294967296", peak: "4294967296" }).stderr).toContain("the box hit its 4 GB memory limit (peak 4.0 GB)");
		expect(run(`eval "$KILL"; exit 137`, { limit: "max", peak: "5000000000" }).stderr).toContain("the machine ran out of memory (peak 4.7 GB)");
	});

	test.skipIf(!Bun.which("bash"))("exit 137 without a memory kill is not called one; a kill in a shell the command started is named once", () => {
		const killed = run("sleep 30 & kill -9 $!; wait $!");
		expect(killed.code).toBe(137);
		// A SIGKILL from inside the box: said as that (`kills.test.ts`), never as memory, and nothing for the runner.
		expect(killed.stderr).toContain("was killed by a signal from inside the box (not memory, not Yard)");
		expect(killed.stderr).not.toContain("memory limit");
		expect(killed.records).toEqual([]);
		// Only the outermost shell watches: a nested bash names nothing of its own, its parent names the whole command.
		const nested = run(`bash -c 'eval "$KILL"; exit 137'`);
		expect(nested.stderr.match(/yard: /g)?.length).toBe(1);
		expect(nested.stderr).toContain(`yard: \`bash -c 'eval "$KILL"; exit 137'\` was killed`);
	});

	const image = process.env.YARD_TEST_BOX_IMAGE;
	const inBox = (script: string) => Bun.spawnSync(["docker", "run", "--rm", "--init", "--memory", "256m", "--memory-swap", "256m", image!, "bash", "-c", script]);

	test.skipIf(!Bun.which("docker") || !image)("in a real box limited to 256 MB, a command that allocates 1 GB is named in its own output", () => {
		const res = inBox(`python3 -c "x=bytearray(1<<30)"`);
		expect(res.exitCode).toBe(137);
		expect(res.stderr.toString()).toContain('yard: `python3 -c "x=bytearray(1<<30)"` was killed: the box hit its 256 MB memory limit (peak ');
	});

	test.skipIf(!Bun.which("docker") || !image)("in a real box, exit 137 from kill -9 prints no memory line", () => {
		const res = inBox("sleep 30 & kill -9 $!; wait $!");
		expect(res.stderr.toString()).not.toContain("memory limit");
		expect(res.stderr.toString()).toContain("not memory, not Yard");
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

describe("a box whose image is older than the runner gets the runner's tools", () => {
	/** `ensure` on a Docker that has the box (or not), its image labelled `context`; `marker` is what tools copied in earlier say. */
	async function ensure(box: { exists?: boolean; running?: boolean; context: string; marker?: string; pids?: string }, times = 1) {
		const dir = mkdtempSync(join(tmpdir(), "yard-tools-"));
		const calls: string[][] = [];
		const copied: Record<string, string> = {};
		const exec = async (argv: string[]) => {
			calls.push(argv);
			const verb = argv[1];
			if (verb === "inspect" && argv[3]!.includes("State.Running")) return box.exists === false ? { code: 1, stdout: "", stderr: "No such object" } : { code: 0, stdout: `${box.running ?? true}|${BOX_LAYOUT}|${boxShape(spec)}|sha256:img|owner|0|ctr1|${box.context}|${box.pids ?? "8192"}\n`, stderr: "" };
			if (verb === "inspect") return { code: 0, stdout: `ctr2|${box.context}\n`, stderr: "" };
			if (verb === "image") return { code: 0, stdout: "sha256:img\n", stderr: "" };
			if (verb === "exec") return box.marker === undefined ? { code: 1, stdout: "", stderr: "cat: no such file" } : { code: 0, stdout: `${box.marker}\n`, stderr: "" };
			if (verb === "cp") for (const name of readdirSync(argv[2]!)) copied[name] = readFileSync(join(argv[2]!, name), "utf8");
			return { code: 0, stdout: "", stderr: "" };
		};
		try {
			const driver = new DockerDriver("yard-box:latest", exec, "owner", () => null, join(dir, "data"));
			const local = { ...spec, home: join(dir, "home"), workdir: join(dir, "home"), runDir: join(dir, "run") };
			mkdirSync(local.home, { recursive: true });
			for (let i = 0; i < times; i++) await driver.ensure(local);
			return { calls, copies: calls.filter((c) => c[1] === "cp"), copied };
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	}

	test("a running box from an older image is not restarted: the tools are copied into it, once", async () => {
		const res = await ensure({ context: "0000000000000000" }, 2);
		expect(res.copies.length).toBe(1);
		expect(res.copies[0]!.slice(3)).toEqual(["yard-ws-ws_1:/opt/yard/"]);
		expect(res.copies[0]![2]).toEndWith("/box-tools/.");
		expect(res.calls.some((c) => c[1] === "rm" || c[1] === "run" || c[1] === "start")).toBe(false);
		// What agents are told to finish a prototype and a spec with is in the copy, and the marker names its context.
		expect(res.copied["yard-canvas.ts"]).toContain('case "prototype"');
		expect(res.copied["yard-canvas.ts"]).toContain('case "spec"');
		expect(res.copied[BOX_TOOLS_MARKER]!.trim()).toBe(await boxContextHash());
		expect(Object.keys(res.copied)).not.toContain("Dockerfile");
	});

	test("a box from this runner's image, or one whose tools were copied before, is left alone", async () => {
		const current = await boxContextHash();
		expect((await ensure({ context: current })).calls.some((c) => c[1] === "cp" || c[1] === "exec")).toBe(false);
		expect((await ensure({ context: "0000000000000000", marker: current })).copies).toEqual([]);
	});

	test("a box made with the old task limit gets the new one in place, running or stopped, and is not replaced", async () => {
		const current = await boxContextHash();
		for (const running of [true, false]) {
			const res = await ensure({ running, context: current, pids: "2048" });
			expect(res.calls.filter((c) => c[1] === "update")).toEqual([["docker", "update", "--pids-limit", String(BOX_PIDS_LIMIT), "yard-ws-ws_1"]]);
			expect(res.calls.some((c) => c[1] === "rm" || c[1] === "run")).toBe(false);
		}
		// Raised before a stopped box starts, so what runs in it has the new limit from the first fork.
		const stopped = (await ensure({ running: false, context: current, pids: "2048" })).calls.map((c) => c[1]);
		expect(stopped.indexOf("update")).toBeLessThan(stopped.indexOf("start"));
	});

	test("a task limit that is already high enough, unlimited or unknown is left as it is", async () => {
		const current = await boxContextHash();
		for (const pids of ["8192", "16384", "0", "-1", "<nil>"]) expect((await ensure({ context: current, pids })).calls.some((c) => c[1] === "update")).toBe(false);
	});

	test("a new box made from an image that was not rebuilt (a registry or GPU image, a failed build) gets them too", async () => {
		const res = await ensure({ exists: false, context: "<no value>" });
		// Its workspace network is looked up (and made when missing) before it starts.
		expect(res.calls.map((c) => c[1]).filter((c) => c !== "network")).toEqual(["inspect", "run", "inspect", "exec", "cp"]);
		expect(res.calls.some((c) => c[1] === "network" && c.includes("yard-box-ws_1"))).toBe(true);
	});
});

describe("box networks", () => {
	const driverWith = (boxesLeft: string) => {
		const calls: string[][] = [];
		const exec = async (argv: string[]) => {
			calls.push(argv);
			const line = argv.join(" ");
			if (line.startsWith("docker inspect -f {{index .Config.Labels \"yard.runner\"}}")) return { code: 0, stdout: "owner\n", stderr: "" };
			if (line.startsWith("docker inspect -f {{index .Config.Labels \"yard.workspace\"}}")) return { code: 0, stdout: "ws_1\n", stderr: "" };
			if (line.startsWith("docker ps -a -q")) return { code: 0, stdout: boxesLeft, stderr: "" };
			if (line.startsWith("docker network ls")) return { code: 0, stdout: "", stderr: "" };
			if (line.startsWith("docker network inspect")) return { code: 1, stdout: "", stderr: "no such network" };
			return { code: 0, stdout: "", stderr: "" };
		};
		return { calls, driver: new DockerDriver("yard-box:latest", exec, "owner", () => null) };
	};

	test("removing a workspace's last box removes its box network", async () => {
		const { calls, driver } = driverWith("");
		await driver.remove("box_1");
		expect(calls.some((c) => c.join(" ") === "docker ps -a -q --filter label=yard.box --filter label=yard.workspace=ws_1")).toBe(true);
		expect(calls.at(-1)!.join(" ")).toBe("docker network rm yard-box-ws_1");
	});

	test("a box of the workspace left (even stopped) keeps the network", async () => {
		const { calls, driver } = driverWith("abc123\n");
		await driver.remove("box_1");
		expect(calls.some((c) => c.slice(0, 3).join(" ") === "docker network rm")).toBe(false);
	});
});

describe("the bun wrapper (yard-bun.sh)", () => {
	const source = readFileSync(join(import.meta.dir, "..", "..", "..", "..", "docker", "box", "yard-bun.sh"), "utf8");
	let dir: string;
	let wrapper: string;
	const mode = (path: string) => statSync(path).mode & 0o777;

	beforeAll(() => {
		dir = mkdtempSync(join(tmpdir(), "yard-bun-"));
		// A stand-in for /opt/bun/bin/bun: an install makes its directories 0755, as bun does; its output and exit
		// code come from the arguments.
		const fake = join(dir, "fake-bun");
		writeFileSync(fake, '#!/bin/sh\necho "out $*"\necho "err $*" >&2\ncase "$1" in install|add) cd "${FAKE_ROOT:-.}"; mkdir -p node_modules/.bun/x/node_modules node_modules/.bin pkgs/a/node_modules/y; chmod 755 node_modules node_modules/.bun node_modules/.bun/x node_modules/.bun/x/node_modules node_modules/.bin pkgs/a/node_modules pkgs/a/node_modules/y ;; esac\nexit "${FAKE_CODE:-0}"\n', { mode: 0o755 });
		wrapper = join(dir, "bun");
		writeFileSync(wrapper, source.replace("real=/opt/bun/bin/bun", `real=${fake}`), { mode: 0o755 });
	});
	afterAll(() => rmSync(dir, { recursive: true, force: true }));

	const project = () => {
		const root = mkdtempSync(join(dir, "p-"));
		writeFileSync(join(root, "bun.lock"), "{}\n");
		// The checkout: the wrapper looks no further up for node_modules.
		writeFileSync(join(root, ".git"), "");
		mkdirSync(join(root, "pkgs", "a"), { recursive: true });
		return root;
	};
	const run = (cwd: string, args: string[], env: Record<string, string> = {}) => Bun.spawnSync([wrapper, ...args], { cwd, env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" });

	test("keeps bun's exit code and output for every subcommand", () => {
		const root = project();
		for (const args of [["install"], ["add", "left-pad"], ["run", "build"], ["test"], ["x", "tsc"], ["file.ts", "--flag"]]) {
			const r = run(root, args, { FAKE_CODE: "3" });
			expect([args[0], r.exitCode, r.stdout.toString(), r.stderr.toString()]).toEqual([args[0], 3, `out ${args.join(" ")}\n`, `err ${args.join(" ")}\n`]);
		}
	});

	test("only an install-type command opens the directories it made to the group", () => {
		const root = project();
		// From a workspace package: the project is the outermost directory with node_modules in the checkout.
		expect(run(join(root, "pkgs", "a"), ["install"], { FAKE_ROOT: root }).exitCode).toBe(0);
		for (const d of ["node_modules", "node_modules/.bun", "node_modules/.bun/x/node_modules", "node_modules/.bin", "pkgs/a/node_modules", "pkgs/a/node_modules/y"]) expect([d, mode(join(root, d)) & 0o020]).toEqual([d, 0o020]);

		// `--cwd` after the subcommand names the project too.
		const elsewhere = project();
		expect(run(dir, ["install", "--cwd", elsewhere], { FAKE_ROOT: elsewhere }).exitCode).toBe(0);
		expect(mode(join(elsewhere, "pkgs", "a", "node_modules")) & 0o020).toBe(0o020);

		const other = project();
		mkdirSync(join(other, "node_modules", "z"), { recursive: true });
		chmodSync(join(other, "node_modules", "z"), 0o755);
		run(other, ["run", "dev"]);
		run(other, ["test"]);
		expect(mode(join(other, "node_modules", "z"))).toBe(0o755);
	});
});
