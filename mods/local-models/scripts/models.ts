/**
 * The Local models mod's model list (`actions/models.yaml`): `GET <url>/v1/models`, then whether each model takes
 * tool calls, asked the way the server kind answers it. Reads `{ url, kind }` as JSON on stdin and prints
 * `[{ id, label, tools }]`, `tools` being true, false, or null when the server does not say.
 *
 * - ollama:   `POST /api/show { model }` per model; its `capabilities` list `tools`.
 * - lmstudio: `GET /api/v0/models`; a model's `capabilities` list `tool_use`.
 * - others:   null; the agent finds out on its first turn (a 400 that names tools turns it to a chat).
 */

export interface ModelsInput {
	url: string;
	kind?: string | null;
}
export interface Model {
	id: string;
	label: string;
	tools: boolean | null;
}

const TIMEOUT_MS = 15_000;
/** Ollama is asked about at most this many models; the rest say null. */
const MAX_SHOW = 40;

export const serverBase = (url: string) => {
	const trimmed = url.trim().replace(/\/+$/, "").replace(/\/v1$/, "");
	return trimmed.includes("://") ? trimmed : `http://${trimmed}`;
};
const kindOf = (kind: string | null | undefined) => (kind ?? "").toLowerCase().replace(/[^a-z]/g, "");

async function get(url: string, init?: RequestInit): Promise<Response> {
	try {
		return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
	} catch (err) {
		throw new Error(`Could not reach ${url}: ${err instanceof Error ? err.message : String(err)}`);
	}
}

async function ollamaTools(base: string, id: string): Promise<boolean | null> {
	const res = await get(`${base}/api/show`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: id }) }).catch(() => null);
	if (!res?.ok) return null;
	const body = (await res.json().catch(() => null)) as { capabilities?: string[] } | null;
	return Array.isArray(body?.capabilities) ? body.capabilities.includes("tools") : null;
}

async function lmstudioTools(base: string): Promise<Map<string, boolean>> {
	const res = await get(`${base}/api/v0/models`).catch(() => null);
	const found = new Map<string, boolean>();
	if (!res?.ok) return found;
	const body = (await res.json().catch(() => null)) as { data?: { id: string; capabilities?: string[] }[] } | null;
	for (const m of body?.data ?? []) if (Array.isArray(m.capabilities)) found.set(m.id, m.capabilities.includes("tool_use"));
	return found;
}

export async function models(input: ModelsInput): Promise<Model[]> {
	if (!input.url) throw new Error("No server address: set it on the setup page.");
	const base = serverBase(input.url);
	const res = await get(`${base}/v1/models`);
	if (res.status === 401 || res.status === 403) throw new Error(`${base} asks for a key to list its models (${res.status}); the agent sends OPENAI_COMPAT_KEY on its turns`);
	if (!res.ok) throw new Error(`${base}/v1/models answered ${res.status}`);
	const body = (await res.json()) as { data?: { id: string }[] };
	const ids = (body.data ?? []).map((m) => m.id).filter((id): id is string => typeof id === "string");
	const kind = kindOf(input.kind);
	let tools: (id: string, i: number) => Promise<boolean | null> = async () => null;
	if (kind === "ollama") tools = (id, i) => (i < MAX_SHOW ? ollamaTools(base, id) : Promise.resolve(null));
	else if (kind === "lmstudio") {
		const known = await lmstudioTools(base);
		tools = async (id) => known.get(id) ?? null;
	}
	return Promise.all(ids.map(async (id, i) => ({ id, label: id, tools: await tools(id, i) })));
}

if (import.meta.main) {
	try {
		const input = (await Bun.stdin.json()) as ModelsInput;
		console.log(JSON.stringify(await models(input)));
	} catch (err) {
		console.error(err instanceof Error ? err.message : String(err));
		process.exit(1);
	}
}
