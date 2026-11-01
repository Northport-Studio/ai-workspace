/*
 * "Set up apps" (the Apps page, or a project's empty Apps tab): a message in a chat of its own in the workspace
 * (this person's empty chat, else a new tab), never a project's. The agent there inspects the repositories and proposes each app as a card in the
 * chat; nothing is saved before the person confirms one. No project is created for it.
 */
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

/** What the agent is asked. Naming a project lets each card also offer to save to that project only. */
export function setUpAppsMessage(project?: { slug: string; title: string }): string {
	return [
		"Set up apps for this workspace so they can run on the runner that hosts them.",
		project ? `I started from the project "${project.title}" (slug \`${project.slug}\`): put \`"project": "${project.slug}"\` on each app.` : "",
		"Look at each repository and propose one app per web front end, API, worker or database it needs, as app cards I can check and confirm.",
	]
		.filter(Boolean)
		.join(" ");
}

/** Sends the setup message in the project it is about, or in a project of its own, and opens it. False when it could not be sent (a toast says why). */
export async function askToSetUpApps(session: WorkspaceSession, options: { project?: { slug: string; title: string } } = {}): Promise<boolean> {
	// The proposals are not mixed into whatever this person was talking about: a project of its own.
	return !!(await session.askNewProject(setUpAppsMessage(options.project), { title: "Set up apps" }));
}
