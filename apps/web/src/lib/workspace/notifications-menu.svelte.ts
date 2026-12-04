/** The bell's system: what the panel lists, and listening for as long as the bell is on screen. Call while the component starts. */
import { goto } from "$app/navigation";
import { page } from "$app/state";
import type { NotificationFilter } from "@yard/shared/ui";
import { accountUrl } from "#lib/account/tabs.ts";
import { safeNext } from "#lib/format/nav.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import { notifications } from "#lib/state/notifications.svelte.ts";
import { viewport } from "#lib/state/viewport.svelte.ts";
import { notificationRow } from "./top-bar.ts";

export function notificationsMenu() {
	let open = $state(false);
	/** Unread first while there is something unread; everything once it is all read. */
	let filter = $state<NotificationFilter>("unread");

	const userId = $derived(auth.user?.id ?? null);
	const rows = $derived(notifications.items.map((item) => notificationRow(item)));
	const count = $derived(notifications.unread > 99 ? "99+" : String(notifications.unread));

	// Listens for as long as the bell is on screen.
	$effect(() => {
		if (userId) return notifications.start(userId);
	});

	// What the person has open is seen: notifications about it are read, and new ones about it arrive read.
	const here = $derived(page.url.pathname);
	$effect(() => {
		const path = here;
		const look = () => notifications.viewing(document.visibilityState === "visible" ? path : null);
		look();
		document.addEventListener("visibilitychange", look);
		return () => document.removeEventListener("visibilitychange", look);
	});

	return {
		get open() { return open; },
		set open(value) { open = value; },
		get filter() { return filter; },
		set filter(value) { filter = value; },
		get rows() { return rows; },
		get count() { return count; },
		get unread() { return notifications.unread; },
		get loaded() { return notifications.loaded; },
		get error() { return notifications.error; },
		get phone() { return viewport.phone; },
		get width() { return viewport.width; },
		get settingsHref() { return accountUrl(page.url.href, "email"); },
		markAllRead: () => notifications.markAllRead(),
		clear: () => notifications.clear(),
		toggle() {
			if (!open) filter = notifications.unread > 0 ? "unread" : "all";
			open = !open;
		},
		select(id: string) {
			const item = notifications.items.find((entry) => entry.id === id);
			if (!item) return;
			open = false;
			void notifications.markRead(item.id);
			// Only paths inside the app are followed.
			const href = safeNext(item.href);
			if (href) void goto(href);
		},
	};
}
