/** `RawEditState` on A's object files: `GET /v1/objects/{id}/tree`, `GET`/`PUT /v1/objects/{id}/file`. */
import { api, unwrap } from "#lib/api.ts";
import type { RawEditIO } from "./raw.svelte.ts";

export const httpRawIO: RawEditIO = {
	tree: (id) => unwrap(api.GET("/v1/objects/{id}/tree", { params: { path: { id } } })),
	file: (id, path) => unwrap(api.GET("/v1/objects/{id}/file", { params: { path: { id }, query: { path } } })),
	save: (id, path, body) => unwrap(api.PUT("/v1/objects/{id}/file", { params: { path: { id }, query: { path } }, body })),
};
