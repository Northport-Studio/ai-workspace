import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { errorText } from "#lib/format/nav.ts";
import { toasts } from "./toasts.svelte.ts";

export type NotificationDto = components["schemas"]["Notification"];

/**
 * The signed-in person's notifications: the recent ones from the API, and new
 * ones as they arrive on the person's own channel (each also shown as a
 * toast), and ones that no longer need anyone as they are settled (no toast).
 * `start()` begins listening; the returned function stops it.
 */
export class NotificationsState {
	items = $state.raw<NotificationDto[]>([]);
	unread = $state(0);
	loading = $state(false);
	loaded = $state(false);
	error = $state<string | null>(null);

	#users = 0;
	#off: (() => void) | null = null;
	#joined = false;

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
		if (!notification.readAt) this.unread += 1;
		toasts.show(notification.title);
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
