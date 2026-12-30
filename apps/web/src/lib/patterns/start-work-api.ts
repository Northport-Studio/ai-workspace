/** `StartWorkState` on the API: the agent accounts, and W's start route. */
import type { AgentAccount } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import type { StartWorkDeps } from "./start-work.svelte.ts";

export const httpStartWork: StartWorkDeps = {
	async accounts() {
		// The API types `provider` as a plain string here; the values are the accounts' enum.
		const res = await unwrap(api.GET("/v1/agent-accounts"));
		return res.accounts as AgentAccount[];
	},
	start: (id, body) => unwrap(api.POST("/v1/items/{id}/start", { params: { path: { id } }, body })),
};
