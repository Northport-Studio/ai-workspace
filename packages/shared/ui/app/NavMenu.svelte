<script lang="ts" module>
	import type { StatusTone } from "../Status.svelte";
	import type { IconName } from "../icons.ts";

	export interface NavMenuItem {
		id: string;
		name: string;
		href?: string;
		/** One line of detail: a workspace's projects and repository, a project's next step, a runner's load. */
		detail?: string;
		/** A second quiet line (a branch and pull request, an author and time). Mono when `mono`. */
		meta?: string;
		mono?: boolean;
		status?: { label: string; tone: StatusTone };
		/** A lock on a private board, an icon for a file. */
		icon?: IconName;
		/** The item is where you are: a darker fill and "Open". */
		current?: boolean;
	}

	export interface NavMenuGroup {
		/** A plain heading ("Needs you", "Running"); none for a single list. */
		heading?: string;
		items: NavMenuItem[];
	}

	export interface NavMenuAction {
		id: string;
		label: string;
		href?: string;
		icon?: IconName;
		/** A shorter label where room is tight (a phone's sheet footer): "Settings". */
		short?: string;
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import { tick } from "svelte";
	import { portal } from "../anchor.ts";
	import { floating } from "../controls/floating.ts";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";
	import Status from "../Status.svelte";

	interface Props {
		/** The trigger's text: "Projects", "Northport", "All workspaces". */
		label: string;
		/** A count after the label ("Runners 2"); `countLabel` says what it counts, for the accessible name. */
		count?: number;
		countLabel?: string;
		/** The trigger is the level you are on: an olive underline (lichen on stone) and `aria-current`. */
		current?: boolean;
		/** `switcher` for the organisation and workspace switchers at the left; `menu` for the level's menus. */
		kind?: "switcher" | "menu";
		/** A logo or tile before the label (switchers). */
		lead?: Snippet;
		open: boolean;
		ontoggle: (open: boolean) => void;
		/** One sentence on what the menu is for, in the side column. */
		description?: string;
		groups: NavMenuGroup[];
		actions?: NavMenuAction[];
		/** "Find a project", "Find a workspace". */
		searchLabel?: string;
		query: string;
		onquery: (query: string) => void;
		onselect?: (item: NavMenuItem) => void;
		onaction?: (action: NavMenuAction) => void;
		loading?: boolean;
		/** What the menu says when nothing matches or there is nothing yet. */
		empty?: string;
		class?: string;
		/** A data attribute value to find the menu by (`data-nav-menu`). */
		id: string;
	}

	let {
		label,
		count,
		countLabel,
		current = false,
		kind = "menu",
		lead,
		open,
		ontoggle,
		description,
		groups,
		actions = [],
		searchLabel = "Search",
		query,
		onquery,
		onselect,
		onaction,
		loading = false,
		empty = "Nothing here yet.",
		class: klass = "",
		id,
	}: Props = $props();

	const uid = $props.id();
	let trigger = $state<HTMLButtonElement | null>(null);
	let panel = $state<HTMLDivElement | null>(null);
	let search = $state<HTMLInputElement | null>(null);

	const shown = $derived(groups.filter((group) => group.items.length > 0));
	const total = $derived(shown.reduce((n, group) => n + group.items.length, 0));

	$effect(() => {
		if (!open) return;
		void tick().then(() => search?.focus());
	});

	function close(focusTrigger = true) {
		ontoggle(false);
		if (focusTrigger) trigger?.focus();
	}

	/** Arrow keys move between the cards and actions; the search field is the top of the list. */
	function keydown(event: KeyboardEvent) {
		if (!panel) return;
		const stops = [...panel.querySelectorAll<HTMLElement>("[data-nav-stop]")];
		const at = stops.indexOf(document.activeElement as HTMLElement);
		const step = (delta: number) => {
			event.preventDefault();
			const next = at === -1 ? (delta > 0 ? 0 : stops.length - 1) : Math.min(stops.length - 1, Math.max(0, at + delta));
			stops[next]?.focus();
		};
		if (event.key === "ArrowDown") step(1);
		else if (event.key === "ArrowUp") step(-1);
		else if (event.key === "Home" && at > 0) step(-at);
		else if (event.key === "End" && at > -1) step(stops.length - 1 - at);
		else if (event.key === "/" && document.activeElement !== search) {
			event.preventDefault();
			search?.focus();
		}
	}

	function select(item: NavMenuItem) {
		onselect?.(item);
		close(false);
	}

	function act(action: NavMenuAction) {
		onaction?.(action);
		close(false);
	}
</script>

<button
	bind:this={trigger}
	type="button"
	class={cx(
		"relative inline-flex h-10 min-w-0 items-center gap-2 rounded-control px-2.5 text-body transition-colors duration-150 max-sm:h-11",
		open ? "bg-surface-active text-fg" : "text-fg hover:bg-surface-hover",
		// A switcher's name truncates where the bar is narrow, rather than running over what follows.
		kind === "switcher" ? "flex-initial font-medium" : "flex-none",
		current && "after:absolute after:inset-x-2.5 after:-bottom-2 after:h-0.5 after:bg-accent-text",
		klass,
	)}
	aria-haspopup="true"
	aria-expanded={open}
	aria-controls={open ? `${uid}-panel` : undefined}
	aria-current={current ? "page" : undefined}
	aria-label={count !== undefined && countLabel ? `${label}, ${count} ${countLabel}` : undefined}
	data-nav-menu={id}
	onclick={() => ontoggle(!open)}
>
	{@render lead?.()}
	<span class="truncate">{label}</span>
	{#if count !== undefined}<span class="flex-none rounded-control bg-surface-hover px-1.5 text-small text-fg-muted" aria-hidden={countLabel ? "true" : undefined}>{count}</span>{/if}
	<Icon name="chevron-down" size={16} class="flex-none text-fg-muted" />
</button>

{#if open}
	<div
		bind:this={panel}
		use:portal
		use:floating={{ anchor: trigger, placement: "bottom-start", gap: 8, onoutside: () => close(false), onescape: () => close() }}
		id="{uid}-panel"
		role="dialog"
		aria-label={label}
		tabindex="-1"
		class="z-[70] flex max-h-[min(560px,calc(100dvh-80px))] w-[min(720px,calc(100vw-16px))] overflow-hidden rounded-panel border border-line bg-surface text-fg shadow-overlay max-sm:flex-col"
		data-nav-panel={id}
		onkeydown={keydown}
	>
		<div class="flex min-h-0 min-w-0 flex-1 flex-col">
			<div class="p-3 pb-2">
				<label data-field="box" class="flex h-10 items-center gap-2 rounded-control border border-gray-9 bg-surface px-3">
					<Icon name="search" size={16} class="flex-none text-fg-muted" />
					<span class="sr-only">{searchLabel}</span>
					<input
						bind:this={search}
						type="search"
						class="min-w-0 flex-1 border-none bg-transparent text-body text-fg outline-none! placeholder:text-fg-muted"
						placeholder={searchLabel}
						value={query}
						oninput={(e) => onquery(e.currentTarget.value)}
						data-nav-stop
					/>
					<kbd class="flex-none rounded-control border border-line-strong px-1.5 text-small text-fg-muted" aria-hidden="true">/</kbd>
				</label>
			</div>
			<div class="min-h-0 flex-1 overflow-y-auto px-3 pb-3" aria-busy={loading || undefined}>
				{#if loading && total === 0}
					<div class="flex items-center gap-2 px-2 py-4 text-small text-fg-muted"><Spinner size={14} />Loading</div>
				{:else if total === 0}
					<p class="m-0 px-2 py-4 text-small text-fg-muted" data-nav-empty>{empty}</p>
				{:else}
					{#each shown as group, g (group.heading ?? g)}
						<section class="flex flex-col gap-1 pt-2 first:pt-0">
							{#if group.heading}<h3 class="m-0 px-2 pb-1 text-small font-medium text-fg-muted" id="{uid}-g{g}">{group.heading}</h3>{/if}
							<ul class="m-0 grid list-none grid-cols-1 gap-1 p-0 min-[560px]:grid-cols-2" aria-labelledby={group.heading ? `${uid}-g${g}` : undefined}>
								{#each group.items as item (item.id)}
									<li class="min-w-0">
										{#snippet card()}
											<span class="flex min-w-0 items-center gap-2">
												{#if item.icon}<Icon name={item.icon} size={16} class="flex-none text-fg-muted" />{/if}
												<span class="min-w-0 flex-1 truncate font-medium">{item.name}</span>
												{#if item.status}<Status label={item.status.label} tone={item.status.tone} />{/if}
												{#if item.current}<span class="flex-none text-small font-medium text-fg">Open</span>{/if}
											</span>
											{#if item.detail}<span class="min-w-0 truncate text-small text-fg-muted">{item.detail}</span>{/if}
											{#if item.meta}<span class={cx("min-w-0 truncate text-small text-fg-muted", item.mono && "font-mono")}>{item.meta}</span>{/if}
										{/snippet}
										{#if item.href}
											<a
												href={item.href}
												class={cx(
													"flex min-h-14 min-w-0 flex-col justify-center gap-0.5 rounded-control px-3 py-2 text-body text-fg no-underline transition-colors duration-150",
													item.current ? "bg-surface-active" : "bg-bg-subtle hover:bg-surface-hover",
												)}
												aria-current={item.current ? "page" : undefined}
												data-nav-stop
												data-nav-item={item.id}
												onclick={() => select(item)}>{@render card()}</a
											>
										{:else}
											<button
												type="button"
												class={cx(
													"flex min-h-14 w-full min-w-0 flex-col justify-center gap-0.5 rounded-control border-none px-3 py-2 text-left text-body text-fg transition-colors duration-150",
													item.current ? "bg-surface-active" : "bg-bg-subtle hover:bg-surface-hover",
												)}
												aria-current={item.current ? "true" : undefined}
												data-nav-stop
												data-nav-item={item.id}
												onclick={() => select(item)}>{@render card()}</button
											>
										{/if}
									</li>
								{/each}
							</ul>
						</section>
					{/each}
				{/if}
			</div>
		</div>
		{#if actions.length || description}
			<div class="flex w-full flex-none flex-col gap-1 bg-bg-subtle p-3 sm:w-[220px]">
				{#each actions as action (action.id)}
					{#if action.href}
						<a href={action.href} class="flex h-10 items-center gap-2 rounded-control px-2.5 text-body text-fg no-underline transition-colors duration-150 hover:bg-surface-hover max-sm:h-11" data-nav-stop data-nav-action={action.id} onclick={() => act(action)}>
							{#if action.icon}<Icon name={action.icon} size={16} class="flex-none text-fg-muted" />{/if}{action.label}
						</a>
					{:else}
						<button type="button" class="flex h-10 items-center gap-2 rounded-control border-none bg-transparent px-2.5 text-left text-body text-fg transition-colors duration-150 hover:bg-surface-hover max-sm:h-11" data-nav-stop data-nav-action={action.id} onclick={() => act(action)}>
							{#if action.icon}<Icon name={action.icon} size={16} class="flex-none text-fg-muted" />{/if}{action.label}
						</button>
					{/if}
				{/each}
				{#if description}<p class="m-0 mt-auto px-2.5 pt-3 text-small text-fg-muted">{description}</p>{/if}
			</div>
		{/if}
	</div>
{/if}
