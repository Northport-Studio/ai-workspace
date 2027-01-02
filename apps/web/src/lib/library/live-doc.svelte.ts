/**
 * One doc open on its page (plan A27): its live document (`liveDoc`, `ydoc:<ws>:<doc>`), the page fragment the editor
 * binds to, its title as the runner mirrors it (`meta.title`), whether it is in step (the head's "Saved"), and who
 * else has it open (awareness).
 */
import type { LiveDocument } from "#lib/realtime/live.ts";
import { ydocMeta } from "@yard/shared/doc";
import type { DocSyncState } from "@yard/shared/realtime";
import type { ObjectSaveState } from "#lib/objects/object-page.svelte.ts";

export interface DocPerson {
	id: string;
	name: string;
}

export class LiveDocState {
	live = $state.raw<LiveDocument | null>(null);
	sync = $state<DocSyncState>("connecting");
	/** Why it could not be opened (`not_migrated`, `not_found`, `forbidden`). */
	errorCode = $state<string | null>(null);
	/** It has been in step once: what is on screen is the doc, not an empty page that is about to fill. */
	ready = $state(false);
	title = $state("");
	people = $state.raw<DocPerson[]>([]);
	#key: string | null = null;

	constructor(private readonly open: (workspaceId: string, docId: string) => LiveDocument) {}

	/** Opens the doc until the returned function is called. Another doc closes this one. */
	use(workspaceId: string, docId: string): () => void {
		const key = `${workspaceId}:${docId}`;
		this.#key = key;
		const live = this.open(workspaceId, docId);
		this.live = live;
		this.sync = live.provider.state;
		this.ready = this.sync === "synced";
		this.errorCode = null;
		const meta = ydocMeta(live.doc);
		const readTitle = () => (this.title = meta.get("title") ?? "");
		readTitle();
		meta.observe(readTitle);
		const offState = live.provider.onState((state) => {
			this.sync = state;
			if (state === "synced") this.ready = true;
			this.errorCode = live.provider.errorCode;
		});
		const awareness = live.provider.awareness;
		const readPeople = () => {
			const out: DocPerson[] = [];
			for (const [client, state] of awareness.getStates()) {
				if (client === awareness.clientID) continue;
				const user = (state as { user?: { name?: string } }).user;
				if (user?.name) out.push({ id: String(client), name: user.name });
			}
			// Our own cursor moving changes nobody here, and the editor moves it while it draws.
			if (out.length === this.people.length && out.every((p, i) => p.id === this.people[i]!.id && p.name === this.people[i]!.name)) return;
			this.people = out;
		};
		awareness.on("change", readPeople);
		return () => {
			awareness.off("change", readPeople);
			meta.unobserve(readTitle);
			offState();
			live.destroy();
			if (this.#key === key) {
				this.live = null;
				this.people = [];
			}
		};
	}

	/** The head's save state. */
	get save(): ObjectSaveState {
		return this.sync === "synced" ? "saved" : this.sync === "connecting" ? "saving" : "offline";
	}

	/** What to say instead of the page when it cannot be opened. */
	get problem(): string | null {
		if (this.sync !== "unavailable") return null;
		switch (this.errorCode) {
			case "not_migrated":
				return "This project's docs were moved back out of documents of their own. They open again once an owner moves them back.";
			case "not_found":
				return "There is no such doc in this project.";
			case "forbidden":
				return "You do not have access to this doc.";
			case "runner_offline":
				return "The machine that keeps this project is offline.";
			default:
				return "The doc could not be opened.";
		}
	}
}
