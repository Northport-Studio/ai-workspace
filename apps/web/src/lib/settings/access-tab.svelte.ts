/** Settings → Access: reads who can open the workspace, once per opened tab. What `AccessTab` draws. */
import { untrack } from "svelte";
import { ShareState } from "#lib/state/share.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

export function accessTab(session: () => WorkspaceSession) {
	const share = untrack(() => new ShareState(session().workspace!.id));
	void share.load();
	const people = $derived((share.share?.members ?? []).filter((member) => member.role));

	return {
		share,
		get people() { return people; },
	};
}
