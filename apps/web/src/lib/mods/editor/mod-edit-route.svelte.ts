/**
 * What the new shell's mod editor routes share (plan O33): `/[org]/[KEY]/mods/[mod]/edit` and
 * `/[org]/mods/[mod]/edit?project=KEY`. The project comes from the shell (its id is the workspace the mods API is keyed
 * by); the editor's three systems (files and drafts, preview/bus/keys/install, the chat with the agent) are made again
 * for another project or mod. `?ask=<text>` is asked once in the mod's chat; `?from=<place>` says where it was suggested.
 */
import { goto } from "$app/navigation";
import { VIEW_SLOTS, type ViewDef } from "@yard/shared/view";
import { renderMarkdown } from "#lib/chat/markdown.ts";
import { hub } from "#lib/realtime/hub.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { viewRegistry } from "#lib/views/registry.svelte.ts";
import { ModEditorState } from "../mod-editor.svelte.ts";
import { modHrefs, type ModRouteProject, type ModRouteUrl } from "../page/mod-route.svelte.ts";
import { ModChatState } from "./mod-chat.svelte.ts";
import { ModWorkbenchState } from "./mod-workbench.svelte.ts";

/** Below this width the editor is not drawn: "Open on a larger screen". */
export const MOD_EDITOR_MIN_WIDTH = 768;

export interface ModEditRouteOptions {
	org: string;
	project: () => ModRouteProject | null;
	modId: () => string;
	user: () => { id: string; name: string };
	orgAdmin: () => boolean;
	url: () => ModRouteUrl;
}

export interface ModEditSystems {
	editor: ModEditorState;
	workbench: ModWorkbenchState;
	chat: ModChatState;
}

const toast = (text: string, tone?: "error") => void toasts.show(text, tone ?? "default");

/** The mod's views as approved and on here, from the app's view registry. */
function approvedViews(modId: string): ViewDef[] {
	const seen = new Map<string, ViewDef>();
	for (const slot of VIEW_SLOTS) for (const entry of viewRegistry.forSlot(slot)) if (entry.mod === modId) seen.set(entry.key, entry.view);
	return [...seen.values()];
}

export class ModEditRouteState {
	readonly #o: ModEditRouteOptions;
	#asked = false;

	constructor(options: ModEditRouteOptions) {
		this.#o = options;
	}

	get project(): ModRouteProject | null {
		return this.#o.project();
	}

	get modId(): string {
		return this.#o.modId();
	}

	/** The editor's systems, made again for another project or mod. */
	readonly systems = $derived.by((): ModEditSystems | null => {
		const p = this.#o.project();
		const modId = this.#o.modId();
		if (!p || !modId) return null;
		const editor = new ModEditorState({ workspaceId: p.id, modId, toast });
		const workbench = new ModWorkbenchState({
			workspaceId: p.id,
			modId,
			editor,
			toast,
			orgAdmin: this.#o.orgAdmin(),
			approvedViews: () => approvedViews(modId),
			host: { markdown: (text) => renderMarkdown(text), component: (name) => viewRegistry.component(name, modId) },
		});
		const chat = new ModChatState({ workspaceId: p.id, modId, user: this.#o.user, toast });
		return { editor, workbench, chat };
	});

	get hrefs() {
		const p = this.#o.project();
		return p ? modHrefs(this.#o.org, p, this.#o.modId()) : null;
	}

	/** Where the mod was suggested ("Invoice tool"), from `?from=`. */
	get origin(): string | null {
		return this.#o.url().searchParams.get("from");
	}

	/** Loads the mod, its workbench and its chat; follows the hub (the bus log, a new draft). */
	follow(): () => void {
		const s = this.systems;
		const p = this.#o.project();
		if (!s || !p) return () => {};
		const modId = this.#o.modId();
		void s.editor.load().then(() => this.#askOnce());
		void s.workbench.load();
		void s.chat.load().then(() => this.#askOnce());
		const off = hub.subscribe(`ws:${p.id}`, (event) => {
			s.workbench.record(event);
			if (event.name === "mods.changed" && (event.payload as { modId?: string }).modId === modId) void Promise.all([s.editor.load(), s.workbench.load()]);
		});
		return () => {
			off();
			s.chat.destroy();
		};
	}

	/** `?ask=<text>` ("Change it with AI" on the Mods page): asked once, when the mod and its chat are read. */
	#askOnce(): void {
		const s = this.systems;
		const text = this.#o.url().searchParams.get("ask")?.trim();
		if (!s || !text || this.#asked || s.editor.loading || s.chat.loading) return;
		this.#asked = true;
		void s.chat.send(text);
		const url = new URL(this.#o.url().href);
		url.searchParams.delete("ask");
		void goto(`${url.pathname}${url.search}`, { replace: true, reset: false });
	}

	/** "Ask the agent about this file": the composer gets the question started. */
	askAbout(path: string): void {
		this.systems?.chat.about(path);
	}

	/** Test in a chat: the mod's chat is asked to run it against a test message. */
	test(): void {
		const s = this.systems;
		if (s) void s.chat.send(s.workbench.testMessage);
	}
}
