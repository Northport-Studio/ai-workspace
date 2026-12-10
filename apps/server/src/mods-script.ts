/**
 * A mod's `script` step (plan 16), run on this computer in a fresh job of the workspace's box (`ExecOptions.sandbox`):
 * none of the workspace's files, its own `/tmp`, no network unless the mod lists hosts. A small bootstrap writes the
 * mod's files to a folder in that `/tmp`, runs `bun <run>` with the step's input on stdin and passes its output on.
 * Secrets in the input (`⟦yard-secret:NAME⟧`) are opened here, filled just before it starts and masked in the answer.
 *
 * A job that may use the network gets an egress proxy of its own for the run (egress-proxy.ts: only the hosts the mod
 * lists), named in HTTP_PROXY / HTTPS_PROXY / ALL_PROXY. On Docker it runs on the workspace's egress network, which has
 * no way out but that proxy, so a tool that ignores the variables reaches nothing. The process driver has no network of
 * its own for a job: there the variables are all there is, and a script can go around them.
 *
 * The script's PATH holds only the command-line tools the mod lists (`cli: stripe`, `clis`): a folder of links to
 * where the box has them. A listed tool the box does not have stops the job before the script starts (exit 127, a
 * line saying which); an unlisted one is simply not found.
 */
import { fillSecrets, maskSecrets } from "@yard/shared/mod";
import type { MethodResult, runnerMethods } from "@yard/shared/protocol";
import type { z } from "zod";
import type { BoxDriver, BoxSpec, RunResult } from "./box/driver.ts";
import { runInBox } from "./box/driver.ts";
import { startEgressProxy, type EgressProxy, type EgressResolve } from "./egress-proxy.ts";
import { RpcError } from "./rpc.ts";

type Methods = typeof runnerMethods;
type Params = z.output<Methods["mods.script"]["params"]>;

/** The variables that name the egress proxy: upper case for Bun and most tools, lower case for curl and wget. */
export const PROXY_VARS = ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"];

/** The job's environment for an egress proxy at `url`. */
export const proxyEnv = (url: string): Record<string, string> => Object.fromEntries(PROXY_VARS.map((k) => [k, url]));

/**
 * Reads `{ files, run, input, clis }` on stdin, writes the files under a fresh folder (never outside it), links each
 * listed tool into a folder of its own that is the script's whole PATH, and runs the script there with `input` on its
 * stdin, passing on only the proxy variables of its own environment. Its exit code is the job's.
 */
export const SCRIPT_BOOTSTRAP = `(async () => {
const fs = require("node:fs"), path = require("node:path"), os = require("node:os");
const req = JSON.parse(await Bun.stdin.text());
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mod-"));
for (const [p, text] of Object.entries(req.files)) {
	const file = path.resolve(dir, p);
	if (!file.startsWith(dir + path.sep)) continue;
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, text);
}
const bin = fs.mkdtempSync(path.join(os.tmpdir(), "mod-bin-"));
const boxPath = process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin";
for (const name of req.clis ?? []) {
	if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(name) || /^\\.+$/.test(name)) continue;
	const found = Bun.which(name, { PATH: boxPath });
	if (!found) {
		console.error("The mod needs the " + name + " CLI (cli: " + name + "), which is not installed on the workspace's computer");
		fs.rmSync(dir, { recursive: true, force: true });
		fs.rmSync(bin, { recursive: true, force: true });
		process.exit(127);
	}
	fs.symlinkSync(found, path.join(bin, name));
}
const proxy = Object.fromEntries(${JSON.stringify(PROXY_VARS)}.filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
const proc = Bun.spawn([process.execPath, path.resolve(dir, req.run)], { cwd: dir, stdin: new Blob([req.input]), stdout: "inherit", stderr: "inherit", env: { HOME: os.tmpdir(), PATH: bin, NO_COLOR: "1", ...proxy } });
const code = await proc.exited;
fs.rmSync(dir, { recursive: true, force: true });
fs.rmSync(bin, { recursive: true, force: true });
process.exit(code);
})().catch((err) => { console.error(String(err && err.message || err)); process.exit(70); });`;

export interface ModsScriptDeps {
	open: (sealed: string, aad: string) => Promise<string>;
	driver: BoxDriver;
	/** The workspace's box, started if it was not. */
	box: () => Promise<BoxSpec>;
	/** For tests: what runs the job. */
	run?: (spec: BoxSpec, argv: string[], options: { stdin: string; timeoutMs: number; maxBytes: number; network: boolean; env?: Record<string, string>; egressNetwork?: string }) => Promise<RunResult>;
	/** For tests: what the egress proxy resolves names with. */
	resolve?: EgressResolve;
}

export async function modsScript(deps: ModsScriptDeps, p: Params): Promise<MethodResult<Methods, "mods.script">> {
	if (p.files[p.run] === undefined) throw new RpcError("invalid_params", `${p.run} is not in the mod`);
	const values: Record<string, string> = { ...p.plainSecrets };
	for (const [name, sealed] of Object.entries(p.sealedSecrets)) values[name] = await deps.open(sealed.sealed, sealed.aad);
	const stdin = JSON.stringify({ files: p.files, run: p.run, input: fillSecrets(p.input, values), clis: p.clis ?? [] });
	const spec = await deps.box();
	const started = performance.now();
	const argv = ["bun", "-e", SCRIPT_BOOTSTRAP];
	let proxy: EgressProxy | null = null;
	let res: RunResult;
	try {
		let egressNetwork: string | undefined;
		if (p.network) {
			// Without a way to keep it to the listed hosts, the job does not run: never with the box's whole network.
			try {
				const net = deps.driver.egressNetwork ? await deps.driver.egressNetwork(spec) : null;
				egressNetwork = net?.network;
				proxy = await startEgressProxy({ policy: { allow: p.allow ?? [], allowPrivate: p.allowPrivate ?? false }, hostname: net?.gateway ?? "127.0.0.1", resolve: deps.resolve, context: { workspaceId: p.workspaceId, modId: p.modId } });
			} catch (err) {
				throw new RpcError("egress_unavailable", `The script's network could not be kept to the mod's hosts: ${err instanceof Error ? err.message : String(err)}`);
			}
		}
		const env = proxy ? proxyEnv(proxy.url) : undefined;
		res = deps.run
			? await deps.run(spec, argv, { stdin, timeoutMs: p.timeoutMs, maxBytes: p.maxBytes, network: p.network, env, egressNetwork })
			: await runInBox(deps.driver, spec, argv, { stdin, timeoutMs: p.timeoutMs, maxBytes: p.maxBytes, env, sandbox: { network: p.network, egressNetwork } });
	} finally {
		await proxy?.stop();
	}
	return {
		code: res.code,
		stdout: maskSecrets(res.stdout, values),
		stderr: maskSecrets(res.stderr, values).slice(-4000),
		truncated: res.truncated,
		timedOut: res.timedOut ?? false,
		ms: Math.round(performance.now() - started),
	};
}
