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

	/** A "Just for fun" theme the panel offers in its submenu. */
	export interface AccountFunTheme {
		id: string;
		label: string;
		/** Ground, surface, accent. */
		swatch: readonly string[];
	}
</script>

<script lang="ts">
	import { portal } from "../anchor.ts";
	import Avatar from "../Avatar.svelte";
	import { floating } from "../controls/floating.ts";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import Sheet from "./Sheet.svelte";

	interface Props {
		user: { id: string; name: string; email: string };
		/** The organisation you are in: its name, your role and plan, its seats. */
		org?: { id: string; name: string; detail: string; seats?: { used: number; included: number | null } } | null;
		/** Where "Switch" goes, or what it opens. */
		onswitch?: () => void;
		/** The organisation card's links: Members, Runners, Billing, Settings. */
		orgLinks?: AccountPanelLink[];
		/** The rows under "You", then the rest (Docs, shortcuts, feedback). */
		links: AccountPanelLink[];
		/** `null` while a "Just for fun" theme is chosen: none of the three is current. */
		theme: AccountTheme | null;
		ontheme: (theme: AccountTheme) => void;
		/** The "Just for fun" themes, in a submenu under Theme; none, no submenu. */
		funThemes?: readonly AccountFunTheme[];
		/** The one chosen, or null. */
		funTheme?: string | null;
		/** A theme's id, or null to go back to the ordinary themes. */
		onfuntheme?: (id: string | null) => void;
		onselect: (id: string) => void;
		onsignout: () => void;
		phone?: boolean;
		open: boolean;
		ontoggle: (open: boolean) => void;
	}

	let { user, org = null, onswitch, orgLinks = [], links, theme, ontheme, funThemes = [], funTheme = null, onfuntheme, onselect, onsignout, phone = false, open, ontoggle }: Props = $props();

	let trigger = $state<HTMLButtonElement | null>(null);
	let panel = $state<HTMLDivElement | null>(null);
	const THEMES: { id: AccountTheme; label: string }[] = [
		{ id: "light", label: "Light" },
		{ id: "dark", label: "Dark" },
		{ id: "system", label: "System" },
	];
	/** The "Just for fun" submenu is unfolded; it opens unfolded while one of its themes is chosen. */
	let funOpen = $state(false);
	$effect(() => {
		if (open) funOpen = funTheme !== null;
	});
	const funLabel = $derived(funThemes.find((t) => t.id === funTheme)?.label ?? "None");
	const seatShare = $derived(org?.seats?.included ? Math.min(100, Math.round((org.seats.used / org.seats.included) * 100)) : null);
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
	{@const klass = cx("flex items-center gap-2.5 rounded-control border-none bg-transparent px-2.5 text-left text-body text-fg no-underline hover:bg-surface-hover", phone ? "min-h-11" : "min-h-9 py-1.5")}
	{#snippet inner()}
		<Icon name={link.icon} size={16} class="flex-none text-fg-muted" /><span class="min-w-0 flex-1 truncate">{link.label}</span>
		{#if link.external}<Icon name="external" size={14} class="flex-none text-fg-muted" />{/if}
		{#if link.kbd && !phone}<kbd class="rounded-control border border-line px-1.5 text-small text-fg-muted">{link.kbd}</kbd>{/if}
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
			<p class="m-0 truncate text-small text-fg-muted" title={user.email}>{user.email}</p>
		</div>
	</div>
	{#if org}
		<div class="mx-3 mb-2 flex flex-col gap-2 rounded-control bg-bg-subtle p-3" data-account-org>
			<div class="flex items-center gap-2.5">
				<Avatar name={org.name} seed={org.id} size={32} square />
				<div class="min-w-0 flex-1">
					<p class="m-0 truncate font-medium text-fg">{org.name}</p>
					<p class="m-0 truncate text-small text-fg-muted">{org.detail}</p>
				</div>
				{#if onswitch}<button type="button" class={cx("flex-none rounded-control border-none bg-transparent px-1 text-small font-medium text-accent-text hover:underline", phone && "min-h-11")} onclick={() => (close(false), onswitch())}>Switch</button>{/if}
			</div>
			{#if org.seats && seatShare !== null}
				<div class="flex flex-col gap-1">
					<div class="flex justify-between text-small"><span class="text-fg-muted">Seats</span><span class="text-fg">{org.seats.used} of {org.seats.included}</span></div>
					<div class="h-1.5 overflow-hidden rounded-full bg-gray-4" role="meter" aria-label="Seats used" aria-valuemin={0} aria-valuemax={org.seats.included ?? 0} aria-valuenow={org.seats.used}><div class="h-full rounded-full bg-accent-text" style="width:{seatShare}%"></div></div>
				</div>
			{/if}
			{#if orgLinks.length}
				<div class="grid grid-cols-2 gap-1">
					{#each orgLinks as link (link.id)}
						<a href={link.href} class={cx("flex items-center gap-2 rounded-control bg-surface px-2.5 text-small font-medium text-fg no-underline hover:bg-surface-hover", phone ? "h-11" : "h-9")} data-account-item={link.id} onclick={() => choose(link)}>
							<Icon name={link.icon} size={14} class="flex-none text-fg-muted" /><span class="truncate">{link.label}</span>
						</a>
					{/each}
				</div>
			{/if}
		</div>
	{/if}
	<div class="flex flex-col px-1 pb-1">
		<p class="m-0 px-3 pb-1 pt-1 text-small font-medium text-fg-muted">You</p>
		{#each youLinks as link (link.id)}{@render row(link)}{/each}
		<div class={cx("flex items-center gap-2.5 px-2.5", phone ? "min-h-11" : "min-h-9 py-1.5")} data-account-theme>
			<Icon name="sun" size={16} class="flex-none text-fg-muted" /><span class="flex-1 text-body text-fg" id="account-theme-label">Theme</span>
			<span class="flex rounded-control border border-line p-0.5" role="radiogroup" aria-labelledby="account-theme-label">
				{#each THEMES as t (t.id)}
					<button
						type="button"
						role="radio"
						aria-checked={theme === t.id}
						class={cx("rounded-control border-none px-2 text-small", phone ? "h-9" : "h-6", theme === t.id ? "bg-surface-active font-medium text-fg" : "bg-transparent text-fg-muted hover:text-fg")}
						onclick={() => ontheme(t.id)}>{t.label}</button
					>
				{/each}
			</span>
		</div>
		{#if funThemes.length && onfuntheme}
			<button
				type="button"
				class={cx("flex items-center gap-2.5 rounded-control border-none bg-transparent px-2.5 text-left text-body text-fg hover:bg-surface-hover", phone ? "min-h-11" : "min-h-9 py-1.5")}
				aria-expanded={funOpen}
				aria-controls="account-fun-themes"
				data-account-item="fun-themes"
				onclick={() => (funOpen = !funOpen)}
			>
				<Icon name="palette" size={16} class="flex-none text-fg-muted" /><span class="min-w-0 flex-1 truncate">Just for fun</span>
				<span class="min-w-0 truncate text-small text-fg-muted">{funLabel}</span>
				<Icon name={funOpen ? "chevron-down" : "chevron-right"} size={14} class="flex-none text-fg-muted" />
			</button>
			{#if funOpen}
				<div id="account-fun-themes" class="ml-[30px] flex flex-col border-l border-line pl-1" role="radiogroup" aria-label="Just for fun themes" data-account-fun-themes>
					{#each [{ id: null, label: "None", swatch: [] }, ...funThemes] as t (t.id ?? "none")}
						<button
							type="button"
							role="radio"
							aria-checked={funTheme === t.id}
							class={cx("flex items-center gap-2.5 rounded-control border-none px-2.5 text-left text-body text-fg", phone ? "min-h-11" : "min-h-8 py-1", funTheme === t.id ? "bg-surface-active" : "bg-transparent hover:bg-surface-hover")}
							data-fun-theme={t.id ?? "none"}
							onclick={() => onfuntheme(t.id)}
						>
							<span class="flex w-9 flex-none overflow-hidden rounded-control border border-line-strong" aria-hidden="true">
								{#each t.swatch as colour, i (i)}<span class="h-3 flex-1" style:background={colour}></span>{:else}<span class="h-3 flex-1 bg-bg"></span>{/each}
							</span>
							<span class="min-w-0 flex-1 truncate">{t.label}</span>
							{#if funTheme === t.id}<Icon name="check" size={14} class="flex-none text-accent-text" />{/if}
						</button>
					{/each}
				</div>
			{/if}
		{/if}
		{#each moreLinks as link (link.id)}
			{#if link.divider}<span class="mx-2 my-1 h-px bg-line" aria-hidden="true"></span>{/if}
			{@render row(link)}
		{/each}
		<span class="mx-2 my-1 h-px bg-line" aria-hidden="true"></span>
		{@render row({ id: "signout", label: "Sign out", icon: "logout" })}
	</div>
{/snippet}

<button
	bind:this={trigger}
	type="button"
	aria-label="Account"
	aria-haspopup="dialog"
	aria-expanded={open}
	title={user.name}
	class={cx("relative flex flex-none items-center gap-2.5 rounded-full border-none transition-colors duration-150", phone ? "size-11 justify-center" : "h-10 py-1 pl-1 pr-2", open ? "bg-surface-active" : "bg-transparent hover:bg-surface-hover")}
	data-account-menu
	onclick={() => ontoggle(!open)}
>
	<span class="relative flex">
		<Avatar name={user.name} seed={user.id} size={28} />
		{#if org}<span class="absolute -bottom-1.5 -right-2 flex rounded-control border-2 border-bg"><Avatar name={org.name} seed={org.id} size={14} square letters={1} /></span>{/if}
	</span>
	{#if !phone}<Icon name="chevron-down" size={16} class="text-fg-muted" />{/if}
</button>

{#if open && phone}
	<Sheet title="Account" onclose={() => close()} data={{ "data-account-panel": "" }}>
		<div bind:this={panel} class="flex min-h-0 flex-1 flex-col overflow-y-auto" role="presentation" onkeydown={keydown}>{@render content()}</div>
	</Sheet>
{:else if open}
	<div
		bind:this={panel}
		use:portal
		use:floating={{ anchor: trigger, placement: "bottom-end", gap: 8, onoutside: () => close(false), onescape: () => close() }}
		role="dialog"
		aria-label="Account"
		tabindex="-1"
		class="z-[70] flex max-h-[calc(100dvh-72px)] w-[360px] max-w-[calc(100vw-16px)] flex-col overflow-y-auto rounded-panel border border-line bg-surface text-fg shadow-overlay"
		data-account-panel
		onkeydown={keydown}
	>
		{@render content()}
	</div>
{/if}
