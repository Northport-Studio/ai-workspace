import { api, unwrap } from "#lib/api.ts";

/** How many people can open a workspace, for the sidebar's "People" row. Read again when the share dialog closes. */
export class PeopleCount {
	count = $state<number | undefined>(undefined);

	async load(workspaceId: string): Promise<void> {
		try {
			const share = await unwrap(api.GET("/v1/workspaces/{ws}/share", { params: { path: { ws: workspaceId } } }));
			this.count = share.members.filter((member) => member.role !== null).length;
		} catch {
			// The row then shows no number.
		}
	}
}
