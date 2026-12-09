/**
 * The mod editor's right column and header actions (prototype "mod-editor"), next to `ModEditorState`: the live
 * preview of the mod's views (from the edited files, or as approved), the bus log (the events its files say it runs
 * on, and the mod's own events from the hub while the page is open), its keys with whose key each is (a change edits
 * `needs` in mod.json, saved with the draft; a key's value is set with the setup's key endpoint), and where Install
 * turns it on (just me, or the org / workspace).
 */
import type { ModSecretScope, ModSetupDto } from "@yard/shared/contract";
import type { ViewHost } from "@yard/shared/ui";
import type { ViewDef } from "@yard/shared/view";
import { api, unwrap } from "#lib/api.ts";
import type { ModEditorState } from "../mod-editor.svelte.ts";
import { declaredEvents, keyNeeds, previewViews, withKeyScope, type DeclaredEvent, type KeyNeed } from "./workbench.ts";

export interface ModWorkbenchOptions {
	workspaceId: string;
	modId: string;
	editor: ModEditorState;
	toast: (text: string, tone?: "error") => void;
	/** The mod's views as approved and on here (the app's view registry): drawn for views the browser cannot read (YAML). */
	approvedViews?: () => ViewDef[];
	/** The rest of what a preview view's host does (markdown, components); its buttons never run. */
	host?: Omit<ViewHost, "onaction">;
	/** The org admin may turn it on for the org; otherwise Install is for the workspace. */
	orgAdmin?: boolean;
	now?: () => Date;
}

/** One line of the bus log. */
export interface BusLine {
	at: string;
	event: string;
	text: string;
}

/** A view drawn in the preview: from the edits, or as approved (a YAML view), or one that cannot be drawn. */
export type PreviewItem = { path: string; view: ViewDef; approved: boolean } | { path: string; problem: string };

export type InstallTarget = "user" | "org" | "workspace";

const MAX_LOG = 50;

export class ModWorkbenchState {
	setup = $state.raw<ModSetupDto | null>(null);
	log = $state.raw<BusLine[]>([]);
	/** Keys typed and not saved yet, by name. */
	values = $state<Record<string, string>>({});
	busy = $state<string | null>(null);
	/** Where Install turns it on. */
	target = $state<InstallTarget>("user");
	readonly options: ModWorkbenchOptions;
	readonly host: ViewHost;

	constructor(options: ModWorkbenchOptions) {
		this.options = options;
		this.target = options.orgAdmin ? "org" : "workspace";
		this.host = { ...options.host, onaction: () => options.toast("Buttons do not run in the preview. Use Test in a chat.") };
	}

	get #editor(): ModEditorState {
		return this.options.editor;
	}

	/** The scope Install turns on for the org choice: the org for an org admin, else the workspace. */
	get orgScope(): "org" | "workspace" {
		return this.options.orgAdmin ? "org" : "workspace";
	}

	get preview(): PreviewItem[] {
		const listed = previewViews(this.#editor.files);
		const approved = listed.some((v) => "yaml" in v) ? (this.options.approvedViews?.() ?? []) : [];
		const out: PreviewItem[] = [];
		for (const item of listed) {
			if ("view" in item) out.push({ path: item.path, view: item.view, approved: false });
			else if ("problem" in item) out.push(item);
		}
		const yaml = listed.filter((v) => "yaml" in v);
		if (yaml.length && !approved.length) for (const v of yaml) out.push({ path: v.path, problem: this.#editor.pending ? "drawn here once the draft is approved and on" : "drawn here once the mod is on for you" });
		for (const view of approved) out.push({ path: view.title, view, approved: true });
		return out;
	}

	get declared(): DeclaredEvent[] {
		return declaredEvents(this.#editor.files);
	}

	get keys(): KeyNeed[] {
		return keyNeeds(this.#editor.files);
	}

	/** Whether the key is set, in words, from the setup (never its value). */
	keyStatus(key: KeyNeed): string {
		const status = this.setup?.secrets.find((s) => s.name === key.name);
		if (!status) return this.#editor.pending ? "set once the mod is approved" : "not set yet";
		if (key.scope === "org") return status.forOrg ? "set for the org · nobody can read it" : "not set for the org yet";
		if (key.scope === "person") return status.forMe ? "yours is set · each member adds theirs" : "each member adds theirs · yours is not set";
		return status.forMe ? "yours is set" : status.forOrg ? "the org's is used · add yours to use it instead" : "not set yet";
	}

	/** Who is asked for a value: the org (an admin) for an org key, else the person. */
	keySetsFor(key: KeyNeed): "org" | "person" {
		return key.scope === "org" ? "org" : "person";
	}

	/** Changes whose key it is: edits `needs` in mod.json, saved with the next draft. */
	setScope(name: string, scope: ModSecretScope): void {
		const editor = this.#editor;
		const text = editor.files["mod.json"];
		if (text === undefined) return;
		const next = withKeyScope(text, name, scope);
		if (next === null) return this.options.toast("mod.json does not read as JSON: fix it first.", "error");
		if (next !== text) editor.files = { ...editor.files, "mod.json": next };
	}

	type(name: string, value: string): void {
		this.values[name] = value;
	}

	async load(): Promise<void> {
		try {
			this.setup = await unwrap(api.GET("/v1/workspaces/{ws}/mods/{mod}/setup", { params: { path: { ws: this.options.workspaceId, mod: this.options.modId }, query: {} } }));
		} catch {
			this.setup = null;
		}
	}

	async saveKey(key: KeyNeed): Promise<void> {
		const value = this.values[key.name]?.trim();
		if (!value) return;
		const scope = this.keySetsFor(key);
		this.busy = `key:${key.name}`;
		try {
			this.setup = await unwrap(api.PUT("/v1/workspaces/{ws}/mods/{mod}/secrets/{name}", { params: { path: { ws: this.options.workspaceId, mod: this.options.modId, name: key.name }, query: {} }, body: { scope, value } }));
			this.values[key.name] = "";
			this.options.toast(`${key.name} is set${scope === "org" ? " for the org" : " for you"}.`);
		} catch (err) {
			this.options.toast((err as Error).message || "The key could not be saved.", "error");
		} finally {
			this.busy = null;
		}
	}

	/** A hub event: kept when it is this mod's. */
	record(event: { name: string; payload: unknown }): void {
		const payload = (event.payload ?? {}) as Record<string, unknown>;
		if (payload.modId !== this.options.modId) return;
		const at = (this.options.now?.() ?? new Date()).toTimeString().slice(0, 8);
		const text = Object.entries(payload)
			.filter(([k, v]) => k !== "modId" && v !== null && v !== undefined)
			.map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`)
			.join(" · ");
		this.log = [...this.log, { at, event: event.name, text }].slice(-MAX_LOG);
	}

	/** Whether it is on where Install would turn it on. */
	get installed(): boolean {
		const mod = this.#editor.mod;
		if (!mod || mod.pending) return false;
		if (this.target === "user") return mod.installs.some((i) => i.scope === "user" && i.enabled);
		return mod.installs.some((i) => i.scope === this.target && i.enabled);
	}

	/** Why Install cannot run now, or null. */
	get installBlocked(): string | null {
		const mod = this.#editor.mod;
		if (!mod) return "The mod has not loaded.";
		if (mod.pending) return "Approve its draft first: nothing is live before someone approves it.";
		if (mod.problems.length) return "It has problems, so it stays off until they are fixed.";
		if (this.target !== "user" && !mod.canEdit) return "You can turn it on just for you.";
		return null;
	}

	async install(): Promise<void> {
		if (this.installBlocked) return this.options.toast(this.installBlocked, "error");
		await this.#editor.turnOn(this.target === "user" ? "user" : this.target);
	}

	/** What Test in a chat asks the mod's chat. */
	get testMessage(): string {
		return `Test the mod ${this.options.modId}: run it against a sample message in a test chat (not a real one), and tell me what it showed and which bus events it emitted.`;
	}
}
