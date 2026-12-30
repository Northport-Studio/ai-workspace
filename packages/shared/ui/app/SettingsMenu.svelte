<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One setting of a scope: a tab or section of its settings dialog, opened over the page on screen. */
	export interface SettingsEntry {
		id: string;
		label: string;
		/** "Name, description, archive", "3 runners". */
		detail?: string;
		icon: IconName;
		href: string;
		/** More words "Find a setting" matches: "theme" finds Appearance. */
		keywords?: string;
	}

	/** One scope at the left of the menu: this workspace, its runner, the organisation, your account, instance admin. */
	export interface SettingsScope {
		id: string;
		label: string;
		/** Under the label: the workspace's or runner's name, the organisation's, yours. */
		detail?: string;
		/** The detail is a machine name: monospaced. */
		mono?: boolean;
		/** The scope's tile: an icon, or an avatar of the organisation (square) or the person (round). */
		icon?: IconName;
		avatar?: { name: string; seed: string; round?: boolean };
		/** A line above it: instance admin stands apart from the rest. */
		divider?: boolean;
		/** The menu's foot while this scope is shown, instead of "Settings open as a dialog over this page": instance admin is pages of its own. */
		note?: string;
		entries: SettingsEntry[];
	}
</script>

<script lang="ts">
	import { tick } from "svelte";
	import Avatar from "../Avatar.svelte";
	import Popover from "../controls/Popover.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		scopes: SettingsScope[];
		/** The scope of the page on screen: the menu opens on it. */
		scope: string;
		open: boolean;
		ontoggle: (open: boolean) => void;
		query: string;
		onquery: (query: string) => void;
		class?: string;
	}

	let { scopes, scope, open, ontoggle, query, onquery, class: klass = "" }: Props = $props();

	const uid = $props.id();
	let trigger = $state<HTMLButtonElement | null>(null);
	let panel = $state<HTMLDivElement | null>(null);
	let search = $state<HTMLInputElement | null>(null);
	/** The scope shown at the right; each opening starts on the page's own. */
	let active = $state("");

	$effect(() => {
		if (!open) return;
		active = scopes.some((s) => s.id === scope) ? scope : (scopes[0]?.id ?? "");
		void tick().then(() => search?.focus());
	});

	function close(focusTrigger = true) {
		ontoggle(false);
		if (focusTrigger) trigger?.focus();
	}

	const shown = $derived(scopes.find((s) => s.id === active) ?? scopes[0]);
	const words = $derived(query.trim().toLowerCase());
	/** While something is typed: the matching settings of every scope, under their scope's name. */
	const found = $derived(
		words
			? scopes
					.map((s) => ({ scope: s, entries: s.entries.filter((e) => [e.label, e.detail, e.keywords, s.label].some((t) => t?.toLowerCase().includes(words))) }))
					.filter((group) => group.entries.length > 0)
			: [],
	);
	const heading = (s: SettingsScope) => (s.detail ? `${s.label} · ${s.detail}` : s.label);

	/** Arrow keys move through the scopes and settings; `/` goes back to the search field. */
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
		else if (event.key === "/" && document.activeElement !== search) {
			event.preventDefault();
			search?.focus();
		}
	}
</script>

<button
	bind:this={trigger}
	type="button"
	class={cx(
		"inline-flex h-10 flex-none items-center gap-2 rounded-(--r-2) border px-3 text-(length:--text-md)/(--lh) text-fg transition-colors duration-150",
		open ? "border-line-strong bg-(--press)" : "border-transparent hover:bg-(--hover)",
		klass,
	)}
	aria-haspopup="dialog"
	aria-expanded={open}
	aria-controls={open ? `${uid}-panel` : undefined}
	data-settings-menu
	onclick={() => ontoggle(!open)}
>
	<Icon name="settings" size={16} class="flex-none" />Settings<Icon name="chevron-down" size={16} class="flex-none text-(--text-2)" />
</button>

{#snippet entryLink(entry: SettingsEntry, scopeId: string)}
	<a href={entry.href} class="flex min-w-0 items-start gap-2.5 rounded-(--r-2) px-2.5 py-2 text-fg no-underline transition-colors duration-150 hover:bg-(--hover)" data-nav-stop data-settings-entry="{scopeId}:{entry.id}" onclick={() => close(false)}>
		<Icon name={entry.icon} size={16} class="mt-0.5 flex-none text-(--text-2)" />
		<span class="flex min-w-0 flex-col">
			<span class="truncate text-(length:--text-md)/(--lh)">{entry.label}</span>
			{#if entry.detail}<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{entry.detail}</span>{/if}
		</span>
	</a>
{/snippet}

{#if open}
	<Popover anchor={trigger} placement="bottom-end" gap={8} width={680} padding={0} label="Settings" onclose={() => close(false)}>
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div bind:this={panel} id="{uid}-panel" class="flex max-h-[min(640px,calc(100dvh-80px))] flex-col overflow-hidden" data-nav-panel="settings" onkeydown={keydown}>
		<div class="flex-none border-b border-line p-2">
			<label data-field="box" class="flex h-10 items-center gap-2 rounded-(--r-2) border border-(--text-3) bg-(--panel) px-3">
				<Icon name="search" size={16} class="flex-none text-(--text-2)" />
				<span class="sr-only">Find a setting</span>
				<input
					bind:this={search}
					type="search"
					class="min-w-0 flex-1 border-none bg-transparent text-(length:--text-md)/(--lh) text-fg outline-none! placeholder:text-(--text-2)"
					placeholder="Find a setting…"
					value={query}
					oninput={(e) => onquery(e.currentTarget.value)}
					data-nav-stop
				/>
				{#if !query}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2) max-sm:hidden" aria-hidden="true">“members”, “ports”, “theme”</span>{/if}
			</label>
		</div>
		<div class="flex min-h-0 flex-1 max-[560px]:flex-col">
			<div class="flex w-[236px] flex-none flex-col gap-0.5 overflow-y-auto border-r border-line bg-bg-subtle p-2 max-[560px]:w-full max-[560px]:border-b max-[560px]:border-r-0" role="tablist" aria-orientation="vertical" aria-label="Scopes">
				{#each scopes as item (item.id)}
					{#if item.divider}<span class="my-1 h-px flex-none bg-line" aria-hidden="true"></span>{/if}
					<button
						type="button"
						role="tab"
						class={cx("flex items-center gap-2.5 rounded-(--r-2) border-none px-2.5 py-2 text-left transition-colors duration-150", !words && item.id === shown?.id ? "bg-(--press)" : "bg-transparent hover:bg-(--hover)")}
						aria-selected={!words && item.id === shown?.id}
						aria-controls="{uid}-entries"
						data-nav-stop
						data-settings-scope={item.id}
						onclick={() => ((active = item.id), onquery(""))}
					>
						{#if item.avatar}
							<Avatar name={item.avatar.name} seed={item.avatar.seed} size={24} square={!item.avatar.round} letters={1} />
						{:else}
							<span class="grid size-6 flex-none place-items-center rounded-(--r-2) bg-(--panel) text-(--text-2)"><Icon name={item.icon ?? "gear"} size={16} /></span>
						{/if}
						<span class="flex min-w-0 flex-1 flex-col">
							<span class={cx("truncate text-(length:--text-md)/(--lh) text-fg", !words && item.id === shown?.id && "font-semibold")}>{item.label}</span>
							{#if item.detail}<span class={cx("truncate text-(length:--text-sm)/(--lh) text-(--text-2)", item.mono && "font-mono")}>{item.detail}</span>{/if}
						</span>
						{#if !words && item.id === shown?.id}<Icon name="chevron-right" size={14} class="flex-none text-(--text-2)" />{/if}
					</button>
				{/each}
			</div>
			<div id="{uid}-entries" class="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-y-auto p-2" role="tabpanel" data-settings-entries={words ? "search" : shown?.id}>
				{#if words}
					{#each found as group (group.scope.id)}
						<div class="flex flex-col">
							<h3 class="m-0 px-2.5 pb-1 pt-1 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">{heading(group.scope)}</h3>
							<div class="grid grid-cols-1 gap-0.5 min-[560px]:grid-cols-2">
								{#each group.entries as entry (entry.id)}{@render entryLink(entry, group.scope.id)}{/each}
							</div>
						</div>
					{:else}
						<p class="m-0 px-2.5 py-4 text-(length:--text-sm)/(--lh) text-(--text-2)" data-nav-empty>No setting matches “{query.trim()}”.</p>
					{/each}
				{:else if shown}
					<h3 class="m-0 px-2.5 pb-1 pt-1 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">{shown.label}{#if shown.detail}{" · "}<span class={cx(shown.mono && "font-mono")}>{shown.detail}</span>{/if}</h3>
					<div class="grid grid-cols-1 gap-0.5 min-[560px]:grid-cols-2">
						{#each shown.entries as entry (entry.id)}{@render entryLink(entry, shown.id)}{/each}
					</div>
				{/if}
			</div>
		</div>
		<p class="m-0 flex flex-none items-center gap-2 border-t border-line bg-bg-subtle px-4 py-2.5 text-(length:--text-sm)/(--lh) text-(--text-2)">
			<Icon name="info" size={14} class="flex-none" />{(!words && shown?.note) || "Settings open as a dialog over this page: you stay where you were."}
		</p>
		</div>
	</Popover>
{/if}
