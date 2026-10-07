import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { BOX_LAYOUT, boxShape, buildExecArgs, buildRunArgs, dataDirNotOnHost, DockerDriver, hostPathMismatch, isWindowsPath, toBoxPath } from "./docker.ts";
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

	test("the layout is unchanged, so Linux boxes are reused", () => {
		expect(BOX_LAYOUT).toBe("5");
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
		expect(args).toEqual(["exec", "-w", "/var/lib/yard/home/yws-1/repos/app", "-e", "P=/var/lib/yard/home/yws-1/x", "yard-ws-ws_1", "git", "-C", "/var/lib/yard/home/yws-1/repos/app", "status"]);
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

	test.skipIf(!Bun.which("bash"))("exit 137 without a memory kill, or a kill in a shell the command started, says nothing more", () => {
		const killed = run("sleep 30 & kill -9 $!; wait $!");
		expect(killed.code).toBe(137);
		expect(killed.stderr).not.toContain("yard:");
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
		const res = inBox("sleep 30 & kill -9 $!; wait");
		expect(res.stderr.toString()).not.toContain("yard:");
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
