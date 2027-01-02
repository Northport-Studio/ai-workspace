/**
 * Org › Features and Project › Features (D5): insights, feedback, preview, research and photos, each on or off. The org's
 * switch is the default; a project follows it or sets its own. Off hides the feature and keeps what it holds.
 * The section's system.
 */
import type { FeatureState } from "@yard/shared/contract";
import type { FeatureKey } from "@yard/shared/mod";
import { isOrgAdmin } from "@yard/shared";
import { errorText } from "#lib/format/nav.ts";
import { loadFeatures, setFeature } from "#lib/features/switches.svelte.ts";
import type { SectionContext } from "../../registry.ts";

/** A project's choice for one feature: follow the org, or its own on or off. */
export type ProjectChoice = "org" | "on" | "off";

export const PROJECT_CHOICES: { value: ProjectChoice; label: string }[] = [
	{ value: "org", label: "Same as the org" },
	{ value: "on", label: "On" },
	{ value: "off", label: "Off" },
];

export class FeaturesSystem {
	features = $state<FeatureState[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** The feature being saved. */
	busy = $state<FeatureKey | null>(null);
	project = $state<SectionContext["project"]>(null);

	constructor(
		readonly ctx: SectionContext,
		readonly level: "org" | "project",
	) {
		this.project = ctx.project;
	}

	/** The page's project list may load after the system is made, so the section hands the project on. */
	useProject = (project: SectionContext["project"]) => {
		if (project?.id === this.project?.id) return;
		this.project = project;
		void this.load();
	};

	/** Org admins switch the org's features; a project's owners its own (the API says no to anyone else). */
	get canEdit(): boolean {
		return this.level === "project" || isOrgAdmin(this.ctx.orgState.org?.role);
	}

	mount = () => {
		void this.load();
	};

	async load() {
		if (this.level === "project" && !this.project) return;
		try {
			this.features = await loadFeatures(this.ctx.org, this.level === "project" ? this.project?.id : null);
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	choiceOf(feature: FeatureState): ProjectChoice {
		return feature.project === null ? "org" : feature.project ? "on" : "off";
	}

	/** The org's switch. */
	setOrg = (key: FeatureKey, on: boolean) => this.#set(key, on, null);

	/** The project's choice. */
	setProject = (key: FeatureKey, choice: string) => this.#set(key, choice === "org" ? null : choice === "on", this.project?.id ?? null);

	async #set(key: FeatureKey, enabled: boolean | null, project: string | null) {
		this.busy = key;
		try {
			this.features = await setFeature(this.ctx.org, key, enabled, project);
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.busy = null;
		}
	}
}

export const createOrg = (ctx: SectionContext) => new FeaturesSystem(ctx, "org");
export const createProject = (ctx: SectionContext) => new FeaturesSystem(ctx, "project");
