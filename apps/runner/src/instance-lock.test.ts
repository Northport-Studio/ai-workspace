import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { acquireInstanceLock, heartbeatInstanceLock, heldByOtherRunner, lockPath, otherInstance, proc, readRuntimeStatus, releaseInstanceLock, runningInstance, runtimeStatusPath, tokenFingerprint, writeRuntimeStatus } from "./instance-lock.ts";

const dirs: string[] = [];
const fresh = () => {
	const dir = mkdtempSync(join(tmpdir(), "yard-lock-"));
	dirs.push(dir);
	return dir;
};
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("one runner per data directory", () => {
	test("the first start takes the lock, and gives it up when it stops", () => {
		const dir = fresh();
		expect(acquireInstanceLock(dir)).toBeNull();
		expect(runningInstance(dir)).toBe(process.pid);
		releaseInstanceLock(dir);
		expect(runningInstance(dir)).toBeNull();
	});

	test("a second start is refused while the first one runs", () => {
		const dir = fresh();
		const other = Bun.spawn(["sleep", "30"]);
		try {
			writeFileSync(lockPath(dir), `${other.pid}\n`);
			expect(acquireInstanceLock(dir)).toBe(other.pid);
			// Refused, so it leaves the other's lock alone.
			releaseInstanceLock(dir);
			expect(runningInstance(dir)).toBe(other.pid);
		} finally {
			other.kill();
		}
	});

	test("a lock left by a runner that was killed is taken over", async () => {
		const dir = fresh();
		const gone = Bun.spawn(["true"]);
		await gone.exited;
		writeFileSync(lockPath(dir), `${gone.pid}\n`);
		expect(acquireInstanceLock(dir)).toBeNull();
		expect(runningInstance(dir)).toBe(process.pid);
		writeFileSync(lockPath(dir), "not a pid\n");
		expect(acquireInstanceLock(dir)).toBeNull();
	});

	test("a lock whose pid is alive again as another process (a restarted container's pid 1) is taken over", () => {
		const dir = fresh();
		const other = Bun.spawn(["sleep", "30"]);
		try {
			// Same live pid, but a start time that is not its own: the runner that wrote it is gone.
			writeFileSync(lockPath(dir), `${other.pid} 1\n`);
			if (process.platform === "linux") expect(acquireInstanceLock(dir)).toBeNull();
		} finally {
			other.kill();
		}
	});

	test("without /proc (Windows, macOS), a live pid in a lock nobody refreshed is a pid used again: taken over", () => {
		const dir = fresh();
		const other = Bun.spawn(["sleep", "30"]);
		const root = proc.root;
		proc.root = join(dir, "no-proc");
		try {
			writeFileSync(lockPath(dir), `${other.pid} - ${hostname()}\n`);
			// Refreshed lately: that runner lives.
			expect(otherInstance(dir)).toBe(other.pid);
			// Left behind by a runner killed a minute ago, its pid now another program's.
			const old = new Date(Date.now() - 60_000);
			utimesSync(lockPath(dir), old, old);
			expect(otherInstance(dir)).toBeNull();
			expect(acquireInstanceLock(dir)).toBeNull();
			expect(runningInstance(dir)).toBe(process.pid);
		} finally {
			proc.root = root;
			other.kill();
		}
	});

	test("a lock naming this very process is not another runner", () => {
		const dir = fresh();
		writeFileSync(lockPath(dir), `${process.pid}\n`);
		expect(otherInstance(dir)).toBeNull();
		expect(runningInstance(dir)).toBe(process.pid);
	});
});

describe("a data directory shared by containers", () => {
	test("a lock another container refreshed lately is held, even when its pid is this process's own", () => {
		const dir = fresh();
		// Every container's runner is pid 1: the pid alone proves nothing.
		writeFileSync(lockPath(dir), `${process.pid} - other-container\n`);
		expect(acquireInstanceLock(dir)).toBe(process.pid);
		expect(otherInstance(dir)).toBe(process.pid);
		// Refused, so it leaves the other's lock alone.
		releaseInstanceLock(dir);
		heartbeatInstanceLock(dir);
		expect(readFileSync(lockPath(dir), "utf8")).toBe(`${process.pid} - other-container\n`);
	});

	test("a lock another container stopped refreshing is taken over", () => {
		const dir = fresh();
		writeFileSync(lockPath(dir), "1 - other-container\n");
		const old = new Date(Date.now() - 60_000);
		utimesSync(lockPath(dir), old, old);
		expect(acquireInstanceLock(dir)).toBeNull();
		expect(runningInstance(dir)).toBe(process.pid);
	});

	test("the holder's heartbeat keeps its lock fresh, and releasing removes it", () => {
		const dir = fresh();
		expect(acquireInstanceLock(dir)).toBeNull();
		const old = new Date(Date.now() - 60_000);
		utimesSync(lockPath(dir), old, old);
		heartbeatInstanceLock(dir);
		expect(Date.now() - Bun.file(lockPath(dir)).lastModified).toBeLessThan(10_000);
		releaseInstanceLock(dir);
		expect(existsSync(lockPath(dir))).toBe(false);
	});

	test("two runners (two tokens, say two organizations) on one data directory: the lock says it is another runner, not this one's old container", () => {
		const dir = fresh();
		writeFileSync(lockPath(dir), `1 - other-container ${tokenFingerprint("yrn_org_a")}\n`);
		expect(heldByOtherRunner(dir, "yrn_org_b")).toBe(true);
		// The same runner's earlier container (a redeploy) is waited for, not reported.
		expect(heldByOtherRunner(dir, "yrn_org_a")).toBe(false);
		// A lock written before the lock named its runner says nothing either way.
		writeFileSync(lockPath(dir), "1 - other-container\n");
		expect(heldByOtherRunner(dir, "yrn_org_b")).toBe(false);
	});

	test("the lock names the holder's runner, and follows a token rotation", () => {
		const dir = fresh();
		expect(acquireInstanceLock(dir, "yrn_old")).toBeNull();
		expect(readFileSync(lockPath(dir), "utf8").trim().split(" ")[3]).toBe(tokenFingerprint("yrn_old"));
		heartbeatInstanceLock(dir, "yrn_new");
		expect(readFileSync(lockPath(dir), "utf8").trim().split(" ")[3]).toBe(tokenFingerprint("yrn_new"));
		// Not the secret itself.
		expect(readFileSync(lockPath(dir), "utf8")).not.toContain("yrn_new");
		releaseInstanceLock(dir);
	});

	test("a lock from this host whose pid is gone is taken over", async () => {
		const dir = fresh();
		const gone = Bun.spawn(["true"]);
		await gone.exited;
		writeFileSync(lockPath(dir), `${gone.pid} - ${hostname()}\n`);
		expect(acquireInstanceLock(dir)).toBeNull();
	});
});

describe("starting a runner where one already runs", () => {
	const cli = join(import.meta.dir, "cli.ts");
	/** `yard runner start` on a data directory whose lock a live process holds, enrolled with an API nobody answers on. */
	const setup = () => {
		const dir = fresh();
		writeFileSync(join(dir, "config.json"), JSON.stringify({ apiUrl: "http://127.0.0.1:9", token: "yrn_test_token_not_real_000", mode: "direct" }));
		const holder = Bun.spawn(["sleep", "30"]);
		writeFileSync(lockPath(dir), `${holder.pid}\n`);
		const env = { ...process.env, RUNNER_DATA_DIR: dir, RUNNER_DRIVER: "process", RUNNER_UNSAFE_NO_ISOLATION: "1", RUNNER_POSIX_MODE: "off", YARD_SERVICE: "" };
		return { dir, holder, env };
	};

	test("in a terminal: it says so, how to reach the one that runs, and exits 0 without starting", async () => {
		const { dir, holder, env } = setup();
		try {
			writeRuntimeStatus(dir, { pid: holder.pid, startedAt: new Date().toISOString(), version: "0.0.0", service: "systemd", apiUrl: "https://api.example", connected: true, runnerId: "rnr_x", changedAt: new Date().toISOString() });
			expect(readRuntimeStatus(dir)?.runnerId).toBe("rnr_x");
			const proc = Bun.spawn(["bun", cli, "runner", "start"], { env, stdout: "pipe", stderr: "pipe" });
			const [out, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
			expect(code).toBe(0);
			expect(out).toContain(`already running on this data directory (pid ${holder.pid}, the background service, systemd)`);
			expect(out).toContain("yard runner service stop");
			expect(out).toContain("connected to https://api.example as rnr_x");
			// It left the other one's lock alone.
			expect(runningInstance(dir)).toBe(holder.pid);
		} finally {
			holder.kill();
		}
	});

	test("`up` in a terminal: it says so and exits 0 without starting", async () => {
		const { dir, holder, env } = setup();
		try {
			const proc = Bun.spawn(["bun", cli, "runner", "up"], { env, stdout: "pipe", stderr: "pipe" });
			const [out, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
			expect(code).toBe(0);
			expect(out).toContain(`already running on this data directory (pid ${holder.pid}, started in a terminal)`);
			expect(runningInstance(dir)).toBe(holder.pid);
		} finally {
			holder.kill();
		}
	});

	test("`up` where another organization's runner holds the data directory: it says to give this one its own RUNNER_DATA_DIR", async () => {
		const { dir, holder, env } = setup();
		try {
			writeFileSync(lockPath(dir), `${holder.pid} - ${hostname()} ${tokenFingerprint("yrn_another_org_token")}\n`);
			const proc = Bun.spawn(["bun", cli, "runner", "up"], { env, stdout: "pipe", stderr: "pipe" });
			const [out, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
			expect(code).toBe(0);
			expect(out).toContain(`a different computer (another token) uses ${dir}`);
			expect(out).toContain(`RUNNER_DATA_DIR=${dir}/runner-2`);
		} finally {
			holder.kill();
		}
	});

	test("`up` as the service or a container's pid 1: it waits for the other one instead of exiting (no restart loop)", async () => {
		const { dir, holder, env } = setup();
		const proc = Bun.spawn(["bun", cli, "runner", "up"], { env: { ...env, YARD_SERVICE: "systemd" }, stdout: "pipe", stderr: "pipe" });
		try {
			await new Promise((resolve) => setTimeout(resolve, 1500));
			expect(proc.exitCode).toBeNull();
			expect(runningInstance(dir)).toBe(holder.pid);
		} finally {
			holder.kill();
			proc.kill();
			await Promise.race([proc.exited, new Promise((resolve) => setTimeout(resolve, 5000))]);
			proc.kill(9);
		}
	}, 30_000);

	test("as the service: it waits for the other one instead of exiting (no crash loop), then takes over", async () => {
		const { dir, holder, env } = setup();
		const proc = Bun.spawn(["bun", cli, "runner", "start"], { env: { ...env, YARD_SERVICE: "systemd" }, stdout: "pipe", stderr: "pipe" });
		try {
			await new Promise((resolve) => setTimeout(resolve, 1500));
			expect(proc.exitCode).toBeNull();
			expect(runningInstance(dir)).toBe(holder.pid);
			holder.kill();
			await holder.exited;
			// Generous: the process loads the whole runner before it writes its status, and the suite runs beside other stacks.
			const deadline = Date.now() + 45_000;
			while (readRuntimeStatus(dir)?.pid !== proc.pid && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100));
			expect(runningInstance(dir)).toBe(proc.pid);
			// It says what it is: the service, not yet connected (nobody answers on that API).
			const status = JSON.parse(readFileSync(runtimeStatusPath(dir), "utf8"));
			expect(status).toMatchObject({ pid: proc.pid, service: "systemd", connected: false });
		} finally {
			holder.kill();
			proc.kill();
			await Promise.race([proc.exited, new Promise((resolve) => setTimeout(resolve, 5000))]);
			proc.kill(9);
		}
	}, 90_000);
});
