<script lang="ts">
	import { Icon, NotificationsPanel, Sheet } from "@yard/shared/ui";
	import { portal } from "@yard/shared/ui/anchor.ts";
	import { floating } from "@yard/shared/ui/controls/floating.ts";
	import { notificationsMenu } from "./notifications-menu.svelte.ts";

	const menu = notificationsMenu();
	let anchor = $state<HTMLElement | null>(null);
</script>

<span bind:this={anchor} class="relative flex flex-none" data-notifications data-unread={menu.unread}>
	<button
		type="button"
		class={["inline-grid flex-none place-items-center rounded-control border-none text-fg transition-colors duration-150 max-sm:size-11 sm:size-10", menu.open ? "bg-surface-active" : "bg-transparent hover:bg-surface-hover"]}
		aria-label={menu.unread ? `Notifications, ${menu.unread} unread` : "Notifications"}
		aria-haspopup="dialog"
		aria-expanded={menu.open}
		onclick={() => menu.toggle()}
	>
		<Icon name="bell" size={20} />
	</button>
	{#if menu.unread > 0}
		<span class="pointer-events-none absolute -right-0.5 top-0.5 grid h-5 min-w-5 place-items-center rounded-full border-2 border-bg bg-accent px-1 text-small font-bold leading-none text-accent-contrast" data-unread-dot aria-hidden="true">{menu.count}</span>
	{/if}
</span>

{#snippet panel(phone: boolean)}
	<NotificationsPanel
		items={menu.rows}
		unread={menu.unread}
		filter={menu.filter}
		onfilter={(f) => (menu.filter = f)}
		onselect={(id) => menu.select(id)}
		onmarkall={() => menu.markAllRead()}
		onclear={() => menu.clear()}
		settingsHref={menu.settingsHref}
		loading={!menu.loaded}
		error={menu.error}
		{phone}
		onclose={() => (menu.open = false)}
	/>
{/snippet}

{#if menu.open && menu.phone}
	<Sheet title="Notifications" bare onclose={() => (menu.open = false)} data={{ "data-notifications-sheet": "" }}>
		{@render panel(true)}
	</Sheet>
{:else if menu.open}
	<div
		use:portal
		use:floating={{ anchor, placement: menu.width >= 640 && anchor?.closest("[data-sidebar]") ? "top-start" : "bottom-end", gap: 8, onoutside: () => (menu.open = false), onescape: () => (menu.open = false) }}
		role="dialog"
		aria-label="Notifications"
		tabindex="-1"
		class="z-[70] flex max-h-[min(640px,calc(100dvh-72px))] w-[440px] max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-panel border border-line bg-surface text-fg shadow-overlay"
	>
		{@render panel(false)}
	</div>
{/if}
