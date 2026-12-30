/**
 * The project sections that are still the old workspace settings' tabs (Members, Repos, Agents, Resources, Processes,
 * Field access, Items, Automations, API keys): drawn on the settings page by the same tab components, over a
 * `WorkspaceSession` of the project this makes (a project's workspace has the project's slug), as the Canvas page does
 * (`#lib/canvas/canvas-page.svelte.ts`). The section's system; `ProjectTabSection.svelte` draws it.
 */
import { untrack } from "svelte";
import { commands } from "#lib/commands/registry.svelte.ts";
import { CrewState } from "#lib/crew/crew.svelte.ts";
import { FieldAccessState } from "#lib/insights/field-access.svelte.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { WorkspaceSettings } from "#lib/settings/settings.svelte.ts";
import type { SettingsTab } from "#lib/settings/tabs.ts";
import type { SectionContext, SectionSystemModule } from "../../registry.ts";

export class ProjectTabSystem {
	/** The project's session, once the project and the person are known. */
	session = $state.raw<WorkspaceSession | null>(null);
	/** The tab's models, made once the session has its workspace. */
	settings = $state.raw<WorkspaceSettings | null>(null);
	crew = $state.raw<CrewState | null>(null);
	fieldAccess = $state.raw<FieldAccessState | null>(null);

	constructor(
		readonly ctx: SectionContext,
		readonly tab: SettingsTab,
	) {}

	/** Starts the session for `project` (the page's project list may load after the system is made); answers the stop. */
	start(project: SectionContext["project"]): (() => void) | void {
		const user = auth.user;
		if (!project || !user) return;
		const session = untrack(() => new WorkspaceSession(this.ctx.org, project.slug, user));
		this.session = session;
		void session.init();
		return () => {
			session.dispose();
			if (this.session === session) {
				this.session = null;
				this.settings = null;
				this.crew = null;
				this.fieldAccess = null;
			}
		};
	}

	/** The models, made once the session read its workspace. */
	ready(): void {
		const session = this.session;
		const id = session?.workspace?.id;
		if (!session || !id || this.settings?.session === session) return;
		untrack(() => {
			this.settings = new WorkspaceSettings(session);
			this.crew = this.tab === "agents" ? new CrewState({ workspaceId: id, toast: (text, tone) => session.toast(text, tone) }) : null;
			this.fieldAccess = this.tab === "field-access" ? new FieldAccessState(id, (text, tone) => session.toast(text, tone)) : null;
		});
	}

	/** Members' Share: the shell's share command. */
	share(): void {
		commands.run("share");
	}

	/** Save on a tab with a form (General, Agents): the form's own save. */
	async save(): Promise<void> {
		const form = this.settings?.form;
		if (form?.dirty) await form.save();
	}
}

/** The section system of one old tab. */
export const tab = (name: SettingsTab): SectionSystemModule => ({ create: (ctx) => new ProjectTabSystem(ctx, name) });
