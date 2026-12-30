/** You → Notifications (O11): each event × Inbox / email, the email digest, and one "unsubscribe from all email". */
import type { EmailDigest, NotificationChannel, NotificationEvent, NotificationPrefRow } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

export const DIGESTS: { value: EmailDigest; label: string }[] = [
	{ value: "off", label: "No digest" },
	{ value: "daily", label: "Daily" },
	{ value: "weekly", label: "Weekly" },
];

export class NotificationsSystem {
	events = $state<NotificationPrefRow[]>([]);
	digest = $state<EmailDigest>("off");
	loaded = $state(false);
	error = $state<string | null>(null);
	/** What is being saved: `event:channel`, "digest" or "all". */
	busy = $state<string | null>(null);

	get anyEmail(): boolean {
		return this.events.some((e) => e.email === true);
	}

	mount = () => {
		void this.load();
	};

	async load() {
		try {
			this.#adopt(await unwrap(api.GET("/v1/me/notification-prefs")));
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	set = async (event: NotificationEvent, channel: NotificationChannel, enabled: boolean) => {
		const row = this.events.find((e) => e.event === event);
		if (!row || row[channel] === null) return;
		const before = row[channel];
		row[channel] = enabled;
		await this.#put(`${event}:${channel}`, { set: [{ event, channel, enabled }] }, () => (row[channel] = before));
	};

	setDigest = async (value: string) => {
		const before = this.digest;
		this.digest = value as EmailDigest;
		await this.#put("digest", { digest: this.digest }, () => (this.digest = before));
	};

	unsubscribeAll = async () => {
		if (await this.#put("all", { unsubscribeAll: true })) toasts.show("No more email, except security notices. The Inbox still gets everything.");
	};

	#adopt(value: { events: NotificationPrefRow[]; digest: EmailDigest }) {
		this.events = value.events;
		this.digest = value.digest;
	}

	async #put(what: string, body: { set?: { event: NotificationEvent; channel: NotificationChannel; enabled: boolean }[]; digest?: EmailDigest; unsubscribeAll?: true }, undo?: () => void): Promise<boolean> {
		this.busy = what;
		try {
			this.#adopt(await unwrap(api.PUT("/v1/me/notification-prefs", { body })));
			return true;
		} catch (err) {
			undo?.();
			toasts.show(errorText(err), "error");
			return false;
		} finally {
			this.busy = null;
		}
	}
}

export const create = () => new NotificationsSystem();
