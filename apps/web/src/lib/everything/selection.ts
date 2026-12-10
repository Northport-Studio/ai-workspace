/**
 * Selection across kinds (plan 7): the bar shows only what every selected thing supports, and a mod's action over
 * several things previews them first and then runs once (`mod.run` with `items`), not once per thing.
 */
import { runModWithApproval } from "#lib/mods/run-action.ts";
import { viewRegistry } from "#lib/views/registry.svelte.ts";

/** A mod action's words: what the mod registered, else `Close issue` of `jira.close-issue`. */
export function modActionLabel(name: string): string {
	const label = viewRegistry.action(name)?.label;
	if (label) return label;
	const word = name.slice(name.indexOf(".") + 1).replace(/[-_.]/g, " ");
	return word.charAt(0).toUpperCase() + word.slice(1);
}

/**
 * Runs a mod's action once over several things. The person saw the preview and pressed Run, so it goes with an
 * approval the API issues for exactly these things.
 */
export async function runModAction(workspaceId: string, action: string, items: { kind: string; id: string; label: string }[], project?: string): Promise<{ ok: boolean; error?: string }> {
	try {
		const result = await runModWithApproval(workspaceId, action, { items }, { approved: true, project });
		return result.status === "failed" ? { ok: false, error: result.error ?? undefined } : { ok: true };
	} catch (err) {
		return { ok: false, error: (err as Error).message };
	}
}
