/**
 * `yard run [--on <machine>] [--tests] [--project <id>] -- <command…>` (plan O, O29): run a command of a project on
 * one of its organization's machines, or here.
 *
 * Where it goes: `--on`, else `[runs.tests] on` for `--tests`, else `[runs] default` of the project's `yard.toml`;
 * none of them, `local` or `own_machine` runs it here. A sleeping box is given 5 minutes to wake ("Waiting for box");
 * after that ("Box unreachable") the run falls back to here, unless `[runs] fallback = "none"`. A run longer than
 * `[runs] max_minutes` is stopped ("Over run-minutes").
 */
import type { MachineRow, RemoteRunLog, RunConfig } from "@yard/shared/contract";
import { RUN_WAIT_STATUS, RUN_WAKE_WAIT_MS } from "@yard/shared/contract";
import { isRemoteRunDone } from "@yard/shared";
import { loadRunConfig } from "../config/yard-toml.ts";
import { explain, session, unwrap } from "./api.ts";
import { arg, fail, has, say } from "./util.ts";
import { orgOf } from "./workspace.ts";

export const USAGE = `usage:
  yard run [--on <machine>] [--tests] [--project <id>] -- <command…>
                                    Run a command on a machine of the organization (its yard.toml [runs] says which), or here
  --on <machine>   a machine by name, remote_box (a box of the organization) or local
  --project <id>   the project the command belongs to (in a box: $YARD_CONTAINER)
  --fallback local|none   when the machine cannot be reached: run here (default) or fail
  --max-minutes <n>       stop the run after this long (at most 120)`;

/** How often a waiting run looks again. */
const POLL_MS = 3_000;
const WAKE_POLL_MS = 10_000;

export interface RunDeps {
	machines(): Promise<MachineRow[]>;
	choose(container: string, runnerId: string): Promise<void>;
	start(container: string, command: string, timeoutMinutes?: number): Promise<{ id: string }>;
	poll(container: string, runId: string, since: number): Promise<RemoteRunLog>;
	local(command: string[]): Promise<number>;
	sleep(ms: number): Promise<void>;
	now(): number;
	say(line: string): void;
}

export interface RunPlan {
	target: string | null;
	fallback: RunConfig["fallback"];
	maxMinutes?: number;
	command: string[];
	container: string | null;
}

/** A command line as one string a shell runs as given. */
export const shellJoin = (argv: string[]): string => argv.map((a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`)).join(" ");

/** The machine a target names: by id or name; `remote_box` is a box, online first. */
export function pickMachine(machines: MachineRow[], target: string): MachineRow | null {
	if (target === "remote_box") {
		const boxes = machines.filter((m) => m.kind === "box");
		return boxes.find((m) => m.online) ?? boxes[0] ?? null;
	}
	return machines.find((m) => m.id === target) ?? machines.find((m) => m.name === target) ?? machines.find((m) => m.name.toLowerCase() === target.toLowerCase()) ?? null;
}

const isHere = (target: string | null) => !target || target === "local" || target === "own_machine";

export async function runOn(deps: RunDeps, plan: RunPlan): Promise<number> {
	if (!plan.command.length) throw new Error("what should run? yard run --on <machine> -- <command…>");
	if (isHere(plan.target)) return deps.local(plan.command);
	if (!plan.container) throw new Error("a remote run belongs to a project: give --project <id> (in a box, $YARD_CONTAINER is used)");
	const fallBack = async (why: string): Promise<number> => {
		deps.say(why);
		if (plan.fallback === "none") return 1;
		deps.say("Running it here instead.");
		return deps.local(plan.command);
	};
	let machine = pickMachine(await deps.machines(), plan.target!);
	if (!machine) throw new Error(`no machine ${plan.target} in this organization`);
	if (!machine.online) {
		if (machine.kind !== "box") return fallBack(`${machine.name} is offline.`);
		// Choosing it is what wakes a sleeping box (when the organization lets boxes be woken).
		await deps.choose(plan.container, machine.id);
		deps.say(`${RUN_WAIT_STATUS.waiting}: ${machine.name}…`);
		const until = deps.now() + RUN_WAKE_WAIT_MS;
		while (!machine.online && deps.now() < until) {
			await deps.sleep(WAKE_POLL_MS);
			machine = pickMachine(await deps.machines(), machine.id) ?? machine;
		}
		if (!machine.online) return fallBack(`${RUN_WAIT_STATUS.unreachable}: ${machine.name} did not wake in ${RUN_WAKE_WAIT_MS / 60_000} minutes.`);
	} else await deps.choose(plan.container, machine.id);
	const timeout = plan.maxMinutes ? Math.min(plan.maxMinutes, 120) : undefined;
	const run = await deps.start(plan.container, shellJoin(plan.command), timeout);
	deps.say(`running on ${machine.name} (${run.id})`);
	const startedAt = deps.now();
	let since = 0;
	for (;;) {
		const log = await deps.poll(plan.container, run.id, since);
		for (const line of log.lines) deps.say(line);
		since = log.total;
		if (isRemoteRunDone(log.run.state)) {
			const over = plan.maxMinutes != null && (log.run.error?.includes(RUN_WAIT_STATUS.overMinutes) || ((log.run.state === "cancelled" || log.run.state === "error") && deps.now() - startedAt >= plan.maxMinutes * 60_000));
			if (over) deps.say(`${RUN_WAIT_STATUS.overMinutes}: stopped after ${plan.maxMinutes} minutes ([runs] max_minutes).`);
			else if (log.run.error) deps.say(log.run.error);
			return log.run.exitCode ?? (log.run.state === "passed" ? 0 : 1);
		}
		await deps.sleep(POLL_MS);
	}
}

/** The plan from the flags and the `yard.toml` in this directory. */
export function planFrom(argv: string[], dir: string, env: Record<string, string | undefined> = process.env): RunPlan {
	const dash = argv.indexOf("--");
	const command = dash > -1 ? argv.slice(dash + 1) : [];
	const config = loadRunConfig(dir);
	if (!config.ok) throw new Error(config.error);
	const runs = config.runs;
	const tests = has("tests");
	const target = arg("on") ?? (tests ? runs?.tests?.on : undefined) ?? runs?.default ?? null;
	const fallbackFlag = arg("fallback");
	if (fallbackFlag !== undefined && fallbackFlag !== "local" && fallbackFlag !== "none") throw new Error("--fallback is local or none");
	const minutesFlag = arg("max-minutes");
	const maxMinutes = minutesFlag !== undefined ? Number(minutesFlag) : runs?.max_minutes;
	if (maxMinutes !== undefined && !(Number.isInteger(maxMinutes) && maxMinutes > 0)) throw new Error("--max-minutes is a whole number of minutes");
	return { target, fallback: (fallbackFlag as RunPlan["fallback"]) ?? runs?.fallback, ...(maxMinutes ? { maxMinutes } : {}), command, container: arg("project") ?? env.YARD_CONTAINER ?? null };
}

export async function runCommand(): Promise<number> {
	if (has("help") && process.argv.indexOf("--help") < (process.argv.indexOf("--") + 1 || Number.POSITIVE_INFINITY)) {
		say(USAGE);
		return 0;
	}
	try {
		const plan = planFrom(process.argv, process.cwd());
		const local = async (command: string[]) => Bun.spawn(command, { stdio: ["inherit", "inherit", "inherit"] }).exited;
		if (isHere(plan.target)) return await runOn({ local } as RunDeps, plan);
		const s = await session();
		const org = await orgOf(s);
		const deps: RunDeps = {
			machines: async () => (await unwrap(s.client.GET("/v1/orgs/{org}/machines", { params: { path: { org } } }))).machines,
			choose: async (id, runnerId) => void (await unwrap(s.client.PUT("/v1/containers/{id}/remote-runner", { params: { path: { id } }, body: { runnerId, scope: "project" } }))),
			start: (id, command, timeoutMinutes) => unwrap(s.client.POST("/v1/containers/{id}/remote-runs", { params: { path: { id } }, body: { command, probe: false, ...(timeoutMinutes ? { timeoutMinutes } : {}) } })),
			poll: (id, run, since) => unwrap(s.client.GET("/v1/containers/{id}/remote-runs/{run}", { params: { path: { id, run }, query: { since } } })),
			local,
			sleep: (ms) => Bun.sleep(ms),
			now: () => Date.now(),
			say,
		};
		return await runOn(deps, plan);
	} catch (err) {
		fail(explain(err));
		return 1;
	}
}
