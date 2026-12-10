/**
 * Running a mod's action from the page. The API runs one that writes, or goes past an `ask` step, only with an
 * approval it issued for this person, action, place and these inputs, good for one run: so after the person said yes,
 * the page asks for one (`…/approvals`) and sends it with the run. `approved: true` alone is refused.
 */
import { api, unwrap } from "#lib/api.ts";

export interface RunModOptions {
	/** The person already said yes to this run (the confirm dialog, or a preview they ran): it is approved up front. */
	approved?: boolean;
	/** An `ask` step stopped the run: asks the person its words; a yes runs it again with an approval. */
	confirm?: (ask: string) => Promise<boolean>;
	project?: string;
	/** The mod whose view or frame called it: the API checks that mod's needs and its admin's consent. */
	caller?: string;
}

async function approval(workspaceId: string, action: string, args: Record<string, unknown>, project?: string, caller?: string): Promise<string> {
	const issued = await unwrap(api.POST("/v1/workspaces/{ws}/mod-actions/{action}/approvals", { params: { path: { ws: workspaceId, action } }, body: { with: args, project, caller } }));
	return issued.id;
}

/** Runs it once, with an approval when the person said yes; an `ask` it stops at goes to `confirm`. */
export async function runModWithApproval(workspaceId: string, action: string, args: Record<string, unknown>, options: RunModOptions = {}) {
	const send = async (approved: boolean) =>
		unwrap(
			api.POST("/v1/workspaces/{ws}/mod-actions/{action}/run", {
				params: { path: { ws: workspaceId, action } },
				body: { with: args, project: options.project, caller: options.caller, approval: approved ? await approval(workspaceId, action, args, options.project, options.caller) : undefined },
			}),
		);
	const first = await send(!!options.approved);
	if (first.status !== "waiting" || !first.ask || options.approved || !options.confirm) return first;
	return (await options.confirm(first.ask)) ? send(true) : first;
}
