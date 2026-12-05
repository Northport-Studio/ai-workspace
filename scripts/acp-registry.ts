/**
 * What the public ACP registry says, beside what Yard ships: for maintainers deciding what to bump or add. It only
 * reports and writes nothing; no build, test or part of the product reads the registry (docs/agents.md).
 *
 *   bun run acp:registry
 *
 * ACP_REGISTRY_URL points it elsewhere. Exits non-zero when the registry cannot be read.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AGENT_CATALOG } from "../packages/shared/src/contract/agent.ts";

const URL = process.env.ACP_REGISTRY_URL ?? "https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json";

/** The catalog's ACP agents: their id in the registry, and the Dockerfile `ARG` that pins them. */
const ACP_AGENTS: Record<string, { registryId: string; versionArg: string }> = {
	grok: { registryId: "grok-build", versionArg: "GROK_VERSION" },
	gemini: { registryId: "gemini", versionArg: "GEMINI_VERSION" },
};

interface RegistryAgent {
	id: string;
	name: string;
	version: string;
}

async function readRegistry(): Promise<RegistryAgent[]> {
	const res = await fetch(URL, { signal: AbortSignal.timeout(20_000) });
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	const body = (await res.json()) as { agents?: RegistryAgent[] };
	if (!Array.isArray(body.agents)) throw new Error("it has no list of agents");
	return body.agents;
}

let agents: RegistryAgent[];
try {
	agents = await readRegistry();
} catch (err) {
	console.error(`Could not read the ACP registry at ${URL}: ${err instanceof Error ? err.message : String(err)}`);
	process.exit(1);
}

const dockerfile = readFileSync(join(import.meta.dir, "..", "docker", "box", "Dockerfile"), "utf8");
const pinned = (arg: string) => dockerfile.match(new RegExp(`^ARG ${arg}=(.+)$`, "m"))?.[1] ?? "unknown";

console.log("Offered by Yard:");
for (const [provider, { registryId, versionArg }] of Object.entries(ACP_AGENTS)) {
	const name = AGENT_CATALOG.find((a) => a.provider === provider)?.name ?? provider;
	const listed = agents.find((a) => a.id === registryId);
	console.log(`  ${name.padEnd(14)} pinned ${pinned(versionArg).padEnd(10)} registry ${listed?.version ?? "not listed"}`);
}
const offered = new Set(Object.values(ACP_AGENTS).map((a) => a.registryId));
const others = agents.filter((a) => !offered.has(a.id));
console.log(`\nNot offered (${others.length}):`);
for (const agent of others) console.log(`  ${agent.id.padEnd(22)} ${agent.name.padEnd(22)} ${agent.version}`);
