/**
 * Project → Mods (plan O25): the way to the project's Mods page, and the settings each mod adds for the project (the
 * `settings.section` slot, hosted by `ModSections.svelte`). The section's system.
 */
import { viewRegistry } from "#lib/views/registry.svelte.ts";
import type { SectionContext } from "../../registry.ts";

export class ProjectModsSystem {
	readonly registry = viewRegistry;

	constructor(readonly ctx: SectionContext) {
		this.project = ctx.project;
	}

	/** The project in scope: the page's project list may load after the system is made, so the section hands it on. */
	project = $state<SectionContext["project"]>(null);
	useProject = (project: SectionContext["project"]) => {
		if (project?.id !== this.project?.id) this.project = project;
	};
	/** How many mod views fill the slot: none shows a line in place of the host. */
	get count(): number {
		return this.registry.forSlot("settings.section").length;
	}
	get modsHref(): string {
		return this.project?.key ? `/${this.ctx.org}/${this.project.key}/mods` : `/${this.ctx.org}/mods`;
	}
}

export const create = (ctx: SectionContext) => new ProjectModsSystem(ctx);
