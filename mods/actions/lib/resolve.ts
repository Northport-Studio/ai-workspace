/**
 * An action's address names it by its slug (`/actions/vectorize-menu`); an id (`act_…`, which no slug can be, as slugs
 * have no underscore) works too, for links made where only the id is known (a chat's card).
 */
import { actionsOf } from "@yard/web/lib/actions/store.svelte.ts";

/** The action's id for a slug or an id in the address; null when the workspace has no such action. */
export async function resolveActionId(workspaceId: string, slugOrId: string): Promise<string | null> {
	if (slugOrId.includes("_")) return slugOrId;
	const store = actionsOf(workspaceId);
	const known = store.bySlug(slugOrId);
	if (known) return known.id;
	await store.load();
	return store.bySlug(slugOrId)?.id ?? null;
}
