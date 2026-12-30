/**
 * `yard machines …` (plan O, O28): add this computer (or a server) to an organization with the one-time code from
 * Settings → Machines, check that machines are online and have room, and list them.
 *
 *   yard machines add <name> --code <code> [--host <host>] [--region <region>] [--server <url>] [--no-start]
 *   yard machines check [<name>] [--json]
 *   yard machines list [--json]
 *
 * `add` needs no sign-in: the code is the credential, once, for 15 minutes. It gets a setup token and hands it to
 * `yard runner up` through the environment (never on a command line others can read), so the machine connects once
 * and is given its own token.
 */
import type { MachineList, MachineRow, RedeemedMachine } from "@yard/shared/contract";
import { apiUrl, explain, type Session, session, unwrap } from "./api.ts";
import { selfArgv } from "./runner-shared.ts";
import { arg, fail, has, positionals, say } from "./util.ts";
import { orgOf } from "./workspace.ts";

const VALUE_FLAGS = ["server", "api", "org", "code", "host", "region"];
export const USAGE = `usage:
  yard machines add <name> --code <code> [--host <host>] [--region <region>] [--server <url>] [--no-start]
                                    Add this machine with the code from Settings → Machines → Add machine
  yard machines check [<name>] [--json]
                                    Are the organization's machines (or one) online, with room on their disks
  yard machines list [--json]       The organization's machines: owner, storage, mode, status`;

const GB = 1024 ** 3;

const MODE_LABEL: Record<MachineRow["mode"], string> = { full: "Full copy", newest: "Keeps newest", on_demand: "On demand", runner_only: "Runner only" };

/** `120 / 500 GB free`, or `disk not reported`. */
export function diskLine(m: Pick<MachineRow, "disk">): string {
	if (!m.disk) return "disk not reported";
	return `${Math.round(m.disk.freeBytes / GB)} / ${Math.round(m.disk.totalBytes / GB)} GB free`;
}

/** One line of `yard machines list`. */
export function machineLine(m: MachineRow): string {
	const mode = m.kind === "phone" ? "upload source" : MODE_LABEL[m.mode];
	return `${m.status.padEnd(9)} ${m.name.padEnd(24)} ${(m.owner?.name ?? "organization").padEnd(16)} ${mode.padEnd(13)} ${diskLine(m)}`;
}

/** What is wrong with a machine, if anything: the lines `yard machines check` prints, and its exit code. */
export function problemsOf(m: MachineRow): string[] {
	const out: string[] = [];
	if (m.status === "setup") out.push(`${m.name} has not connected yet. On it, run: yard machines add ${m.name} --code <a new code>`);
	else if (!m.online) out.push(`${m.name} is offline${m.lastSeenAt ? ` (last seen ${m.lastSeenAt})` : ""}`);
	if (m.status === "low_space") out.push(`${m.name} is low on space: ${diskLine(m)}. It keeps the newest files and lets older copies go.`);
	if (m.status === "stopped") out.push(`${m.name} is low on space and stopped taking copies: ${diskLine(m)}. Free some space, or choose projects to keep.`);
	return out;
}

export interface MachinesDeps {
	session: () => Promise<Session>;
	fetch: (url: string, init?: RequestInit) => Promise<Response>;
	/** Starts `yard runner up` with the setup token in its environment; returns its exit code. */
	runUp: (server: string, env: Record<string, string>) => Promise<number>;
	say: (line: string) => void;
}

const defaultDeps: MachinesDeps = {
	session,
	fetch: (url, init) => fetch(url, init),
	runUp: async (server, env) => {
		const child = Bun.spawn([...selfArgv(), "up", "--server", server, "--yes"], { env: { ...process.env, ...env }, stdio: ["inherit", "inherit", "inherit"] });
		return child.exited;
	},
	say,
};

/** Redeems a code: the machine made, with its setup token. Errors are the API's sentences. */
export async function redeemCode(deps: Pick<MachinesDeps, "fetch">, server: string, body: { code: string; name: string; host?: string; region?: string }): Promise<RedeemedMachine> {
	const res = await deps.fetch(`${server.replace(/\/$/, "")}/v1/machine-codes/redeem`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
	const json = (await res.json().catch(() => ({}))) as { message?: string; code?: string } & Partial<RedeemedMachine>;
	if (!res.ok) throw new Error(res.status === 429 ? "too many tries from this address. Wait ten minutes, then make a new code." : (json.message ?? `the server answered ${res.status}`));
	return json as RedeemedMachine;
}

async function listOf(deps: MachinesDeps): Promise<MachineList> {
	const s = await deps.session();
	const org = await orgOf(s);
	return unwrap(s.client.GET("/v1/orgs/{org}/machines", { params: { path: { org } } }));
}

export async function machinesCommand(deps: MachinesDeps = defaultDeps): Promise<number> {
	const [action, name] = positionals(1, VALUE_FLAGS);
	const json = has("json");
	try {
		if (!action || action === "help" || has("help")) {
			deps.say(USAGE);
			return action && action !== "help" ? 1 : 0;
		}
		if (action === "add") {
			const code = arg("code");
			if (!name || !code) throw new Error("usage: yard machines add <name> --code <code> (make a code in Settings → Machines → Add machine)");
			const server = arg("server") ?? apiUrl();
			const host = arg("host");
			const region = arg("region");
			const made = await redeemCode(deps, server, { code, name, ...(host ? { host } : {}), ...(region ? { region } : {}) });
			if (json) deps.say(JSON.stringify({ runnerId: made.runnerId, name: made.name, org: made.org, server: made.server }));
			else deps.say(`added ${made.name} to ${made.org}. Connecting it…`);
			if (has("no-start")) {
				if (!json) deps.say(`Not started. To connect it later: RUNNER_TOKEN=<the setup token> yard runner up --server ${made.server}. The setup token was not saved; make a new code if you need one.`);
				return 0;
			}
			return deps.runUp(made.server, { RUNNER_TOKEN: made.setupToken, YARD_SERVER: made.server });
		}
		if (action === "list" || action === "ls") {
			const list = await listOf(deps);
			if (json) deps.say(JSON.stringify(list.machines, null, 2));
			else if (!list.machines.length) deps.say("no machines yet. Add one in Settings → Machines, or: yard machines add <name> --code <code>");
			else for (const m of list.machines) deps.say(machineLine(m));
			return 0;
		}
		if (action === "check") {
			const list = await listOf(deps);
			const picked = name ? list.machines.filter((m) => m.id === name || m.name === name || m.name.toLowerCase() === name.toLowerCase()) : list.machines.filter((m) => m.kind !== "phone");
			if (name && !picked.length) throw new Error(`no machine ${name} here. Machines: ${list.machines.map((m) => m.name).join(", ") || "none"}`);
			const problems = picked.flatMap(problemsOf);
			if (json) deps.say(JSON.stringify({ ok: problems.length === 0, machines: picked.map((m) => ({ id: m.id, name: m.name, status: m.status, online: m.online, disk: m.disk, problems: problemsOf(m) })) }, null, 2));
			else if (!problems.length) deps.say(picked.length === 1 ? `${picked[0]!.name} is online with room (${diskLine(picked[0]!)})` : `all ${picked.length} machines are online with room`);
			else for (const p of problems) deps.say(p);
			return problems.length ? 1 : 0;
		}
		deps.say(USAGE);
		return 1;
	} catch (err) {
		fail(explain(err));
		return 1;
	}
}
