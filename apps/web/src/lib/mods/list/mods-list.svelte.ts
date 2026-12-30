/**
 * The Mods page's system: the mods and the ones being made, the header's scope, the kind chip, Show what's off, and
 * turning a mod on or off (for the workspace or for the person). Made by the page per workspace (and project).
 */
import type { ModSummary, PendingMod } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { ModSwitchAsk } from "../switch-ask.svelte.ts";
import { BUILT_IN_SHOWN, filterMods, kindChips, onOffCounts, splitSections, type ModLevel, type ModScope } from "./mods-list.ts";

export class ModsListState {
	mods = $state.raw<ModSummary[]>([]);
	pending = $state.raw<PendingMod[]>([]);
	loading = $state(true);
	error = $state<string | null>(null);
	/** Reading the project's `.yard/mods` again. */
	reloading = $state(false);
	scope = $state<ModScope>("all");
	kind = $state("all");
	offOnly = $state(false);
	/** "+ N more built in" opened. */
	allBuiltIn = $state(false);
	/** The question a switch asks before leaving a mod without one it needs. */
	readonly ask = new ModSwitchAsk();

	readonly workspaceId: string;
	readonly projectId: string | null;

	constructor(workspaceId: string, projectId: string | null = null) {
		this.workspaceId = workspaceId;
		this.projectId = projectId;
	}

	get counts(): { on: number; off: number } {
		return onOffCounts(this.mods);
	}
	/** The kind chips, counted over the mods the scope and Show what's off leave. */
	get chips() {
		return kindChips(filterMods(this.mods, { scope: this.scope, kind: "all", offOnly: this.offOnly }));
	}
	get shown(): ModSummary[] {
		return filterMods(this.mods, { scope: this.scope, kind: this.kind, offOnly: this.offOnly });
	}
	get sections() {
		const { builtIn, added, folded } = splitSections(this.shown);
		const cut = !this.allBuiltIn && builtIn.length > BUILT_IN_SHOWN + 1;
		return { builtIn: cut ? builtIn.slice(0, BUILT_IN_SHOWN) : builtIn, hidden: cut ? builtIn.slice(BUILT_IN_SHOWN) : [], added, folded };
	}

	find(id: string | null): ModSummary | null {
		return (id && this.mods.find((m) => m.id === id)) || null;
	}

	setKind(kind: string): void {
		this.kind = kind;
	}
	setScope(scope: ModScope): void {
		this.scope = scope;
	}

	async load(): Promise<void> {
		try {
			const list = await unwrap(api.GET("/v1/workspaces/{ws}/mods", { params: { path: { ws: this.workspaceId }, query: this.projectId ? { project: this.projectId } : {} } }));
			this.mods = list.mods;
			this.pending = list.pending ?? [];
			this.error = null;
		} catch (err) {
			this.error = (err as Error).message || "Mods could not load.";
		} finally {
			this.loading = false;
		}
	}

	/** Yard keeps a project's `.yard/mods` read up to a minute: Reload reads them again now. */
	async reload(): Promise<void> {
		if (!this.projectId) return;
		this.reloading = true;
		try {
			this.mods = (await unwrap(api.POST("/v1/workspaces/{ws}/mods/reload", { params: { path: { ws: this.workspaceId }, query: { project: this.projectId } } }))).mods;
			this.error = null;
			toasts.show("Read the project's .yard/mods again.");
		} catch (err) {
			toasts.show((err as Error).message || "That did not work.", "error");
		} finally {
			this.reloading = false;
		}
	}

	async turn(mod: ModSummary, scope: ModLevel, enabled: boolean): Promise<boolean> {
		try {
			const sent = await this.ask.run(mod.name, (extra) => unwrap(api.PUT("/v1/workspaces/{ws}/mods/{mod}/enabled", { params: { path: { ws: this.workspaceId, mod: mod.id } }, body: { scope, enabled, ...extra } })));
			if (!sent) return false;
			const next = sent.value;
			this.mods = this.mods.map((m) => (m.id === mod.id ? next : m));
			// Mods it needs may have come on with it, and every mod's Needs / Needed by moved: read the list again.
			if (sent.asked || next.needsMods?.length || next.neededBy?.length) await this.load();
			toasts.show(`${mod.name} is ${enabled ? "on" : "off"} ${scope === "user" ? "for you" : "in this workspace"}${enabled ? "" : ". Its data stays"}.`);
			return true;
		} catch (err) {
			toasts.show((err as Error).message || "That did not work.", "error");
			return false;
		}
	}
}
