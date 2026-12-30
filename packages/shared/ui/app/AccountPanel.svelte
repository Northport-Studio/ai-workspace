<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One row of the account panel, or one of the organisation card's links. */
	export interface AccountPanelLink {
		id: string;
		label: string;
		icon: IconName;
		/** Where it goes; without one `onselect` gets its id. */
		href?: string;
		/** Opens in a new tab, with an arrow out. */
		external?: boolean;
		/** A key that does the same: "?". */
		kbd?: string;
		/** A line before it. */
		divider?: boolean;
	}

	export type AccountTheme = "light" | "dark" | "system";
</script>

<script lang="ts">
	import Avatar from "../Avatar.svelte";
	import Popover from "../controls/Popover.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import Sheet from "./Sheet.svelte";

	interface Props {
		user: { id: string; name: string; email: string };
		/** The organisation you are in: its name and your role. */
		org?: { id: string; name: string; detail: string } | null;
		/** Where "Switch" goes, or what it opens. */
		onswitch?: () => void;
		/** The organisation card's links: Members, Runners, Settings. */
		orgLinks?: AccountPanelLink[];
		/** The rows under "You", then the rest (Docs, shortcuts, feedback). */
		links: AccountPanelLink[];
		theme: AccountTheme;
		ontheme: (theme: AccountTheme) => void;
		onselect: (id: string) => void;
		onsignout: () => void;
		phone?: boolean;
		/** The sidebar's account row: the person's name beside the avatar, the panel opening above it. */
		row?: boolean;
		open: boolean;
		ontoggle: (open: boolean) => void;
	}

	let { user, org = null, onswitch, orgLinks = [], links, theme, ontheme, onselect, onsignout, phone = false, row: asRow = false, open, ontoggle }: Props = $props();

	let trigger = $state<HTMLButtonElement | null>(null);
	let panel = $state<HTMLDivElement | null>(null);
	const THEMES: { id: AccountTheme; label: string }[] = [
		{ id: "light", label: "Light" },
		{ id: "dark", label: "Dark" },
		{ id: "system", label: "System" },
	];
	const split = $derived(links.findIndex((link) => link.divider));
	const youLinks = $derived(split === -1 ? links : links.slice(0, split));
	const moreLinks = $derived(split === -1 ? [] : links.slice(split));

	function close(focusTrigger = true) {
		ontoggle(false);
		if (focusTrigger && !phone) trigger?.focus();
	}

	function choose(link: AccountPanelLink) {
		close(false);
		if (link.id === "signout") onsignout();
		else if (!link.href) onselect(link.id);
	}

	/** Up and down move between the panel's links and buttons. */
	function keydown(event: KeyboardEvent) {
		if (!panel || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
		const stops = [...panel.querySelectorAll<HTMLElement>("a[href], button")];
		const at = stops.indexOf(document.activeElement as HTMLElement);
		event.preventDefault();
		stops[Math.min(stops.length - 1, Math.max(0, at + (event.key === "ArrowDown" ? 1 : -1)))]?.focus();
	}
</script>

{#snippet row(link: AccountPanelLink)}
	{@const klass = cx("flex items-center gap-2.5 rounded-(--r-2) border-none bg-transparent px-2.5 text-left text-(length:--text-md)/(--lh) text-fg no-underline hover:bg-(--hover)", phone ? "min-h-11" : "min-h-9 py-1.5")}
	{#snippet inner()}
		<Icon name={link.icon} size={16} class="flex-none text-(--text-2)" /><span class="min-w-0 flex-1 truncate">{link.label}</span>
		{#if link.external}<Icon name="external-link" size={14} class="flex-none text-(--text-2)" />{/if}
		{#if link.kbd && !phone}<kbd class="rounded-(--r-2) border border-line px-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">{link.kbd}</kbd>{/if}
	{/snippet}
	{#if link.href}
		<a href={link.href} class={klass} target={link.external ? "_blank" : undefined} rel={link.external ? "noopener noreferrer" : undefined} data-account-item={link.id} onclick={() => choose(link)}>{@render inner()}</a>
	{:else}
		<button type="button" class={klass} data-account-item={link.id} onclick={() => choose(link)}>{@render inner()}</button>
	{/if}
{/snippet}

{#snippet content()}
	<div class="flex items-center gap-3 p-4 pb-3" data-account-who>
		<Avatar name={user.name} seed={user.id} size={44} />
		<div class="min-w-0 flex-1">
			<p class="m-0 truncate font-semibold text-fg" title={user.name}>{user.name}</p>
			<p class="m-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)" title={user.email}>{user.email}</p>
		</div>
	</div>
	{#if org}
		<div class="mx-3 mb-2 flex flex-col gap-2 rounded-(--r-2) bg-bg-subtle p-3" data-account-org>
			<div class="flex items-center gap-2.5">
				<Avatar name={org.name} seed={org.id} size={32} square />
				<div class="min-w-0 flex-1">
					<p class="m-0 truncate font-medium text-fg">{org.name}</p>
					<p class="m-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{org.detail}</p>
				</div>
				{#if onswitch}<button type="button" class={cx("flex-none rounded-(--r-2) border-none bg-transparent px-1 text-(length:--text-sm)/(--lh) font-medium text-accent-text hover:underline", phone && "min-h-11")} onclick={() => (close(false), onswitch())}>Switch</button>{/if}
			</div>
			{#if orgLinks.length}
				<div class="grid grid-cols-2 gap-1">
					{#each orgLinks as link (link.id)}
						<a href={link.href} class={cx("flex items-center gap-2 rounded-(--r-2) bg-(--panel) px-2.5 text-(length:--text-sm)/(--lh) font-medium text-fg no-underline hover:bg-(--hover)", phone ? "h-11" : "h-9")} data-account-item={link.id} onclick={() => choose(link)}>
							<Icon name={link.icon} size={14} class="flex-none text-(--text-2)" /><span class="truncate">{link.label}</span>
						</a>
					{/each}
				</div>
			{/if}
		</div>
	{/if}
	<div class="flex flex-col px-1 pb-1">
		<p class="m-0 px-3 pb-1 pt-1 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">You</p>
		{#each youLinks as link (link.id)}{@render row(link)}{/each}
		<div class={cx("flex items-center gap-2.5 px-2.5", phone ? "min-h-11" : "min-h-9 py-1.5")} data-account-theme>
			<Icon name="sun" size={16} class="flex-none text-(--text-2)" /><span class="flex-1 text-(length:--text-md)/(--lh) text-fg" id="account-theme-label">Theme</span>
			<span class="flex rounded-(--r-2) border border-line p-0.5" role="radiogroup" aria-labelledby="account-theme-label">
				{#each THEMES as t (t.id)}
					<button
						type="button"
						role="radio"
						aria-checked={theme === t.id}
						class={cx("rounded-(--r-2) border-none px-2 text-(length:--text-sm)/(--lh)", phone ? "h-9" : "h-6", theme === t.id ? "bg-(--press) font-medium text-fg" : "bg-transparent text-(--text-2) hover:text-fg")}
						onclick={() => ontheme(t.id)}>{t.label}</button
					>
				{/each}
			</span>
		</div>
		{#each moreLinks as link (link.id)}
			{#if link.divider}<span class="mx-2 my-1 h-px bg-line" aria-hidden="true"></span>{/if}
			{@render row(link)}
		{/each}
		<span class="mx-2 my-1 h-px bg-line" aria-hidden="true"></span>
		{@render row({ id: "signout", label: "Sign out", icon: "log-out" })}
	</div>
{/snippet}

<button
	bind:this={trigger}
	type="button"
	aria-label="Account"
	aria-haspopup="dialog"
	aria-expanded={open}
	title={user.name}
	class={asRow ? cx("flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-(--r-2) border-none bg-transparent px-2 text-left text-(length:--text-sm)/(--lh) font-medium text-fg", phone && "h-11", open ? "bg-(--press)" : "hover:bg-(--hover)") : cx("relative flex flex-none items-center gap-2.5 rounded-full border-none transition-colors duration-150", phone ? "size-11 justify-center" : "h-10 py-1 pl-1 pr-2", open ? "bg-(--press)" : "bg-transparent hover:bg-(--hover)")}
	data-account-menu
	onclick={() => ontoggle(!open)}
>
	{#if asRow}
		<Avatar name={user.name} seed={user.id} size={24} />
		<span class="min-w-0 flex-1 truncate" data-account-name>{user.name}</span>
	{:else}
		<span class="relative flex">
			<Avatar name={user.name} seed={user.id} size={28} />
			{#if org}<span class="absolute -bottom-1.5 -right-2 flex rounded-(--r-2) border-2 border-bg"><Avatar name={org.name} seed={org.id} size={14} square letters={1} /></span>{/if}
		</span>
		{#if !phone}<Icon name="chevron-down" size={16} class="text-(--text-2)" />{/if}
	{/if}
</button>

{#if open && phone}
	<Sheet title="Account" onclose={() => close()} data={{ "data-account-panel": "" }}>
		<div bind:this={panel} class="flex min-h-0 flex-1 flex-col overflow-y-auto" role="presentation" onkeydown={keydown}>{@render content()}</div>
	</Sheet>
{:else if open}
	<Popover anchor={trigger} placement={asRow ? "top-start" : "bottom-end"} gap={8} width={360} padding={0} label="Account" onclose={() => close(false)}>
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div bind:this={panel} class="flex max-h-[calc(100dvh-72px)] flex-col overflow-y-auto" data-account-panel onkeydown={keydown}>
		{@render content()}
		</div>
	</Popover>
{/if}
