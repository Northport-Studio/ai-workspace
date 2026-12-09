/**
 * "Make a mod" (the Mods page's button and its "Make or change with AI" box), the system behind `MakeModDialog.svelte`:
 * a name, what it should do and whom it is for. Making it opens a first draft (a `mod.json` and rules) and has an
 * agent write it, either in the mod editor's chat (the mod's project "Mod: <id>", asked at once, and the editor opens)
 * or as a project that writes a spec first (`how: "project"`, and the project opens). "Copy as a new mod" is the same
 * dialog with `copyOf`: the copy starts from that mod's files, and what it should do is optional.
 */
import { api, unwrap } from "#lib/api.ts";
import { changeModMessage, copyModFiles, makeModMessage, modChatTitle, modIdOf } from "./make-mod.ts";

export type MakeFor = "workspace" | "user" | "org";
/** Where the agent works on it: the mod editor's chat, or a project with a spec. */
export type MakeHow = "chat" | "project";

export interface MakeModHost {
	workspaceId: string;
	/** Starts the mod's project with its first message (`session.askNewProject`); null when it could not. */
	startChat: (text: string, title: string) => Promise<unknown>;
	/** Makes a project for the mod whose spec starts from `instructions`, and opens it; false when it could not. */
	startProject?: (modId: string, instructions: string) => Promise<boolean>;
	open: (modId: string) => Promise<unknown> | void;
}

/** The mod a copy is made from. */
export interface CopySource {
	id: string;
	name: string;
	files: Record<string, string>;
}

export class MakeModState {
	name = $state("");
	what = $state("");
	forWhom = $state<MakeFor>("workspace");
	how = $state<MakeHow>("chat");
	/** "Copy as a new mod": the mod copied. */
	copyOf = $state.raw<CopySource | null>(null);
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
		return !!this.name.trim() && (!!this.what.trim() || !!this.copyOf) && !!this.id && this.id !== this.copyOf?.id && !this.busy;
	}

	async make(): Promise<boolean> {
		if (!this.ready) return false;
		const id = this.id;
		const name = this.name.trim();
		this.busy = true;
		this.error = null;
		try {
			const copy = this.copyOf;
			const files = copy ? copyModFiles(copy.files, copy.id, { id, name }) : undefined;
			await unwrap(api.POST("/v1/workspaces/{ws}/mods", { params: { path: { ws: this.host.workspaceId } }, body: { id, name, home: this.forWhom, summary: copy ? `Copy of ${copy.name}` : `New mod: ${name}`, ...(files ? { files } : {}) } }));
		} catch (err) {
			this.error = (err as Error).message || "The mod could not be made.";
			this.busy = false;
			return false;
		}
		try {
			const what = this.what.trim();
			const message = this.copyOf ? (what ? changeModMessage(id, `This mod is a copy of ${this.copyOf.name} (\`${this.copyOf.id}\`). ${what}`) : null) : makeModMessage({ id, name, what, home: this.forWhom });
			if (message && this.how === "project" && this.host.startProject) return await this.host.startProject(id, message);
			if (message) await this.host.startChat(message, modChatTitle(id));
			await this.host.open(id);
			return true;
		} finally {
			this.busy = false;
		}
	}
}
