/**
 * The bell reads the Inbox (plan W32): its rows are the newest threads in the person's inbox, unread while the
 * thread is, as urgent as what the thread asks (a question or a diff to approve wants input, a failed run is an
 * error, a settled thread is done). Reading a row reads the thread; the count is the Inbox's unread count, the same
 * number the rail's Inbox badge shows.
 */
import type { InboxThread } from "@yard/shared/contract";
import { apiInboxClient, type InboxClient } from "#lib/inbox/inbox-client.ts";
import { badgeOf, fromOf, openOffers, unread } from "#lib/inbox/inbox-model.ts";
import { subscribeTopic } from "#lib/realtime/topics.ts";
import type { NotificationDto } from "#lib/state/notifications.svelte.ts";
import { BELL_MAX } from "./bell.ts";

/** A thread as a bell row. */
export function bellItem(t: InboxThread, inboxHref: string): NotificationDto {
	const badge = badgeOf(t);
	const open = openOffers(t);
	const kind: NotificationDto["kind"] =
		t.settledAt || t.status === "done" ? "done" : badge?.tone === "danger" ? "error" : open.length || badge?.tone === "warning" ? "needs_input" : "monitor";
	return {
		id: t.id,
		kind,
		title: t.subject,
		body: [fromOf(t), t.preview].filter(Boolean).join(": "),
		href: `${inboxHref}?t=${encodeURIComponent(t.id)}`,
		readAt: unread(t) ? null : (t.entry?.readAt ?? t.lastActivityAt),
		settledAt: t.settledAt,
		createdAt: t.lastActivityAt,
	};
}

export interface InboxBellDeps {
	org: () => { id: string } | null;
	inboxHref: () => string;
	client?: InboxClient;
	listen?: (userId: string, handler: (name: string) => void) => () => void;
}

const defaultListen = (userId: string, handler: (name: string) => void) => subscribeTopic("user", userId, ["inbox.entry", "inbox.thread"], (event) => handler(event.name));

export class InboxBell {
	threads = $state.raw<InboxThread[]>([]);
	unread = $state(0);
	loaded = $state(false);
	readonly items = $derived.by(() => this.threads.map((t) => bellItem(t, this.#deps.inboxHref())));

	readonly #deps: InboxBellDeps;
	readonly #client: InboxClient;
	#timer: ReturnType<typeof setTimeout> | null = null;

	constructor(deps: InboxBellDeps) {
		this.#deps = deps;
		this.#client = deps.client ?? apiInboxClient;
	}

	async load(): Promise<void> {
		const org = this.#deps.org();
		if (!org) return;
		try {
			const list = await this.#client.list(org.id, { view: "inbox", limit: BELL_MAX });
			this.threads = list.threads;
			this.unread = list.unread;
		} catch {
			// The bell stays as it was; the Inbox page says what went wrong.
		} finally {
			this.loaded = true;
		}
	}

	/** Loads and follows the person's inbox; returns the stop. */
	start(userId: string): () => void {
		void this.load();
		const stop = (this.#deps.listen ?? defaultListen)(userId, () => {
			if (this.#timer) clearTimeout(this.#timer);
			this.#timer = setTimeout(() => void this.load(), 250);
		});
		return () => {
			stop();
			if (this.#timer) clearTimeout(this.#timer);
		};
	}

	async markRead(id: string): Promise<void> {
		const t = this.threads.find((x) => x.id === id);
		if (!t || !unread(t)) return;
		this.#read([id]);
		try {
			await this.#client.entry(id, "read");
		} catch {
			void this.load();
		}
	}

	async markAllRead(): Promise<void> {
		const ids = this.threads.filter(unread).map((t) => t.id);
		if (!ids.length) return;
		this.#read(ids);
		try {
			await this.#client.bulk({ threadIds: ids, action: "read" });
		} catch {
			void this.load();
		}
	}

	#read(ids: string[]): void {
		const at = new Date().toISOString();
		const set = new Set(ids);
		this.threads = this.threads.map((t) => (set.has(t.id) && t.entry ? { ...t, entry: { ...t.entry, readAt: at } } : t));
		this.unread = Math.max(0, this.unread - ids.length);
	}
}
