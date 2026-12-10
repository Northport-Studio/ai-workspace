/**
 * An agent a mod adds (`agents` in its mod.json, provider `mod:<mod>.<name>`): it speaks the Agent Client Protocol
 * and runs through `yard-acp` like Grok does. Its files come with the turn (`modAgent.files`); they are written into
 * the box once per version of the mod, in a folder named by their hash, and the command's arguments that name one of
 * them point there. The folder links the box's `node_modules` (`<toolsDir>/node_modules`), so the mod's code finds the
 * ACP SDK the box has.
 */
import { createHash } from "node:crypto";
import { posix } from "node:path";
import { reservedEnv } from "@yard/shared/contract";
import type { AgentTurnParams } from "@yard/shared/protocol";
import type { AgentAdapter } from "./adapter.ts";
import { acpAdapter } from "./adapters/acp.ts";
import { runInBox, type BoxDriver, type BoxSpec } from "../box/driver.ts";

export type ModAgentParams = NonNullable<AgentTurnParams["modAgent"]>;

/** The variable a mod agent's key is in when its mod names none. */
export const MOD_AGENT_KEY = "MOD_AGENT_KEY";

/**
 * Reads `{ dir, files, modules }` on stdin. When `<tmp>/<dir>` is not there yet, writes the files to a fresh folder
 * beside it (never outside it), links `node_modules` and renames it into place, so two turns at once never see half of
 * it. Prints the folder.
 */
export const MOD_AGENT_BOOTSTRAP = `(async () => {
const fs = require("node:fs"), path = require("node:path"), os = require("node:os");
const req = JSON.parse(await Bun.stdin.text());
const root = path.join(os.tmpdir(), "yard-mod-agents");
const dir = path.join(root, req.dir);
if (!fs.existsSync(dir)) {
	fs.mkdirSync(root, { recursive: true });
	const tmp = fs.mkdtempSync(path.join(root, ".new-"));
	for (const [p, text] of Object.entries(req.files)) {
		const file = path.resolve(tmp, p);
		if (!file.startsWith(tmp + path.sep)) continue;
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, text);
	}
	if (req.modules && fs.existsSync(req.modules) && !req.files["node_modules"]) fs.symlinkSync(req.modules, path.join(tmp, "node_modules"));
	try { fs.renameSync(tmp, dir); } catch { fs.rmSync(tmp, { recursive: true, force: true }); }
}
process.stdout.write(dir);
})().catch((err) => { console.error(String(err && err.message || err)); process.exit(70); });`;

/** The folder a version of a mod's files goes to: the mod's id and a hash of its files. */
export function modAgentDir(agent: ModAgentParams): string {
	const hash = createHash("sha256");
	for (const path of Object.keys(agent.files).sort()) hash.update(path).update("\0").update(agent.files[path]!).update("\0");
	return `${agent.mod}-${hash.digest("hex").slice(0, 16)}`;
}

/** Writes the mod's files into the box (once per version) and answers where they are, as the box sees it. */
export async function writeModAgent(driver: BoxDriver, spec: BoxSpec, agent: ModAgentParams): Promise<string> {
	const req = { dir: modAgentDir(agent), files: agent.files, modules: posix.join(driver.toolsDir, "node_modules") };
	const res = await runInBox(driver, spec, ["bun", "-e", MOD_AGENT_BOOTSTRAP], { stdin: JSON.stringify(req), timeoutMs: 30_000, maxBytes: 64 * 1024 });
	const dir = res.stdout.trim();
	if (res.code !== 0 || !dir) throw new Error(`Could not put ${agent.mod}'s agent on the workspace's computer: ${res.stderr.trim().slice(0, 300) || `exit ${res.code}`}`);
	return dir;
}

/** The command with every argument that names one of the mod's files made a path in `dir`. */
export function modAgentCommand(agent: ModAgentParams, dir: string): string[] {
	return agent.command.map((arg) => (Object.hasOwn(agent.files, arg) ? posix.join(dir, arg) : arg));
}

/** The adapter for a mod's agent: `yard-acp` around its command, which `request.modDir` says where to find. */
export function modAgentAdapter(provider: AgentTurnParams["provider"], agent: ModAgentParams): AgentAdapter {
	const envKey = agent.keyEnv ?? MOD_AGENT_KEY;
	const base = acpAdapter({ provider, command: agent.command, envKey });
	// The setup answers, never over the key or what the box needs (the API's contract refuses those names too).
	const extra = Object.fromEntries(Object.entries(agent.env ?? {}).filter(([name]) => name !== envKey && !reservedEnv(name)));
	return {
		...base,
		env: (request) => ({ ...extra, ...base.env(request) }),
		argv: (request) => {
			const argv = base.argv(request);
			if (!request.modDir) return argv;
			const at = argv.indexOf("--");
			return [...argv.slice(0, at + 1), ...modAgentCommand(agent, request.modDir)];
		},
	};
}
