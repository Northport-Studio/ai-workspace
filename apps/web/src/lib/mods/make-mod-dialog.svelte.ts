/**
 * "Make a mod" (the Mods page's button), the system behind `MakeModDialog.svelte`: a name, what it should do and whom
 * it is for. Making it opens a first draft (a `mod.json` and rules), starts the mod's project "Mod: <id>" with the
 * agent asked to write it, and goes to the editor, where the agent's drafts arrive.
 */
import { api, unwrap } from "#lib/api.ts";
import { makeModMessage, modChatTitle, modIdOf } from "./make-mod.ts";

export type MakeFor = "workspace" | "user" | "org";

export interface MakeModHost {
	workspaceId: string;
	/** Starts the mod's project with its first message (`session.askNewProject`); null when it could not. */
	startChat: (text: string, title: string) => Promise<unknown>;
	open: (modId: string) => Promise<unknown> | void;
}

export class MakeModState {
	name = $state("");
	what = $state("");
	forWhom = $state<MakeFor>("workspace");
	/** Typed by hand; otherwise it follows the name. */
	idTyped = $state<string | null>(null);
	busy = $state(false);
	error = $state<string | null>(null);
	readonly host: MakeModHost;

	constructor(host: MakeModHost, what = "") {
		this.host = host;
		this.what = what;
	}

	get id(): string {
		return this.idTyped ?? modIdOf(this.name);
	}
	get ready(): boolean {
		return !!this.name.trim() && !!this.what.trim() && !!this.id && !this.busy;
	}

	async make(): Promise<boolean> {
		if (!this.ready) return false;
		const id = this.id;
		const name = this.name.trim();
		this.busy = true;
		this.error = null;
		try {
			await unwrap(api.POST("/v1/workspaces/{ws}/mods", { params: { path: { ws: this.host.workspaceId } }, body: { id, name, home: this.forWhom, summary: `New mod: ${name}` } }));
		} catch (err) {
			this.error = (err as Error).message || "The mod could not be made.";
			this.busy = false;
			return false;
		}
		try {
			await this.host.startChat(makeModMessage({ id, name, what: this.what, home: this.forWhom }), modChatTitle(id));
			await this.host.open(id);
			return true;
		} finally {
			this.busy = false;
		}
	}
}
