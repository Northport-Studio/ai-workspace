<script lang="ts">
	/**
	 * A phone's bar along the bottom of the screen: Home, Everything, Running and Ask AI, one tap from any page. A wider
	 * window has these in the sidebar instead. Inbox is reached from Home, search from Everything.
	 */
	import { Icon, type IconName } from "@yard/shared/ui";
	import type { ShellParts } from "@yard/shared/mod";

	interface Props {
		/** The workspace's address, `/:org/w/:workspace`. */
		base: string;
		/** Where the person is: the layout's place (`home`, `files`, `running`…). */
		place: string | null;
		/** The person's chat is on screen (`inbox?filter=messages`, or one conversation open): Ask AI is the current tab. */
		chats: boolean;
		/** What runs now, on Running. */
		running?: number;
		/** No longer drawn on the bar (the prototype's bar has no Inbox or Search); kept so callers need not change at once. */
		unread?: number;
		onsearch?: () => void;
		/** The frame's parts that show (the whole app as mods): Everything's and Running's tabs go with their mods. */
		parts?: Pick<ShellParts, "everything" | "running">;
	}

	let { base, place, chats, running = 0, parts = { everything: true, running: true } }: Props = $props();

	type Tab = { id: string; label: string; icon: IconName; href: string; current: boolean; count?: number };
	const tabs = $derived<Tab[]>(([
		{ id: "home", label: "Home", icon: "home", href: base, current: place === "home" },
		{ id: "everything", label: "Everything", icon: "folder", href: `${base}/everything`, current: place === "files" || place === "search" },
		{ id: "running", label: "Running", icon: "play", href: `${base}/running`, current: place === "running", count: running },
		{ id: "ask", label: "Ask AI", icon: "chat", href: `${base}/inbox?filter=messages`, current: place === "inbox" && chats },
	] satisfies Tab[]).filter((tab) => (tab.id === "everything" ? parts.everything : tab.id === "running" ? parts.running : true)));

	const TAB = "relative flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 border-none bg-transparent px-1 text-small no-underline";
</script>

<nav aria-label="Workspace" class="grid flex-none auto-cols-fr grid-flow-col border-t border-line bg-bg-subtle pb-[var(--safe-bottom)]" data-phone-tabbar>
	{#each tabs as tab (tab.id)}
		<a href={tab.href} class={[TAB, tab.current ? "font-bold text-fg" : "font-medium text-fg-muted"]} aria-current={tab.current ? "page" : undefined} data-phone-tab={tab.id}>
			<span class="relative">
				<Icon name={tab.icon} size={20} />
				{#if tab.count}<span class="absolute -right-2.5 -top-1.5 min-w-4 rounded-full bg-accent px-1 text-center text-xs font-bold leading-4 text-accent-contrast" aria-hidden="true">{tab.count > 99 ? "99+" : tab.count}</span>{/if}
			</span>
			<span class="max-w-full truncate">{tab.label}</span>
			{#if tab.count}<span class="sr-only">, {tab.count} running</span>{/if}
		</a>
	{/each}
</nav>
