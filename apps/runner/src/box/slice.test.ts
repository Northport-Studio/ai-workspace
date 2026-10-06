import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import type { HostExec } from "../exec.ts";
import { budgetFor, helperArgs, hostReserve, manualInstallCommand, setupBoxBudget, sliceUnit, type SliceContext } from "./slice.ts";

const GB = 1024 ** 3;
const DEFAULTS = { hostReserveCpus: null, hostReserveMemoryMb: null, manageHostSlice: true, boxImage: "yard-box:latest" };
const compose: SliceContext = { platform: "linux", root: true, inContainer: true, systemd: false };
const rootService: SliceContext = { platform: "linux", root: true, inContainer: false, systemd: true };

/** A Docker host with 8 cores and 32 GB; records every command it is asked to run. */
function fakeDocker(info = "8|34359738368|systemd|2|Ubuntu 24.04 LTS", options: { image?: boolean; helper?: number } = {}) {
	const calls: string[][] = [];
	const exec: HostExec = async (argv) => {
		calls.push(argv);
		if (argv[1] === "info") return { code: 0, stdout: `${info}\n`, stderr: "" };
		if (argv[1] === "image") return { code: options.image === false ? 1 : 0, stdout: "sha256:abc", stderr: "" };
		if (argv[1] === "run") return { code: options.helper ?? 0, stdout: "", stderr: options.helper ? "nsenter: Operation not permitted" : "" };
		return { code: 0, stdout: "", stderr: "" };
	};
	return { exec, calls, helpers: () => calls.filter((c) => c[0] === "docker" && c[1] === "run") };
}

describe("the box budget", () => {
	test("by default 15% of the machine is kept for the host, at least one core and 1 GB", () => {
		expect(hostReserve({ cpus: 8, memBytes: 32 * GB }, DEFAULTS)).toEqual({ cpus: 1, memoryMb: 4915 });
		expect(hostReserve({ cpus: 32, memBytes: 4 * GB }, DEFAULTS)).toEqual({ cpus: 5, memoryMb: 1024 });
		expect(budgetFor({ cpus: 8, memBytes: 32 * GB }, { cpus: 1, memoryMb: 4915 })).toEqual({ cpus: 7, memoryMb: 27853 });
	});

	test("a reserve of 0 leaves that resource uncapped; a tiny machine still leaves the boxes a core", () => {
		const reserve = hostReserve({ cpus: 8, memBytes: 32 * GB }, { hostReserveCpus: 0, hostReserveMemoryMb: 0 });
		expect(budgetFor({ cpus: 8, memBytes: 32 * GB }, reserve)).toEqual({ cpus: null, memoryMb: null });
		expect(budgetFor({ cpus: 1, memBytes: 2 * GB }, hostReserve({ cpus: 1, memBytes: 2 * GB }, DEFAULTS)).cpus).toBe(1);
	});

	test("the slice caps every box together, and weighs it below the host's own services", () => {
		const unit = sliceUnit({ cpus: 7, memoryMb: 27853 });
		expect(unit).toContain("[Slice]\nCPUWeight=50\nIOWeight=50\nCPUQuota=700%\nMemoryHigh=27853M\nMemoryMax=29246M\n");
		// It goes into a single-quoted shell string when a person installs it.
		expect(unit).not.toContain("'");
		expect(manualInstallCommand(unit)).toStartWith("printf '%s' '# Written by the Yard runner.");
		// No reserve: only the weights.
		expect(sliceUnit({ cpus: null, memoryMb: null })).not.toMatch(/CPUQuota|MemoryHigh|MemoryMax/);
	});

	test("the helper enters the host's mount namespace from a one-shot container, with no network", () => {
		const args = helperArgs("yard-box:latest", "[Slice]\n");
		expect(args.slice(0, 6)).toEqual(["run", "--rm", "--privileged", "--pid", "host", "--network"]);
		expect(args).toContain("YARD_SLICE=[Slice]\n");
		expect(args.slice(args.indexOf("yard-box:latest") + 1, -1)).toEqual(["-t", "1", "-m", "--", "sh", "-c"]);
		expect(args.at(-1)).toContain("> /etc/systemd/system/yard.slice && systemctl daemon-reload");
	});
});

describe("setting up the slice", () => {
	test("in the compose container, a helper installs it and boxes go into it; the numbers are the host's", async () => {
		const docker = fakeDocker();
		const found = await setupBoxBudget({ config: DEFAULTS, exec: docker.exec, ctx: compose });
		expect(found.budget).toEqual({ cpus: 7, memoryMb: 27853, slice: true });
		expect(found.machine).toMatchObject({ cpus: 8, memBytes: 32 * GB });
		expect(docker.helpers()).toHaveLength(1);
	});

	test("with RUNNER_MANAGE_HOST_SLICE=0 no helper runs and the boxes are held to the budget one by one", async () => {
		const docker = fakeDocker();
		const found = await setupBoxBudget({ config: { ...DEFAULTS, manageHostSlice: false }, exec: docker.exec, ctx: compose });
		expect(found.budget).toEqual({ cpus: 7, memoryMb: 27853, slice: false });
		expect(docker.helpers()).toHaveLength(0);
	});

	test("the cgroupfs driver, cgroup v1, Docker Desktop and a user service go without the slice", async () => {
		for (const [info, ctx] of [
			["8|34359738368|cgroupfs|2|Ubuntu", compose],
			["8|34359738368|systemd|1|CentOS", compose],
			["8|34359738368|cgroupfs|2|Docker Desktop", { ...compose, platform: "darwin" }],
			["8|34359738368|systemd|2|Debian", { ...rootService, root: false }],
		] as const) {
			const docker = fakeDocker(info);
			const found = await setupBoxBudget({ config: DEFAULTS, exec: docker.exec, ctx, sliceFile: join(mkdtempSync(join(tmpdir(), "yard-slice-")), "yard.slice") });
			expect([info, found.budget.slice, found.budget.cpus]).toEqual([info, false, 7]);
			expect(docker.helpers()).toHaveLength(0);
		}
	});

	test("a helper that fails leaves the slice out; a missing box image is tried again later", async () => {
		expect((await setupBoxBudget({ config: DEFAULTS, exec: fakeDocker(undefined, { helper: 1 }).exec, ctx: compose })).budget.slice).toBe(false);
		const waiting = await setupBoxBudget({ config: DEFAULTS, exec: fakeDocker(undefined, { image: false }).exec, ctx: compose });
		expect([waiting.budget.slice, waiting.retry]).toEqual([false, true]);
	});

	test("as a root systemd service the runner writes the unit itself, and reloads only when it changed", async () => {
		const file = join(mkdtempSync(join(tmpdir(), "yard-slice-")), "yard.slice");
		const docker = fakeDocker();
		const found = await setupBoxBudget({ config: DEFAULTS, exec: docker.exec, ctx: rootService, sliceFile: file });
		expect(found.budget.slice).toBe(true);
		expect(readFileSync(file, "utf8")).toBe(sliceUnit({ cpus: 7, memoryMb: 27853 }));
		await setupBoxBudget({ config: DEFAULTS, exec: docker.exec, ctx: rootService, sliceFile: file });
		expect(docker.calls.filter((c) => c[0] === "systemctl")).toEqual([["systemctl", "daemon-reload"]]);
		// A new reserve rewrites it.
		await setupBoxBudget({ config: { ...DEFAULTS, hostReserveCpus: 2 }, exec: docker.exec, ctx: rootService, sliceFile: file });
		expect(readFileSync(file, "utf8")).toContain("CPUQuota=600%");
		expect(docker.helpers()).toHaveLength(0);
	});
});
