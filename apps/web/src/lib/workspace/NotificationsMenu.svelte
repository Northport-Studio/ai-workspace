<script lang="ts">
	import { goto } from "$app/navigation";
	import { Icon, IconButton, NotificationItem, Popover } from "@yard/shared/ui";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { safeNext } from "#lib/state/nav.ts";
	import { notifications, type NotificationDto } from "#lib/state/notifications.svelte.ts";
	import { relativeTime } from "./time.ts";

	let open = $state(false);
	let anchor = $state<HTMLElement | null>(null);

	const userId = $derived(auth.user?.id ?? null);

	// Listens for as long as the bell is on screen.
	$effect(() => {
		if (userId) return notifications.start(userId);
	});

	function select(item: NotificationDto) {
		open = false;
		void notifications.markRead(item.id);
		// Only paths inside the app are followed.
		const href = safeNext(item.href);
		if (href) void goto(href);
	}
</script>

<span bind:this={anchor} class="relative flex flex-none" data-notifications data-unread={notifications.unread}>
	<IconButton label={notifications.unread ? `Notifications · ${notifications.unread} unread` : "Notifications"} active={open} onclick={() => (open = !open)}>
		<Icon name="bell" size={15} />
	</IconButton>
	{#if notifications.unread > 0}
		<span class="pointer-events-none absolute right-[5px] top-[5px] h-[7px] w-[7px] rounded-full border border-header bg-accent" data-unread-dot></span>
	{/if}
</span>

{#if open}
	<Popover {anchor} placement="bottom-end" width={360} padding={8} maxHeight={420} label="Notifications" onclose={() => (open = false)}>
		<div class="flex items-center gap-[8px] px-[8px] pb-[8px] pt-[4px]">
			<span class="flex-1 font-mono text-[10px] font-medium text-fg-4">NOTIFICATIONS{notifications.unread ? ` · ${notifications.unread} UNREAD` : ""}</span>
			{#if notifications.unread > 0}
				<button type="button" class="border-none bg-transparent p-0 text-[11.5px] text-accent-link hover:text-accent-link-hover" onclick={() => notifications.markAllRead()}>Mark all as read</button>
			{/if}
			{#if notifications.items.length > 0}
				<button type="button" class="border-none bg-transparent p-0 text-[11.5px] text-fg-4 hover:text-fg" title="Remove every notification" data-notifications-clear onclick={() => notifications.clear()}>Clear</button>
			{/if}
		</div>
		{#if notifications.items.length > 0}
			<ul class="m-0 flex list-none flex-col gap-[2px] p-0">
				{#each notifications.items as item (item.id)}
					<li data-notification={item.kind}>
						<NotificationItem kind={item.kind} unread={!item.readAt} text={item.body ? `${item.title} · ${item.body.split("\n")[0]}` : item.title} when={relativeTime(item.createdAt)} onselect={() => select(item)} />
					</li>
				{/each}
			</ul>
		{:else if notifications.error}
			<p class="m-0 px-[8px] pb-[10px] pt-[4px] text-[12.5px] leading-[1.5] text-red-text">{notifications.error}</p>
		{:else if !notifications.loaded}
			<p class="m-0 px-[8px] pb-[10px] pt-[4px] text-[12.5px] text-fg-4">Loading…</p>
		{:else}
			<p class="m-0 px-[8px] pb-[10px] pt-[4px] text-[12.5px] leading-[1.5] text-fg-4" data-notifications-empty>Nothing yet. You are told here when an agent finishes, needs your input, or stops with an error.</p>
		{/if}
	</Popover>
{/if}
