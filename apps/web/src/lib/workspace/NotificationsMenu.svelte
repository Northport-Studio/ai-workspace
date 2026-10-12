<script lang="ts">
	import { goto } from "$app/navigation";
	import { Icon, IconButton, NotificationItem, Popover } from "@yard/shared/ui";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { safeNext } from "#lib/state/nav.ts";
	import { notifications, type NotificationDto } from "#lib/state/notifications.svelte.ts";
	import { relativeTime } from "./time.ts";

	interface Props {
		/** `icon` in the top bar; `menu`, a row of the phone's Menu panel. */
		variant?: "icon" | "menu";
	}

	let { variant = "icon" }: Props = $props();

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

{#if variant === "menu"}
	<button bind:this={anchor} type="button" class={["flex min-h-11 w-full items-center gap-2 rounded-control border-none px-3 text-left text-body text-fg", open ? "bg-surface-active" : "bg-transparent hover:bg-surface-hover"]} aria-expanded={open} data-notifications="menu" data-unread={notifications.unread} onclick={() => (open = !open)}>
		<Icon name="bell" size={16} class="text-fg-muted" /><span class="flex-1">Notifications</span>
		{#if notifications.unread > 0}<span class="flex items-center gap-1.5 text-small text-fg-muted"><span class="size-2 rounded-full bg-accent-text" aria-hidden="true"></span>{notifications.unread} unread</span>{/if}
	</button>
{:else}
<span bind:this={anchor} class="relative flex flex-none" data-notifications data-unread={notifications.unread}>
	<IconButton label={notifications.unread ? `Notifications, ${notifications.unread} unread` : "Notifications"} active={open} onclick={() => (open = !open)}>
		<Icon name="bell" size={20} />
	</IconButton>
	{#if notifications.unread > 0}
		<span class="pointer-events-none absolute right-[5px] top-[5px] h-[7px] w-[7px] rounded-full border border-bg bg-accent" data-unread-dot></span>
	{/if}
</span>
{/if}

{#if open}
	<Popover {anchor} placement={variant === "menu" ? "bottom-start" : "bottom-end"} width={360} padding={8} maxHeight={420} label="Notifications" onclose={() => (open = false)}>
		<div class="flex items-center gap-[8px] px-[8px] pb-[8px] pt-[4px]">
			<span class="flex-1 text-small font-medium text-fg-muted">Notifications{notifications.unread ? ` (${notifications.unread} unread)` : ""}</span>
			{#if notifications.unread > 0}
				<button type="button" class="min-h-6 border-none bg-transparent p-0 text-small text-accent-text hover:text-accent-hover" onclick={() => notifications.markAllRead()}>Mark all as read</button>
			{/if}
			{#if notifications.items.length > 0}
				<button type="button" class="min-h-6 border-none bg-transparent p-0 text-small text-fg-muted hover:text-fg" title="Remove every notification" data-notifications-clear onclick={() => notifications.clear()}>Clear</button>
			{/if}
		</div>
		{#if notifications.items.length > 0}
			<ul class="m-0 flex list-none flex-col gap-[2px] p-0">
				{#each notifications.items as item (item.id)}
					<li data-notification={item.kind}>
						<NotificationItem kind={item.kind} unread={!item.readAt} text={item.body ? `${item.title}: ${item.body.split("\n")[0]}` : item.title} when={relativeTime(item.createdAt)} onselect={() => select(item)} />
					</li>
				{/each}
			</ul>
		{:else if notifications.error}
			<p class="m-0 px-[8px] pb-[10px] pt-[4px] text-small text-danger-text">{notifications.error}</p>
		{:else if !notifications.loaded}
			<p class="m-0 px-[8px] pb-[10px] pt-[4px] text-small text-fg-muted">Loading…</p>
		{:else}
			<p class="m-0 px-[8px] pb-[10px] pt-[4px] text-small text-fg-muted" data-notifications-empty>Nothing yet. You are told here when an agent finishes, needs your input, or stops with an error.</p>
		{/if}
	</Popover>
{/if}
