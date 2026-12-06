<script lang="ts">
	/**
	 * A phone's bar along the bottom of the screen: Home, Inbox, Everything, Chats and Search (⌘K), one tap from any
	 * page. A wider window has these at the top of the sidebar instead.
	 */
	import { Icon, type IconName } from "@yard/shared/ui";

	interface Props {
		/** The workspace's address, `/:org/w/:workspace`. */
		base: string;
		/** Where the person is: the layout's place (`home`, `inbox`, `files`, `search`…). */
		place: string | null;
		/** The inbox shows only conversations (`?filter=messages`), or one is open: Chats is the current tab. */
		chats: boolean;
		/** Unread messages, on Inbox. */
		unread?: number;
		onsearch: () => void;
	}

	let { base, place, chats, unread = 0, onsearch }: Props = $props();

	const tabs = $derived<{ id: string; label: string; icon: IconName; href: string; current: boolean; count?: number }[]>([
		{ id: "home", label: "Home", icon: "home", href: base, current: place === "home" },
		{ id: "inbox", label: "Inbox", icon: "inbox", href: `${base}/inbox`, current: place === "inbox" && !chats, count: unread },
		{ id: "everything", label: "Everything", icon: "folder", href: `${base}/everything`, current: place === "files" || place === "search" },
		{ id: "chats", label: "Chats", icon: "chat", href: `${base}/inbox?filter=messages`, current: place === "inbox" && chats },
	]);

	const TAB = "relative flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 border-none bg-transparent px-1 text-small no-underline";
</script>

<nav aria-label="Workspace" class="grid flex-none grid-cols-5 border-t border-line bg-bg-subtle pb-[var(--safe-bottom)]" data-phone-tabbar>
	{#each tabs as tab (tab.id)}
		<a href={tab.href} class={[TAB, tab.current ? "font-bold text-fg" : "font-medium text-fg-muted"]} aria-current={tab.current ? "page" : undefined} data-phone-tab={tab.id}>
			<span class="relative">
				<Icon name={tab.icon} size={20} />
				{#if tab.count}<span class="absolute -right-2.5 -top-1.5 min-w-4 rounded-full bg-accent px-1 text-center text-xs font-bold leading-4 text-accent-contrast" aria-hidden="true">{tab.count > 99 ? "99+" : tab.count}</span>{/if}
			</span>
			<span class="max-w-full truncate">{tab.label}</span>
			{#if tab.count}<span class="sr-only">, {tab.count} unread</span>{/if}
		</a>
	{/each}
	<button type="button" class={[TAB, "font-medium text-fg-muted"]} aria-haspopup="dialog" data-phone-tab="search" onclick={onsearch}>
		<Icon name="search" size={20} />
		<span class="max-w-full truncate">Search</span>
	</button>
</nav>
