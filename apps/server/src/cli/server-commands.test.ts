import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { legacyMachineArgv, SERVER_COMMANDS } from "./server-commands.ts";

const CLI = join(import.meta.dir, "..", "cli.ts");
const yard = (...args: string[]) => {
	const p = Bun.spawnSync(["bun", CLI, ...args], { stdout: "pipe", stderr: "pipe", env: { ...process.env, YARD_HOME: "/nonexistent-yard-home" } });
	return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
};

// process.argv is [runtime, program, ...]: `bun cli.ts`, or `bun /$bunfs/root/yard` for the compiled binary.
const at = (...args: string[]) => ["bun", "/usr/local/bin/yard", ...args];

describe("yard server", () => {
	test("the forms installed machines run still reach yard server", () => {
		expect(legacyMachineArgv(at("runner", "start"))).toEqual(at("server", "start"));
		expect(legacyMachineArgv(at("start"))).toEqual(at("server", "start"));
		for (const sub of ["up", "status", "connect", "update-guard"]) expect(legacyMachineArgv(at("runner", sub, "--json"))).toEqual(at("server", sub, "--json"));
	});

	test("nothing else is forwarded", () => {
		expect(legacyMachineArgv(at("runner", "list"))).toBeNull();
		expect(legacyMachineArgv(at("runner"))).toBeNull();
		expect(legacyMachineArgv(at("server", "start"))).toBeNull();
		expect(legacyMachineArgv(at("status"))).toBeNull();
	});

	test("every forwarded command is a yard server command", () => {
		for (const sub of ["start", "up", "status", "connect", "update-guard"]) expect(SERVER_COMMANDS.has(sub)).toBe(true);
	});

	test("the old names are refused and say where they went", () => {
		const runner = yard("runner", "list");
		expect(runner.code).toBe(1);
		expect(runner.err).toContain("yard server");
		const connect = yard("connect");
		expect(connect.code).toBe(1);
		expect(connect.err).toContain("yard server connect");
		const login = yard("login");
		expect(login.code).toBe(1);
		expect(login.err).toContain("yard server connect");
		const unknown = yard("server", "nope");
		expect(unknown.code).toBe(1);
		expect(unknown.err).toContain("unknown command: yard server nope");
	});

	test("yard server lists the machine commands and the instance", () => {
		const help = yard("server");
		expect(help.code).toBe(0);
		expect(help.out).toContain("yard server instance");
		expect(yard("server", "instance", "help").code).toBe(0);
	});
});
