/**
 * Project → General (plan O25): the project's name, key and colour, saved by the page's Save. A new key changes every
 * address of the project, so the page is opened again at the new one. The section's system.
 */
import { PROJECT_COLOURS, type ProjectColour } from "@yard/shared/contract";
import { SettingsForm } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import type { SectionContext } from "../../registry.ts";

export type ProjectGeneralValues = {
	name: string;
	key: string;
	colour: ProjectColour;
};

export const KEY = /^[A-Z][A-Z0-9]{1,5}$/;
export const COLOUR_OPTIONS = PROJECT_COLOURS.map((c, i) => ({ value: c, label: c[0]!.toUpperCase() + c.slice(1), hue: i + 1 }));

export class ProjectGeneralSystem {
	readonly form = new SettingsForm<ProjectGeneralValues>({ name: "", key: "", colour: "blue" });
	loaded = $state(false);
	error = $state<string | null>(null);

	constructor(readonly ctx: SectionContext) {
		this.project = ctx.project;
	}

	/** The project in scope: the page's project list may load after the system is made, so the section hands it on. */
	project = $state<SectionContext["project"]>(null);
	useProject = (project: SectionContext["project"]) => {
		if (project?.id === this.project?.id) return;
		this.project = project;
		this.loaded = false;
		void this.load();
	};
	get canEdit(): boolean {
		const role = this.ctx.orgState.org?.role;
		return role !== "viewer" && role !== "guest";
	}

	mount = () => {
		void this.load();
		return this.ctx.register(this.form as unknown as SettingsForm<Record<string, unknown>>, async (values, changed) => await this.#write(values as ProjectGeneralValues, changed as (keyof ProjectGeneralValues)[]));
	};

	async load() {
		const project = this.project;
		if (!project) return;
		try {
			const p = await unwrap(api.GET("/v1/projects/{project}", { params: { path: { project: project.id } } }));
			this.form.reset({ name: p.name, key: p.key ?? "", colour: p.colour }, { keepDraft: false });
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	set = <K extends keyof ProjectGeneralValues>(key: K, value: ProjectGeneralValues[K]) => {
		this.form.set(key, value);
		if (key === "name") this.form.error("name", String(value).trim() ? null : "Give the project a name");
		if (key === "key") this.form.error("key", KEY.test(String(value)) ? null : "2 to 6 capital letters or digits, starting with a letter");
	};

	async #write(values: ProjectGeneralValues, changed: (keyof ProjectGeneralValues)[]): Promise<ProjectGeneralValues> {
		const project = this.project;
		if (!project) return values;
		const body: Partial<ProjectGeneralValues> = {};
		for (const key of changed) (body as Record<string, string>)[key] = key === "name" ? values.name.trim() : values[key];
		const p = await unwrap(api.PATCH("/v1/projects/{project}", { params: { path: { project: project.id } }, body }));
		toasts.show("Project saved");
		if (changed.includes("key") && p.key) window.location.assign(`/${this.ctx.org}/${p.key}/settings/general`);
		return { name: p.name, key: p.key ?? "", colour: p.colour };
	}
}

export const create = (ctx: SectionContext) => new ProjectGeneralSystem(ctx);
