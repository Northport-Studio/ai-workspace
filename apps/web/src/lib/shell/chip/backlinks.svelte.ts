/**
 * What links to an object (F48, `object_link` in): `GET /v1/orgs/{org}/backlinks`. The linking objects go into the
 * chip cache, so their chips draw without another lookup.
 */
import type { ObjectBacklinks } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import type { ObjectCache } from "./resolve.svelte.ts";

export type BacklinksLoader = (org: string, object: string) => Promise<ObjectBacklinks>;

const viaApi: BacklinksLoader = (org, object) => unwrap(api.GET("/v1/orgs/{org}/backlinks", { params: { path: { org }, query: { object } } }));

export class BacklinkList {
	/** The last answer, or null while loading or after a failure. */
	result = $state.raw<ObjectBacklinks | null>(null);
	failed = $state(false);
	readonly cache: ObjectCache;
	readonly #load: BacklinksLoader;

	constructor(opts: { cache: ObjectCache; load?: BacklinksLoader }) {
		this.cache = opts.cache;
		this.#load = opts.load ?? viaApi;
	}

	/** Loads the links to `object`. Returns a cleanup that drops an answer that comes too late. */
	show(org: string, object: string): () => void {
		let live = true;
		this.result = null;
		this.failed = false;
		this.#load(org, object).then(
			(r) => {
				if (!live) return;
				this.cache.prime(org, r.backlinks.map((b) => b.object));
				this.result = r;
			},
			() => {
				if (live) this.failed = true;
			},
		);
		return () => {
			live = false;
		};
	}
}
