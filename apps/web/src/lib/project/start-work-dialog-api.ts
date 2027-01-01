/** `StartWorkDialog` on the API: items are made in the project, given repositories, started and briefed. */
import type { ItemSummary } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { appComposer } from "#lib/composer/composer-app.ts";
import { httpItemWork } from "#lib/items/work-api.ts";
import { StartWorkState } from "#lib/patterns/start-work.svelte.ts";
import { httpStartWork } from "#lib/patterns/start-work-api.ts";
import type { StartWorkDialogDeps } from "./start-work-dialog.svelte.ts";

export function httpStartWorkDialog(project: () => string | null, rest: Pick<StartWorkDialogDeps, "toast" | "open">): StartWorkDialogDeps {
	// Making and briefing the item go as Plan it does; the start and the agent are the dialog's own.
	const items = httpItemWork(new StartWorkState(httpStartWork));
	return {
		...rest,
		// The title, and for Make item the description and what it was made from (`ItemCreate.body`, `.from`).
		create: async (project, body) => (await unwrap(api.POST("/v1/projects/{project}/items", { params: { path: { project } }, body }))) as ItemSummary,
		brief: items.brief,
		repos: async (id, repoIds) => (await unwrap(api.PATCH("/v1/items/{id}", { params: { path: { id } }, body: { repoIds } }))) as ItemSummary,
		start: httpStartWork,
		composer: appComposer({ workspace: project }),
	};
}
