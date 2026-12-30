/** The API of a project's History page (`ProjectHistory`): its commits, one commit's diff, and the revert route. */
import { api, unwrap } from "#lib/api.ts";
import type { HistoryApi } from "./history.svelte.ts";

export function httpHistory(toast?: HistoryApi["toast"]): HistoryApi {
	return {
		toast,
		commits: async (project) => (await unwrap(api.GET("/v1/projects/{project}/history", { params: { path: { project }, query: { limit: 200 } } }))).commits,
		diff: (project, commit, path) => unwrap(api.GET("/v1/projects/{project}/history/{commit}/diff", { params: { path: { project, commit }, query: path ? { path } : {} } })),
		revert: async (project, commit, { mode, path, hunk }) => {
			const res = await unwrap(api.POST("/v1/projects/{project}/history/{commit}/revert", { params: { path: { project, commit } }, body: { mode, path, hunk } }));
			return { sha: res.sha, skipped: res.skipped };
		},
	};
}
