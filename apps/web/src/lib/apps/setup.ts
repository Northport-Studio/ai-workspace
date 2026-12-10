/*
 * "Set up apps" (the Apps page, or a project's empty Apps tab): a message in a project of its own, with the workspace's
 * repositories read only. The agent there inspects them and proposes each app as a card in the chat; nothing is saved
 * before the person confirms one.
 */
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { workspaceRepos } from "#lib/monitors/repos.ts";

/** What the agent is asked. Naming a project lets each card also offer to save to that project only. */
/** A set-up project's name: what it proposes is for the workspace, or the project its message names, never for itself. */
export const SET_UP_APPS = "Set up apps";

export function setUpAppsMessage(project?: { slug: string; title: string }): string {
	return [
		"Set up apps for this workspace so they can run on the computer that hosts them.",
		project ? `I started from the project "${project.title}" (slug \`${project.slug}\`): put \`"project": "${project.slug}"\` on each app.` : "",
		"Look at each repository and propose one app per web front end, API, worker or database it needs, as app cards I can check and confirm.",
	]
		.filter(Boolean)
		.join(" ");
}

/** Sends the setup message in the project it is about, or in a project of its own, and opens it. False when it could not be sent (a toast says why). */
export async function askToSetUpApps(session: WorkspaceSession, options: { project?: { slug: string; title: string } } = {}): Promise<boolean> {
	// The proposals are not mixed into whatever this person was talking about: a project of its own.
	const id = session.workspace?.id;
	const mounted = id ? await workspaceRepos(id).catch(() => []) : [];
	return !!(await session.askNewProject(setUpAppsMessage(options.project), { title: SET_UP_APPS, repos: mounted.map((item) => ({ repoId: item.repo.id, mode: "readonly" as const })) }));
}
