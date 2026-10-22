/** The workspace's databases (insight sources): read, renamed, read again and removed. */
import type { InsightSource } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";

/** The databases connected to the workspace. */
export async function listSources(ws: string): Promise<InsightSource[]> {
	return (await unwrap(api.GET("/v1/workspaces/{ws}/insights/sources", { params: { path: { ws } } }))).sources as InsightSource[];
}

export const renameSource = (id: string, name: string) => unwrap(api.PATCH("/v1/insights/sources/{id}", { params: { path: { id } }, body: { name } }));

/** Reads the database's tables again. */
export const readSourceTables = (id: string) => unwrap(api.POST("/v1/insights/sources/{id}/introspect", { params: { path: { id } } }));

export const removeSource = (id: string) => unwrap(api.DELETE("/v1/insights/sources/{id}", { params: { path: { id } } }));
