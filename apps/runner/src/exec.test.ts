import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "@yard/shared/testing";
import { hostCwd, hostExec, resolveProgram, unrunnableOnPath } from "./exec.ts";

test("a path is run as it is, also a Windows path with backslashes; only a bare name is looked up on PATH", () => {
	for (const path of ["/opt/yard/yard", "./yard", "C:\\Users\\h\\AppData\\Local\\Yard\\bin\\.yard-0.67.1.new.exe", "bin\\yard.exe"]) {
		expect(resolveProgram(path, { PATH: "" })).toBe(path);
		expect(unrunnableOnPath(path, { PATH: "" })).toBeNull();
	}
	expect(resolveProgram("no-such-program-anywhere", { PATH: "" })).toBeNull();
});

const startedIn = process.cwd();
const dirs: string[] = [];
afterEach(() => {
	process.chdir(startedIn);
	for (const dir of dirs.splice(0)) {
		chmodSync(dir, 0o755);
		rmSync(dir, { recursive: true, force: true });
	}
});

/** Host commands (docker, useradd, …): the program by its absolute path, in a directory this account can enter. */
describe("host commands", () => {
	test("run from a working directory this account cannot enter (su <user> from /root)", async () => {
		const locked = tempDir("yard-cwd-");
		dirs.push(locked);
		mkdirSync(join(locked, "inside"));
		process.chdir(join(locked, "inside"));
		chmodSync(locked, 0o000);
		// The incident's shape: the process sits in a directory it may not read or enter.
		expect(hostCwd()).not.toStartWith(locked);
		const res = await hostExec(["sh", "-c", "pwd; echo ok"]);
		expect(res.code).toBe(0);
		expect(res.stdout).toContain("ok");
		expect(res.stdout.split("\n")[0]).not.toStartWith(locked);
	});

	test("a program on no PATH folder is a failed result that says ENOENT, not a crash", async () => {
		const res = await hostExec(["yard-no-such-program"]);
		expect(res.code).toBe(127);
		expect(res.stderr).toStartWith("ENOENT");
	});

	test("a program that cannot be started keeps the error code and names its path and directory", async () => {
		const dir = tempDir("yard-noexec-");
		dirs.push(dir);
		const program = join(dir, "docker");
		writeFileSync(program, "#!/bin/sh\necho hi\n", { mode: 0o644 });
		const res = await hostExec([program, "version"]);
		expect(res.code).not.toBe(0);
		expect(res.stderr).toContain("EACCES");
		expect(res.stderr).toContain(program);
	});
});

test("a program on PATH this account may not run is not reported as missing", async () => {
	const dir = tempDir("yard-noexec-");
	dirs.push(dir);
	writeFileSync(join(dir, "yard-test-docker"), "#!/bin/sh\n", { mode: 0o644 });
	const res = await hostExec(["yard-test-docker", "version"], { env: { PATH: `${dir}:/usr/bin:/bin` } });
	expect(res.code).toBe(126);
	expect(res.stderr).toStartWith("EACCES");
	expect(res.stderr).toContain(join(dir, "yard-test-docker"));
});
