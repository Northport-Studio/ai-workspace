<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	export interface PickerItem {
		value: string;
		label: string;
		/** A second line, or a note. */
		hint?: string;
		icon?: IconName;
		/** An agent's mark, for a model. */
		provider?: string;
		/** A heading it is listed under; items of a group stay together. */
		group?: string;
		/** Paths, branches and hashes. */
		mono?: boolean;
		disabled?: boolean;
	}
</script>

<script lang="ts">
	/*
	 * Choose one or several from a list, from a button. Props in, callback out: the only state here is whether the
	 * list is open and what is typed in its search. Replaces the model, repository, branch and reference pickers.
	 */
	import type { Snippet } from "svelte";
	import type { Placement } from "../anchor.ts";
	import Popover from "../controls/Popover.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import AgentLogo from "./AgentLogo.svelte";

	interface Props {
		items: PickerItem[];
		/** What is chosen: one value, or several with `multi`. */
		value?: string | readonly string[] | null;
		/** The list's name, and the button's when nothing is chosen. */
		label: string;
		multi?: boolean;
		/** A search field above the list. */
		search?: boolean;
		/** What the list says when nothing matches. */
		empty?: string;
		width?: number;
		placement?: Placement;
		open?: boolean;
		/** `value` is the item picked; `values` the whole choice after it (with `multi`, it toggles). */
		onchange?: (value: string, values: string[]) => void;
		/** Replaces the button. `toggle` opens and closes the list. */
		trigger?: Snippet<[{ open: boolean; toggle: () => void; selected: PickerItem[] }]>;
		class?: string;
	}

	let { items, value = null, label, multi = false, search = false, empty = "Nothing matches", width = 280, placement = "bottom-start", open = $bindable(false), onchange, trigger, class: klass = "" }: Props = $props();

	let anchor = $state<HTMLElement | null>(null);
	let query = $state("");

	const chosen = $derived(value === null ? [] : typeof value === "string" ? [value] : [...value]);
	const selected = $derived(items.filter((item) => chosen.includes(item.value)));
	const matches = $derived.by(() => {
		const needle = query.trim().toLowerCase();
		return needle ? items.filter((item) => `${item.label} ${item.hint ?? ""}`.toLowerCase().includes(needle)) : items;
	});
	const groups = $derived.by(() => {
		const out = new Map<string, PickerItem[]>();
		for (const item of matches) out.set(item.group ?? "", [...(out.get(item.group ?? "") ?? []), item]);
		return [...out];
	});
	const buttonText = $derived(selected.length === 0 ? label : selected.length === 1 ? selected[0]!.label : `${selected.length} selected`);

	function toggle() {
		open = !open;
		if (open) query = "";
	}

	function pick(item: PickerItem) {
		if (item.disabled) return;
		const has = chosen.includes(item.value);
		const values = multi ? (has ? chosen.filter((v) => v !== item.value) : [...chosen, item.value]) : [item.value];
		onchange?.(item.value, values);
		if (!multi) {
			open = false;
			anchor?.querySelector<HTMLElement>("button")?.focus();
		}
	}

	/** Arrow keys walk the options, from the search field too. */
	function keydown(event: KeyboardEvent) {
		if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
		const list = (event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="option"]:not([disabled])');
		if (!list.length) return;
		event.preventDefault();
		const at = [...list].indexOf(document.activeElement as HTMLElement);
		const next = event.key === "ArrowDown" ? (at + 1) % list.length : at <= 0 ? list.length - 1 : at - 1;
		list[next]!.focus();
	}
</script>

<span bind:this={anchor} class={cx("inline-flex min-w-0", klass)} data-picker>
	{#if trigger}
		{@render trigger({ open, toggle, selected })}
	{:else}
		<button type="button" aria-haspopup="listbox" aria-expanded={open} aria-label={selected.length ? `${label}: ${buttonText}` : label} onclick={toggle} class="inline-flex h-8 min-w-0 cursor-pointer items-center gap-1.5 rounded-control border border-line-strong bg-surface px-2 text-small font-medium text-fg transition-colors duration-150 hover:bg-surface-hover">
			{#if selected.length === 1 && selected[0]!.provider}<AgentLogo provider={selected[0]!.provider} size={16} />{:else if selected.length === 1 && selected[0]!.icon}<Icon name={selected[0]!.icon} size={16} class="flex-none" />{/if}
			<span class={cx("min-w-0 truncate", selected.length === 1 && selected[0]!.mono && "font-mono font-normal")}>{buttonText}</span>
			<Icon name="chevron-down" size={14} class="flex-none" />
		</button>
	{/if}
</span>

{#if open}
	<Popover {anchor} {placement} {width} padding={0} maxHeight={360} {label} onclose={() => (open = false)}>
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div class="flex flex-col gap-1 p-1" onkeydown={keydown}>
			{#if search}
				<input type="search" bind:value={query} aria-label="Search {label.toLowerCase()}" placeholder="Search" class="h-8 w-full flex-none rounded-control border border-line-strong bg-surface px-2 text-small text-fg placeholder:text-fg-muted" />
			{/if}
			<div role="listbox" aria-label={label} aria-multiselectable={multi || undefined} class="flex flex-col gap-0.5">
				{#each groups as [group, list] (group)}
					{#if group}<span class="px-2 pb-0.5 pt-2 text-small text-fg-muted">{group}</span>{/if}
					{#each list as item (item.value)}
						{@const on = chosen.includes(item.value)}
						<button type="button" role="option" aria-selected={on} disabled={item.disabled} onclick={() => pick(item)} class={cx("flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-control px-2 py-1 text-left text-small text-fg transition-colors duration-150", on ? "bg-surface-active" : "hover:bg-surface-hover", item.disabled && "cursor-default opacity-50")}>
							{#if item.provider}<AgentLogo provider={item.provider} size={16} />{:else if item.icon}<Icon name={item.icon} size={16} class="flex-none" />{/if}
							<span class="flex min-w-0 flex-1 flex-col">
								<span class={cx("truncate", item.mono ? "font-mono" : "font-medium")}>{item.label}</span>
								{#if item.hint}<span class="truncate text-fg-muted">{item.hint}</span>{/if}
							</span>
							{#if on}<Icon name="check" size={16} class="flex-none" />{/if}
						</button>
					{/each}
				{/each}
				{#if !matches.length}<span class="px-2 py-1.5 text-small text-fg-muted">{empty}</span>{/if}
			</div>
		</div>
	</Popover>
{/if}
