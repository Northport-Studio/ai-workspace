/**
 * The docs opened last, kept in step for a while after their page is left, so going back to one shows it at once instead
 * of opening it again. A doc waiting here has no presence: nobody sees this person in it.
 */
import type { LiveDocument } from "#lib/realtime/live.ts";

const KEEP = 5;
const KEEP_MS = 5 * 60_000;

export class DocPool {
	/** Docs put down, the longest waiting first. */
	readonly #parked = new Map<string, { live: LiveDocument; timer: ReturnType<typeof setTimeout> }>();

	constructor(
		private readonly make: (workspaceId: string, docId: string) => LiveDocument,
		/** Who is signed in: a doc is only handed back to the person who opened it. */
		private readonly who: () => string = () => "",
	) {}

	/** The doc's live document: one put down a moment ago, or a new one. Its `destroy` puts it down. */
	open = (workspaceId: string, docId: string): LiveDocument => {
		const key = `${this.who()}|${workspaceId}|${docId}`;
		const kept = this.#parked.get(key);
		if (kept) {
			clearTimeout(kept.timer);
			this.#parked.delete(key);
			// Present again: without a state of its own an awareness takes no fields.
			kept.live.provider.awareness.setLocalState({});
		}
		const live = kept?.live ?? this.make(workspaceId, docId);
		let held = true;
		return {
			...live,
			destroy: () => {
				if (!held) return;
				held = false;
				this.#park(key, live);
			},
		};
	};

	#park(key: string, live: LiveDocument): void {
		// Not in step (offline, refused, or left before it came): opened afresh next time. So is one already waiting.
		if (live.provider.state !== "synced" || this.#parked.has(key)) return live.destroy();
		live.provider.awareness.setLocalState(null);
		this.#parked.set(key, { live, timer: setTimeout(() => this.#drop(key), KEEP_MS) });
		for (const old of this.#parked.keys()) {
			if (this.#parked.size <= KEEP) break;
			this.#drop(old);
		}
	}

	#drop(key: string): void {
		const kept = this.#parked.get(key);
		if (!kept) return;
		clearTimeout(kept.timer);
		this.#parked.delete(key);
		kept.live.destroy();
	}
}
