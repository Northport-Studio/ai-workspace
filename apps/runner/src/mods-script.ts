/**
 * A mod's `script` step (plan 16), run on this computer in a fresh job of the workspace's box (`ExecOptions.sandbox`):
 * none of the workspace's files, its own `/tmp`, no network unless the mod lists hosts. A small bootstrap writes the
 * mod's files to a folder in that `/tmp`, runs `bun <run>` with the step's input on stdin and passes its output on.
 * Secrets in the input (`⟦yard-secret:NAME⟧`) are opened here, filled just before it starts and masked in the answer.
 */
import { fillSecrets, maskSecrets } from "@yard/shared/mod";
import type { MethodResult, runnerMethods } from "@yard/shared/protocol";
import type { z } from "zod";
import type { BoxDriver, BoxSpec, RunResult } from "./box/driver.ts";
import { runInBox } from "./box/driver.ts";
import { RpcError } from "./rpc.ts";

type Methods = typeof runnerMethods;
type Params = z.output<Methods["mods.script"]["params"]>;

/**
 * Reads `{ files, run, input }` on stdin, writes the files under a fresh folder (never outside it), and runs the
 * script there with `input` on its stdin. Its exit code is the job's.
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
const proc = Bun.spawn([process.execPath, path.resolve(dir, req.run)], { cwd: dir, stdin: new Blob([req.input]), stdout: "inherit", stderr: "inherit", env: { HOME: os.tmpdir(), PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin", NO_COLOR: "1" } });
const code = await proc.exited;
fs.rmSync(dir, { recursive: true, force: true });
process.exit(code);
})().catch((err) => { console.error(String(err && err.message || err)); process.exit(70); });`;

export interface ModsScriptDeps {
	open: (sealed: string, aad: string) => Promise<string>;
	driver: BoxDriver;
	/** The workspace's box, started if it was not. */
	box: () => Promise<BoxSpec>;
	/** For tests: what runs the job. */
	run?: (spec: BoxSpec, argv: string[], options: { stdin: string; timeoutMs: number; maxBytes: number; network: boolean }) => Promise<RunResult>;
}

export async function modsScript(deps: ModsScriptDeps, p: Params): Promise<MethodResult<Methods, "mods.script">> {
	if (p.files[p.run] === undefined) throw new RpcError("invalid_params", `${p.run} is not in the mod`);
	const values: Record<string, string> = { ...p.plainSecrets };
	for (const [name, sealed] of Object.entries(p.sealedSecrets)) values[name] = await deps.open(sealed.sealed, sealed.aad);
	const stdin = JSON.stringify({ files: p.files, run: p.run, input: fillSecrets(p.input, values) });
	const spec = await deps.box();
	const started = performance.now();
	const argv = ["bun", "-e", SCRIPT_BOOTSTRAP];
	const res = deps.run
		? await deps.run(spec, argv, { stdin, timeoutMs: p.timeoutMs, maxBytes: p.maxBytes, network: p.network })
		: await runInBox(deps.driver, spec, argv, { stdin, timeoutMs: p.timeoutMs, maxBytes: p.maxBytes, sandbox: { network: p.network } });
	return {
		code: res.code,
		stdout: maskSecrets(res.stdout, values),
		stderr: maskSecrets(res.stderr, values).slice(-4000),
		truncated: res.truncated,
		timedOut: res.timedOut ?? false,
		ms: Math.round(performance.now() - started),
	};
}
