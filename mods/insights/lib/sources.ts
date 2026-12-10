/** The workspace's databases (insight sources): read, renamed, read again and removed. */
import { api, unwrap } from "@yard/web/lib/api.ts";

export const renameSource = (id: string, name: string) => unwrap(api.PATCH("/v1/insights/sources/{id}", { params: { path: { id } }, body: { name } }));

/** Reads the database's tables again. */
export const readSourceTables = (id: string) => unwrap(api.POST("/v1/insights/sources/{id}/introspect", { params: { path: { id } } }));

export const removeSource = (id: string) => unwrap(api.DELETE("/v1/insights/sources/{id}", { params: { path: { id } } }));
