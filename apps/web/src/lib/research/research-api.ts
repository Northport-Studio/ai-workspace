/** The research routes (`.yard/sources/research/design.md` API), through the generated client. */
import type { ResearchListQuery, ResearchPatch, ResearchRefresh, ResearchRequest, ResearchShareBody } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";

type ListQuery = { [K in keyof ResearchListQuery]?: K extends "stale" ? boolean : ResearchListQuery[K] };

/** `stale` goes as `1`/`0`; empty values stay out of the address. */
function query(q: ListQuery) {
	return {
		...(q.scope ? { scope: q.scope } : {}),
		...(q.layer ? { layer: q.layer } : {}),
		...(q.category ? { category: q.category } : {}),
		...(q.tag ? { tag: q.tag } : {}),
		...(q.q ? { q: q.q } : {}),
		...(q.stale !== undefined ? { stale: q.stale ? ("1" as const) : ("0" as const) } : {}),
		...(q.limit ? { limit: q.limit } : {}),
	};
}

const FILE_URL = /^\/v1\/research\/examples\/([^/?]+)\/file\?path=([^&]*)$/;

/**
 * One file of an example, by the address the example route gives it (`/v1/research/examples/{id}/file?path=…`): the
 * API answers with its content as UTF-8 or base64, read here into bytes.
 */
export async function exampleFileBytes(url: string): Promise<Uint8Array> {
	const m = FILE_URL.exec(url);
	if (!m) throw new Error(`${url} is not an example file`);
	const file = await unwrap(api.GET("/v1/research/examples/{id}/file", { params: { path: { id: decodeURIComponent(m[1]!) }, query: { path: decodeURIComponent(m[2]!) } } }));
	if (file.truncated) throw new Error(`${file.path} is too large to open here`);
	if (file.encoding === "utf8") return new TextEncoder().encode(file.content);
	return Uint8Array.from(atob(file.content), (c) => c.charCodeAt(0));
}

export const researchApi = {
	list: (projectId: string, q: ListQuery = {}) => unwrap(api.GET("/v1/projects/{project}/research", { params: { path: { project: projectId }, query: query(q) } })),
	org: (orgId: string) => unwrap(api.GET("/v1/orgs/{org}/research", { params: { path: { org: orgId } } })),
	get: (id: string) => unwrap(api.GET("/v1/research/{id}", { params: { path: { id } } })),
	patch: (id: string, body: ResearchPatch) => unwrap(api.PATCH("/v1/research/{id}", { params: { path: { id } }, body })),
	share: (id: string, body: ResearchShareBody) => unwrap(api.PUT("/v1/research/{id}/share", { params: { path: { id } }, body: { ...body, projects: (body.projects ?? []).map((p) => ({ versionMode: "latest" as const, canEdit: false, ...p })) } })),
	moveToOrg: (id: string) => unwrap(api.POST("/v1/research/{id}/move-to-org", { params: { path: { id } } })),
	refresh: (id: string, body: ResearchRefresh = {}) => unwrap(api.POST("/v1/research/{id}/refresh", { params: { path: { id } }, body: { start: true, ...body } })),
	example: (id: string) => unwrap(api.GET("/v1/research/examples/{id}", { params: { path: { id } } })),
	request: (projectId: string, body: ResearchRequest) =>
		unwrap(
			api.POST("/v1/projects/{project}/research/requests", {
				params: { path: { project: projectId } },
				body: { depth: "details", scope: "project", sources: [], examples: false, start: true, ...body },
			}),
		),
};
