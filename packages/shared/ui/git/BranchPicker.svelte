<script lang="ts">
	/*
	 * The branch switcher on Pane's `.p-branch` trigger (F27): the current branch and how far it is from upstream;
	 * it opens a palette-like list to filter, pick with Up/Down and Enter, or make the typed name with Mod+Enter.
	 */
	import Icon from "../Icon.svelte";
	import Popover from "../controls/Popover.svelte";
	import { aheadBehind, canCreateBranch, filterBranches, type Branch } from "./git.ts";

	interface Props {
		branches: Branch[];
		/** The checked-out branch; by default the one marked `current`. */
		value?: string;
		canCreate?: boolean;
		onSelect: (name: string) => void;
		onCreate?: (name: string) => void;
		disabled?: boolean;
		/** Opens with the list showing (the catalog). */
		open?: boolean;
		class?: string;
	}

	let { branches, value, canCreate = false, onSelect, onCreate, disabled = false, open: startOpen = false, class: klass = "" }: Props = $props();

	let open = $state(false); // ui-state: the list is showing
	let query = $state(""); // ui-state: the filter as typed
	let active = $state(0); // ui-state: the highlighted row
	let trigger = $state<HTMLButtonElement | null>(null); // ui-state: the popover's anchor
	$effect(() => {
		if (startOpen && trigger) open = true;
	});

	const current = $derived(branches.find((b) => (value ? b.name === value : b.current)));
	const name = $derived(value ?? current?.name ?? "No branch");
	const shown = $derived(filterBranches(branches, query));
	const creatable = $derived(canCreate && !!onCreate && canCreateBranch(branches, query));
	const rows = $derived(shown.length + (creatable ? 1 : 0));

	function close() {
		open = false;
		query = "";
		active = 0;
	}
	function pick(i: number) {
		if (i < shown.length) onSelect(shown[i]!.name);
		else if (creatable) onCreate?.(query.trim());
		close();
	}
	function keydown(e: KeyboardEvent) {
		if (e.key === "ArrowDown" || e.key === "ArrowUp") {
			e.preventDefault();
			if (rows) active = (active + (e.key === "ArrowDown" ? 1 : rows - 1)) % rows;
		} else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
			e.preventDefault();
			if (creatable) pick(shown.length);
		} else if (e.key === "Enter") {
			e.preventDefault();
			if (rows) pick(Math.min(active, rows - 1));
		}
	}
</script>

<button bind:this={trigger} type="button" class="p-branch {klass}" aria-haspopup="dialog" aria-expanded={open} {disabled} onclick={() => (open ? close() : (open = true))}>
	<Icon name="git-branch" size={14} class="p-i" />{name}
	{#if current && aheadBehind(current)}<span class="p-ab">{aheadBehind(current)}</span>{/if}
	<Icon name="chevron-down" size={14} class="p-i" />
</button>

{#if open}
	<Popover anchor={trigger} placement="bottom-start" width={320} padding={0} label="Switch branch" initialFocus="input" onclose={close}>
		<div class="p-palette-input">
			<Icon name="search" size={16} class="p-i" />
			<input
				type="text"
				role="combobox"
				aria-label="Find a branch"
				aria-expanded="true"
				aria-controls="p-branch-list"
				placeholder={canCreate ? "Find or make a branch" : "Find a branch"}
				spellcheck="false"
				value={query}
				oninput={(e) => { query = e.currentTarget.value; active = 0; }}
				onkeydown={keydown}
			/>
		</div>
		<div class="p-palette-list" role="listbox" id="p-branch-list" aria-label="Branches">
			{#each shown as b, i (b.name + (b.remote ? ":r" : ""))}
				<!-- svelte-ignore a11y_click_events_have_key_events -->
				<div class="p-mi" class:is-active={i === active} role="option" tabindex="-1" aria-selected={b.name === name} onpointermove={() => (active = i)} onclick={() => pick(i)}>
					<Icon name={b.name === name ? "check" : "git-branch"} size={16} class="p-i" />
					<span class="p-ell font-mono">{b.name}</span>
					{#if b.remote}<span class="p-mi-type">remote</span>{/if}
					{#if aheadBehind(b)}<span class="p-shortcut">{aheadBehind(b)}</span>{/if}
				</div>
			{/each}
			{#if creatable}
				<!-- svelte-ignore a11y_click_events_have_key_events -->
				<div class="p-mi" class:is-active={active === shown.length} role="option" tabindex="-1" aria-selected="false" onpointermove={() => (active = shown.length)} onclick={() => pick(shown.length)}>
					<Icon name="plus" size={16} class="p-i" />
					<span class="p-ell">Make <span class="font-mono">{query.trim()}</span></span>
					<span class="p-shortcut">Mod+Enter</span>
				</div>
			{/if}
			{#if !rows}<div class="p-palette-empty">No branch matches "{query}"</div>{/if}
		</div>
	</Popover>
{/if}
