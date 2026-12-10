/**
 * The side panel of a mod block selected in a doc (prototype doc-blocks, R6→R13): which mod it comes from, what it
 * reads, Refresh, whose key its runs use, and what a reader without access to the mod sees instead of its data.
 * `blockFacts` is pure; `modKeys` loads a mod's key statuses once per workspace and mod (never their values).
 */
import type { ModSecretStatus } from "@yard/shared/contract";
import type { ViewDataSource } from "@yard/shared/view";
import { api, unwrap } from "#lib/api.ts";

export interface BlockFacts {
	/** The mod's id, from `<mod>/<view>`. */
	mod: string;
	/** The view's title, or the block's label. */
	title: string;
	/** "Live · reads entities and the mod's actions": where its values come from, in words. */
	reads: string;
	/** The data names it fills (`payments`, `prices`): what goes as context when it is dragged into a chat. */
	sends: string[];
	/** It calls one of its mod's actions to read: those runs use the mod's key. */
	runsActions: boolean;
}

const SOURCE_WORDS: Record<string, string> = { query: "workspace entities", entity: "one entity", kv: "the mod's saved values", action: "the mod's actions", value: "fixed values" };

const kindOf = (source: ViewDataSource): string => Object.keys(source).find((key) => key in SOURCE_WORDS) ?? "value";

/** What the panel says about a block of the `<mod>/<view>` view, given the view's title and data when it is installed. */
export function blockFacts(viewRef: string, label: string, view: { title: string; data: Record<string, ViewDataSource> } | null): BlockFacts {
	const mod = viewRef.includes("/") ? viewRef.slice(0, viewRef.indexOf("/")) : viewRef;
	const sources = Object.entries(view?.data ?? {});
	const kinds = [...new Set(sources.map(([, source]) => kindOf(source)))];
	const reads = kinds.length ? `Live · reads ${kinds.map((kind) => SOURCE_WORDS[kind]).join(", ")}` : "Drawn from the view alone";
	return { mod, title: view?.title || label || viewRef, reads, sends: sources.map(([name]) => name), runsActions: kinds.includes("action") };
}

/** Whose key a mod's runs use, in a word: the org's, or each person's own. */
export function keyOwner(secret: Pick<ModSecretStatus, "scope">): string {
	if (secret.scope === "org") return "Org";
	if (secret.scope === "person") return "Each reader's own";
	return "Yours, else the org's";
}

/** What a reader who cannot use the mod (it is off for them, or not installed here) sees in place of the block. */
export function fallbackText(facts: Pick<BlockFacts, "mod" | "title">): string {
	return `${facts.title} comes from the ${facts.mod} mod, which you cannot use here. Its data is not shown; ask whoever added it for access.`;
}

type KeysState = { loading: true } | { loading: false; secrets: ModSecretStatus[] | null };

/** A mod's key statuses, by workspace and mod: loaded once each, for every block of that mod on the page. */
export class ModKeys {
	#byMod = $state<Record<string, KeysState>>({});

	of(workspaceId: string, mod: string): KeysState | undefined {
		return this.#byMod[`${workspaceId}:${mod}`];
	}

	async load(workspaceId: string, mod: string): Promise<void> {
		const key = `${workspaceId}:${mod}`;
		if (this.#byMod[key]) return;
		this.#byMod[key] = { loading: true };
		try {
			const setup = await unwrap(api.GET("/v1/workspaces/{ws}/mods/{mod}/setup", { params: { path: { ws: workspaceId, mod }, query: {} } }));
			this.#byMod[key] = { loading: false, secrets: setup.secrets };
		} catch {
			this.#byMod[key] = { loading: false, secrets: null };
		}
	}
}

export const modKeys = new ModKeys();
