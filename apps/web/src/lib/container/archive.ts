/** A closed project's archive: its spec, report and files as they were when it closed. */
import { api, unwrap } from "#lib/api.ts";

/** Read from the runner; fails with `runner_offline` or `archive_not_found` when it cannot be. */
export const readArchive = (id: string) => unwrap(api.GET("/v1/containers/{id}/archive", { params: { path: { id } } }));
