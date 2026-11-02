<script lang="ts">
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Icon, NotificationsPanel, Sheet, type NotificationFilter } from "@yard/shared/ui";
	import { portal } from "@yard/shared/ui/anchor.ts";
	import { floating } from "@yard/shared/ui/controls/floating.ts";
	import { accountUrl } from "#lib/account/tabs.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { safeNext } from "#lib/format/nav.ts";
	import { notifications } from "#lib/state/notifications.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { notificationRow } from "./top-bar.ts";

	let open = $state(false);
	let anchor = $state<HTMLElement | null>(null);
	/** Unread first while there is something unread; everything once it is all read. */
	let filter = $state<NotificationFilter>("unread");

	const userId = $derived(auth.user?.id ?? null);
	const rows = $derived(notifications.items.map((item) => notificationRow(item)));
	const count = $derived(notifications.unread > 99 ? "99+" : String(notifications.unread));

	// Listens for as long as the bell is on screen.
	$effect(() => {
		if (userId) return notifications.start(userId);
	});

	function toggle() {
		if (!open) filter = notifications.unread > 0 ? "unread" : "all";
		open = !open;
	}

	function select(id: string) {
		const item = notifications.items.find((entry) => entry.id === id);
		if (!item) return;
		open = false;
		void notifications.markRead(item.id);
		// Only paths inside the app are followed.
		const href = safeNext(item.href);
		if (href) void goto(href);
	}
</script>

<span bind:this={anchor} class="relative flex flex-none" data-notifications data-unread={notifications.unread}>
	<button
		type="button"
		class={["inline-grid flex-none place-items-center rounded-control border-none text-fg transition-colors duration-150 max-sm:size-11 sm:size-10", open ? "bg-surface-active" : "bg-transparent hover:bg-surface-hover"]}
		aria-label={notifications.unread ? `Notifications, ${notifications.unread} unread` : "Notifications"}
		aria-haspopup="dialog"
		aria-expanded={open}
		onclick={toggle}
	>
		<Icon name="bell" size={20} />
	</button>
	{#if notifications.unread > 0}
		<span class="pointer-events-none absolute -right-0.5 top-0.5 grid h-5 min-w-5 place-items-center rounded-full border-2 border-bg bg-accent px-1 text-small font-bold leading-none text-accent-contrast" data-unread-dot aria-hidden="true">{count}</span>
	{/if}
</span>

{#snippet panel(phone: boolean)}
	<NotificationsPanel
		items={rows}
		unread={notifications.unread}
		{filter}
		onfilter={(f) => (filter = f)}
		onselect={select}
		onmarkall={() => notifications.markAllRead()}
		onclear={() => notifications.clear()}
		settingsHref={accountUrl(page.url.href, "email")}
		loading={!notifications.loaded}
		error={notifications.error}
		{phone}
		onclose={() => (open = false)}
	/>
{/snippet}

{#if open && viewport.phone}
	<Sheet title="Notifications" bare onclose={() => (open = false)} data={{ "data-notifications-sheet": "" }}>
		{@render panel(true)}
	</Sheet>
{:else if open}
	<div
		use:portal
		use:floating={{ anchor, placement: viewport.width >= 640 && anchor?.closest("[data-sidebar]") ? "top-start" : "bottom-end", gap: 8, onoutside: () => (open = false), onescape: () => (open = false) }}
		role="dialog"
		aria-label="Notifications"
		tabindex="-1"
		class="z-[70] flex max-h-[min(640px,calc(100dvh-72px))] w-[440px] max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-panel border border-line bg-surface text-fg shadow-overlay"
	>
		{@render panel(false)}
	</div>
{/if}
