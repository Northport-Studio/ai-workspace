/**
 * Agents from mods (`agents` in `mod.json`): a mod's agent runs a turn like Claude Code does, in the project's box,
 * through `yard-acp`, with the provider id `mod:<mod>.<name>`. What it needs is here: whether a workspace has it (its
 * mod on, and `agent: <name>` granted), and the turn's params for it (the mod's files, its command, its key).
 */
import { RequestError } from "@yard/shared";
import { modProviderParts } from "@yard/shared/contract";
import type { AgentTurnParams } from "@yard/shared/protocol";

import type { AppDeps } from "../../deps.ts";
import { activeMods, getKv, type ModEntry, modAgents, type ModPlace } from "./catalog.ts";
import { gatherSecrets } from "./outside.ts";

/** The files of a mod that go into the box for its agent: code and data, never its views or pages. */
const AGENT_FILE = /\.(m?[jt]sx?|cjs|json|txt|ya?ml|md)$/;
/** At most this much of a mod's files goes into a turn's params. */
const MAX_FILES_BYTES = 2_000_000;

export interface ModAgentFound {
	entry: ModEntry;
	name: string;
	def: ReturnType<typeof modAgents>[number]["def"];
}

/** The mod's agent `provider` names, when its mod is on in the workspace and may add it; null otherwise. */
export async function findModAgent(deps: Pick<AppDeps, "db">, place: ModPlace, provider: string): Promise<ModAgentFound | null> {
	const parts = modProviderParts(provider);
	if (!parts) return null;
	const entry = (await activeMods(deps.db, place)).find((e) => e.id === parts.mod);
	const found = entry ? modAgents(entry).find((a) => a.name === parts.name) : undefined;
	return entry && found ? { entry, name: found.name, def: found.def } : null;
}

/** Every mod agent a workspace has: what pickers, rules and the crew offer beside Yard's own. */
export async function workspaceModAgents(deps: Pick<AppDeps, "db">, place: ModPlace): Promise<{ provider: `mod:${string}.${string}`; mod: string; name: string; label: string; models: string | null }[]> {
	return (await activeMods(deps.db, place)).flatMap((entry) => modAgents(entry).map((a) => ({ provider: a.provider, mod: entry.id, name: a.name, label: a.def.label, models: a.def.models ?? null })));
}

/** The agent's `env`: each variable the org's answer to that setup field's box; one not answered yet is left out. */
async function setupEnv(deps: Pick<AppDeps, "db">, place: ModPlace, entry: ModEntry, refs: Record<string, string>): Promise<Record<string, string>> {
	const env: Record<string, string> = {};
	for (const [name, ref] of Object.entries(refs)) {
		const [key, input] = ref.split(".") as [string, string];
		const kept = await getKv(deps.db, { orgId: place.orgId, modId: entry.id, scope: "org", userId: place.userId }, key);
		const value = kept && typeof kept.value === "object" && kept.value ? (kept.value as Record<string, unknown>)[input] : undefined;
		if (typeof value === "string" && value.trim()) env[name] = value.trim().slice(0, 2000);
	}
	return env;
}

/**
 * A mod agent's part of a turn's params: its files and command, and its key (the secret
 * `keyEnv` names, sealed for the runner when the org has a vault). A key that is not set is left out: a model served
 * on the person's own computer needs none, and one that does says so in the turn.
 */
export async function modAgentTurnParams(deps: Pick<AppDeps, "db" | "links" | "sealed" | "secrets" | "vaults" | "env">, place: ModPlace, provider: string, runnerId: string): Promise<Pick<AgentTurnParams, "modAgent" | "apiKey" | "sealedApiKey">> {
	const found = await findModAgent(deps, place, provider);
	if (!found) throw new RequestError(412, "agent_not_connected", `${provider} is not on in this workspace: turn its mod on (and allow its agent) on the mod's page.`);
	const { entry, def } = found;
	let size = 0;
	const files: Record<string, string> = {};
	for (const [path, text] of Object.entries(entry.files)) {
		if (!AGENT_FILE.test(path) || path.startsWith("views/") || /\.test\.[cm]?[jt]sx?$/.test(path)) continue;
		size += text.length;
		if (size > MAX_FILES_BYTES) throw new RequestError(413, "mod_too_large", `${entry.id}'s files are over 2 MB: its agent cannot be sent to the box`);
		files[path] = text;
	}
	const env = await setupEnv(deps, place, entry, def.env ?? {});
	const modAgent: NonNullable<AgentTurnParams["modAgent"]> = { mod: entry.id, command: def.command, files, ...(def.keyEnv ? { keyEnv: def.keyEnv } : {}), ...(Object.keys(env).length ? { env } : {}) };
	if (!def.keyEnv) return { modAgent };
	const key = def.keyEnv;
	const secrets = await gatherSecrets(deps, place, place.userId, entry, [key], (_name, why) => new RequestError(412, "secret_missing", why), { runnerId, allowPrivate: true }).catch((err: unknown) => {
		if (err instanceof RequestError && err.code === "secret_missing") return null;
		throw err;
	});
	if (secrets?.sealedSecrets[key]) return { modAgent, sealedApiKey: secrets.sealedSecrets[key] };
	if (secrets?.plainSecrets[key]) return { modAgent, apiKey: secrets.plainSecrets[key] };
	return { modAgent };
}
