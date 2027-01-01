import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { errorText } from "#lib/format/nav.ts";
import { toasts } from "./toasts.svelte.ts";

export type NotificationDto = components["schemas"]["Notification"];

/** A page's path as notifications are matched on it (the API's `pagePath`): no query, no fragment, no trailing slash. */
export function pagePath(href: string): string {
	const path = href.split(/[?#]/)[0] ?? "";
	return path.replace(/\/+$/, "") || "/";
}

/** Whether the person can see this tab; without a document (tests), they can. */
const visible = () => typeof document === "undefined" || document.visibilityState === "visible";

/**
 * The signed-in person's notifications: the recent ones from the API, and new
 * ones as they arrive on the person's own channel (each also shown as a
 * toast), and ones that no longer need anyone as they are settled (no toast).
 * Opening the page a notification points at reads it (`viewing`): the bell
 * only counts what the person has not seen yet. `start()` begins listening;
 * the returned function stops it.
 */
export class NotificationsState {
	items = $state.raw<NotificationDto[]>([]);
	unread = $state(0);
	loading = $state(false);
	loaded = $state(false);
	error = $state<string | null>(null);
	/**
	 * Opens a notification's page (the shell sets it, plan F44): with it, an arriving notification's toast has a
	 * "View" button, and a failure or a monitor's alert is shown as an error toast.
	 */
	opener: ((href: string) => void) | null = null;

	#users = 0;
	#off: (() => void) | null = null;
	#joined = false;
	/** The page the person is looking at, as `pagePath` gives it; null while the tab is hidden. */
	#here: string | null = null;

	/** Starts listening for `userId` and reads the list. Call the returned function when the view goes away. */
	start(userId: string): () => void {
		if (this.#users++ === 0) {
			hub.start();
			this.#off = hub.subscribe(
				`user:${userId}`,
				(event) => {
					if (event.name === "notification") this.#arrived(event.payload as NotificationDto);
					else if (event.name === "notification.settled") {
						const { ids, settledAt } = event.payload as { ids: string[]; settledAt: string };
						this.settled(ids, settledAt);
					} else if (event.name === "notification.read") {
						const { ids, readAt } = event.payload as { ids: string[]; readAt: string };
						this.read(ids, readAt);
					}
				},
				{
					onReady: () => {
						// A reconnect: anything sent meanwhile is only in the list.
						if (this.#joined) void this.load();
						this.#joined = true;
					},
				},
			);
			void this.load();
		}
		let stopped = false;
		return () => {
			if (stopped) return;
			stopped = true;
			if (--this.#users > 0) return;
			this.#off?.();
			this.#off = null;
			this.#joined = false;
			this.#here = null;
			this.items = [];
			this.unread = 0;
			this.loaded = false;
		};
	}

	async load(): Promise<boolean> {
		this.loading = true;
		try {
			const { notifications, unread } = await unwrap(api.GET("/v1/notifications"));
			// Ones that arrived over the socket while the request was out are kept.
			const listed = new Set(notifications.map((item) => item.id));
			const extra = this.items.filter((item) => !listed.has(item.id) && (!notifications[0] || item.createdAt > notifications[0].createdAt));
			this.items = [...extra, ...notifications];
			this.unread = unread + extra.filter((item) => !item.readAt).length;
			this.error = null;
			// Ones about the page already open were seen.
			this.#readHere();
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.loading = false;
			this.loaded = true;
		}
	}

	#arrived(notification: NotificationDto): void {
		if (this.items.some((item) => item.id === notification.id)) return;
		this.items = [notification, ...this.items];
		if (notification.readAt) return;
		this.unread += 1;
		// About the page the person is looking at: they see it there, so no toast and nothing left unread.
		if (this.#readHere()) return;
		const open = this.opener;
		if (!open) return void toasts.show(notification.title);
		const urgent = notification.kind === "error" || notification.kind === "monitor";
		toasts.show(notification.title, urgent ? "error" : "default", {
			label: "View",
			run: () => {
				void this.markRead(notification.id);
				open(notification.href);
			},
		});
	}

	/**
	 * The person is looking at `path` (null: at nothing, the tab is hidden). Unread notifications that point at that
	 * page become read, here and on the API (which tells the person's other tabs).
	 */
	viewing(path: string | null): void {
		this.#here = path === null ? null : pagePath(path);
		this.#readHere();
	}

	/** Reads the unread ones about the page being looked at; whether there were any. */
	#readHere(): boolean {
		const here = this.#here;
		if (here === null || !visible()) return false;
		const ids = this.items.filter((item) => !item.readAt && pagePath(item.href) === here).map((item) => item.id);
		if (ids.length === 0) return false;
		this.read(ids, new Date().toISOString());
		// On failure they come back unread with the next list.
		void unwrap(api.POST("/v1/notifications/seen", { body: { path: here } })).catch(() => {});
		return true;
	}

	/** These notifications were read (here or in another tab): the unread ones stop counting. Unknown ids are ignored. */
	read(ids: string[], readAt: string): void {
		const seen = new Set(ids);
		let unread = 0;
		this.items = this.items.map((entry) => {
			if (!seen.has(entry.id) || entry.readAt) return entry;
			unread += 1;
			return { ...entry, readAt };
		});
		this.unread = Math.max(0, this.unread - unread);
	}

	/** What these notifications asked for was done, by anyone: they read as handled, and the unread ones stop counting. Unknown ids are ignored. */
	settled(ids: string[], settledAt: string): void {
		const settle = new Set(ids);
		let unread = 0;
		this.items = this.items.map((entry) => {
			if (!settle.has(entry.id) || entry.settledAt) return entry;
			if (!entry.readAt) unread += 1;
			return { ...entry, settledAt, readAt: entry.readAt ?? settledAt };
		});
		this.unread = Math.max(0, this.unread - unread);
	}

	async markRead(id: string): Promise<boolean> {
		const item = this.items.find((entry) => entry.id === id);
		if (!item || item.readAt) return true;
		const readAt = new Date().toISOString();
		this.items = this.items.map((entry) => (entry.id === id ? { ...entry, readAt } : entry));
		this.unread = Math.max(0, this.unread - 1);
		try {
			await unwrap(api.POST("/v1/notifications/{id}/read", { params: { path: { id } } }));
			return true;
		} catch {
			// It shows as unread again the next time the list is read.
			return false;
		}
	}

	async markAllRead(): Promise<boolean> {
		const before = { items: this.items, unread: this.unread };
		const readAt = new Date().toISOString();
		this.items = this.items.map((entry) => (entry.readAt ? entry : { ...entry, readAt }));
		this.unread = 0;
		try {
			await unwrap(api.POST("/v1/notifications/read-all"));
			return true;
		} catch (err) {
			this.items = before.items;
			this.unread = before.unread;
			toasts.show(errorText(err), "error");
			return false;
		}
	}

	/** Empties the list for good (read or not). Comes back with an error toast when the API refuses. */
	async clear(): Promise<boolean> {
		const before = { items: this.items, unread: this.unread };
		this.items = [];
		this.unread = 0;
		try {
			await unwrap(api.POST("/v1/notifications/clear"));
			return true;
		} catch (err) {
			// Ones that arrived meanwhile stay in front of what is put back.
			const kept = new Set(before.items.map((item) => item.id));
			const arrived = this.items.filter((item) => !kept.has(item.id));
			this.items = [...arrived, ...before.items];
			this.unread = before.unread + arrived.filter((item) => !item.readAt).length;
			toasts.show(errorText(err), "error");
			return false;
		}
	}
}

/** One list for the whole tab: every bell shows the same thing. */
export const notifications = new NotificationsState();
