/**
 * Where a file came from and where it went (A9): the inspector's "Made by" (the run, automation or item that wrote it:
 * the file object's `madeByObjects`, `GET /v1/objects/{id}`) and "Attached to" (the items it hangs on: the links to it
 * with relation `attached`, `GET /v1/orgs/{org}/backlinks`). Read once per file object; nothing when a file has
 * no object yet.
 */
import { api, unwrap } from "#lib/api.ts";

/** One object in a provenance row: its id (for the chip) and what to call it while the chip resolves. */
export interface ProvenanceRef {
	id: string;
	kind: string;
	label: string;
}

export interface ProvenanceClient {
	madeBy(object: string): Promise<ProvenanceRef[]>;
	attachedTo(org: string, object: string): Promise<ProvenanceRef[]>;
}

const labelOf = (ref: { key?: string | null; title?: string | null; path?: string | null; kind: string }) => ref.key || ref.title || ref.path?.split("/").pop() || ref.kind;

const viaApi: ProvenanceClient = {
	madeBy: async (object) => {
		const detail = await unwrap(api.GET("/v1/objects/{id}", { params: { path: { id: object } } }));
		return detail.madeByObjects.filter((ref) => !ref.deleted).map((ref) => ({ id: ref.id, kind: ref.kind, label: labelOf(ref) }));
	},
	attachedTo: async (org, object) => {
		const { backlinks } = await unwrap(api.GET("/v1/orgs/{org}/backlinks", { params: { path: { org }, query: { object } } }));
		return attachedOf(backlinks);
	},
};

/** The items a file is attached to, from the links to it: once each. */
export function attachedOf(backlinks: readonly { relation: string; object: { id: string; kind: string; title?: string | null; key?: string | null } }[]): ProvenanceRef[] {
	const seen = new Set<string>();
	const out: ProvenanceRef[] = [];
	for (const link of backlinks) {
		if (link.relation !== "attached" || seen.has(link.object.id)) continue;
		seen.add(link.object.id);
		out.push({ id: link.object.id, kind: link.object.kind, label: labelOf(link.object) });
	}
	return out;
}

export class FileProvenance {
	madeBy = $state.raw<ProvenanceRef[]>([]);
	attachedTo = $state.raw<ProvenanceRef[]>([]);
	loaded = $state(false);

	readonly #client: ProvenanceClient;
	readonly #made: () => boolean;
	#seq = 0;

	constructor(
		private readonly org: () => string | null,
		private readonly object: () => string | null,
		deps: { client?: ProvenanceClient; /** Whether it is a bundle: only those say what made them, a plain file has no answer to ask for. */ made?: () => boolean } = {},
	) {
		this.#made = deps.made ?? (() => true);
		this.#client = deps.client ?? viaApi;
	}

	async load(): Promise<void> {
		const org = this.org();
		const object = this.object();
		const seq = ++this.#seq;
		this.loaded = false;
		if (!org || !object) {
			this.madeBy = [];
			this.attachedTo = [];
			return;
		}
		const [madeBy, attachedTo] = await Promise.all([this.#made() ? this.#client.madeBy(object).catch(() => []) : [], this.#client.attachedTo(org, object).catch(() => [])]);
		if (seq !== this.#seq) return;
		this.madeBy = madeBy;
		this.attachedTo = attachedTo;
		this.loaded = true;
	}
}
