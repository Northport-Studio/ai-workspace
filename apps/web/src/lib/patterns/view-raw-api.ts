/** `ViewRawState` on A's object file read. */
import { api, unwrap } from "#lib/api.ts";
import type { RawReader } from "./view-raw.svelte.ts";

export const httpRawReader: RawReader = {
	tree: (id) => unwrap(api.GET("/v1/objects/{id}/tree", { params: { path: { id } } })),
	file: (id, path) => unwrap(api.GET("/v1/objects/{id}/file", { params: { path: { id }, query: { path } } })),
};
