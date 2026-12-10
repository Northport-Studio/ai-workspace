/**
 * A project's mod switches (plan 16): every mod the project can see, each on or off for this project. A project's
 * switch wins over the workspace's; its own `.yard/mods` are on here by default. The list comes from the API with
 * `?project=`, and a switch PUTs `{ scope: "project", scopeId, enabled }`.
 */
import type { ModSummary } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { ModSwitchAsk } from "./switch-ask.svelte.ts";

export interface ModSwitch {
	id: string;
	name: string;
	description: string;
	/** "By Yard", "Workspace", "Org", "Yours" or "Project" (its repo's `.yard/mods`). */
	source: string;
	on: boolean;
	/** The project said so itself; else it follows the workspace. */
	ownSwitch: boolean;
	problems: number;
}

export function sourceLabel(mod: Pick<ModSummary, "source" | "home" | "copiedFrom">): string {
	if (mod.source === "byyard") return "By Yard";
	if (mod.home === "project") return "Project";
	if (mod.copiedFrom) return "Copy";
	return mod.home === "user" ? "Yours" : mod.home === "org" ? "Org" : "Workspace";
}

export function modSwitches(mods: ModSummary[], projectId: string): ModSwitch[] {
	return mods
		.map((m) => ({
			id: m.id,
			name: m.name,
			description: m.description,
			source: sourceLabel(m),
			on: m.on,
			ownSwitch: m.installs.some((i) => i.scope === "project" && i.scopeId === projectId),
			problems: m.problems.length,
		}))
		.sort((a, b) => Number(b.source === "Project") - Number(a.source === "Project") || a.name.localeCompare(b.name));
}

export class ProjectModSwitches {
	mods = $state.raw<ModSummary[]>([]);
	loading = $state(true);
	error = $state<string | null>(null);
	busy = $state<string | null>(null);
	/** The question a switch asks before leaving a mod without one it needs. */
	readonly ask = new ModSwitchAsk();
	readonly workspaceId: string;
	readonly projectId: string;
	get switches(): ModSwitch[] {
		return modSwitches(this.mods, this.projectId);
	}

	constructor(workspaceId: string, projectId: string) {
		this.workspaceId = workspaceId;
		this.projectId = projectId;
	}

	async load(): Promise<void> {
		try {
			this.mods = (await unwrap(api.GET("/v1/workspaces/{ws}/mods", { params: { path: { ws: this.workspaceId }, query: { project: this.projectId } } }))).mods;
			this.error = null;
		} catch (err) {
			this.error = (err as Error).message || "Mods could not load.";
		} finally {
			this.loading = false;
		}
	}

	async turn(id: string, enabled: boolean): Promise<void> {
		this.busy = id;
		try {
			const name = this.mods.find((m) => m.id === id)?.name ?? id;
			const sent = await this.ask.run(name, (extra) => unwrap(api.PUT("/v1/workspaces/{ws}/mods/{mod}/enabled", { params: { path: { ws: this.workspaceId, mod: id } }, body: { scope: "project", scopeId: this.projectId, enabled, ...extra } })));
			if (!sent) return;
			const next = sent.value;
			this.mods = this.mods.map((m) => (m.id === id ? next : m));
			if (sent.asked) await this.load();
			toasts.show(`${next.name} is ${enabled ? "on" : "off"} in this project${enabled ? "" : ". Its data stays"}.`);
		} catch (err) {
			toasts.show((err as Error).message || "That did not work.", "error");
		} finally {
			this.busy = null;
		}
	}
}
