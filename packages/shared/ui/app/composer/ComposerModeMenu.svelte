<script lang="ts" module>
	/** A row of the start composer's menus. */
	export const menuRow = "flex min-h-8 w-full items-center gap-2 rounded-(--r-2) border-none bg-transparent px-2 py-1.5 text-left text-(length:--text-sm)/(--lh) text-fg transition-colors duration-150 hover:bg-(--hover) focus-visible:bg-(--hover) focus-visible:-outline-offset-2 active:bg-(--press) disabled:opacity-50 max-sm:min-h-10";
</script>

<script lang="ts">
	/** The start composer's "What it starts" menu: the modes, with Project's spec and checkout options under it. */
	import Icon from "../../Icon.svelte";
	import { cx } from "../../cx.ts";
	import Menu from "../../controls/Menu.svelte";
	import type { WORK_MODES, WorkMode } from "./work.ts";

	let {
		anchor,
		items,
		mode,
		onmode,
		specItem,
		specOn,
		onspecfirst,
		directItem,
		direct,
		ondirect,
		onclose,
	}: {
		anchor: HTMLElement;
		items: (typeof WORK_MODES)[number][];
		mode: WorkMode;
		onmode?: (mode: WorkMode) => void;
		/** "Write a spec first" is offered under Project. */
		specItem: boolean;
		specOn: boolean;
		onspecfirst?: (on: boolean) => void;
		/** "Use the repository's own checkout" is offered under Project. */
		directItem: boolean;
		direct: boolean;
		ondirect?: (on: boolean) => void;
		onclose: () => void;
	} = $props();

	/** Ticks or unticks the spec; ticking it picks Project. The click stays in the row, so the menu shows the tick. */
	function toggleSpec(event: MouseEvent) {
		event.stopPropagation();
		const on = !specOn;
		if (on && mode !== "work") onmode?.("work");
		onspecfirst?.(on);
	}
	const directOn = $derived(mode === "work" && direct);
	/** Ticks or unticks "Use the repository's own checkout"; ticking it picks Project. */
	function toggleDirect(event: MouseEvent) {
		event.stopPropagation();
		const on = !directOn;
		if (on && mode !== "work") onmode?.("work");
		ondirect?.(on);
	}
</script>

{#snippet specRow()}
	<!-- Project's option in the mode menu, indented under it: ticking it from another mode picks Project too. The menu stays open. -->
	<button type="button" role="menuitemcheckbox" aria-checked={specOn} class={menuRow} data-composer-spec-first-item onclick={toggleSpec}>
		<span class="w-4 flex-none" aria-hidden="true"></span>
		<span class={cx("box-border grid size-4 flex-none place-items-center rounded-check border-[1.5px]", specOn ? "border-accent-text bg-accent-text text-bg" : "border-(--text-2) bg-(--panel)")} aria-hidden="true">{#if specOn}<Icon name="check" size={12} />{/if}</span>
		<span class="min-w-0 flex-1 truncate">Write a spec first</span><span class="flex-none whitespace-nowrap text-(--text-2)">/spec</span>
	</button>
{/snippet}

{#snippet directRow()}
	<!-- Project's checkout: the repository's own checkout instead of a worktree. Defaults to the workspace's setting. -->
	<button type="button" role="menuitemcheckbox" aria-checked={directOn} class={menuRow} data-composer-direct-item data-tip="Work in the repository's own checkout, with no worktree. One project at a time holds it." onclick={toggleDirect}>
		<span class="w-4 flex-none" aria-hidden="true"></span>
		<span class={cx("box-border grid size-4 flex-none place-items-center rounded-check border-[1.5px]", directOn ? "border-accent-text bg-accent-text text-bg" : "border-(--text-2) bg-(--panel)")} aria-hidden="true">{#if directOn}<Icon name="check" size={12} />{/if}</span>
		<span class="min-w-0 flex-1 truncate">Use the repository's own checkout</span>
	</button>
{/snippet}

<Menu {anchor} placement="bottom-start" width={240} label="What it starts" {onclose}>
	{#each items as item (item.value)}
		<button type="button" role="menuitemradio" aria-checked={item.value === mode} class={cx(menuRow, item.value === mode && "bg-(--press)")} data-composer-mode={item.value} onclick={() => onmode?.(item.value)}>
			<Icon name={item.icon} size={16} class="flex-none" /><span class="min-w-0 flex-1">{item.label}</span>
			{#if item.hint}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)" data-composer-mode-hint>{item.hint}</span>{/if}
			<span class="grid w-4 flex-none place-items-center text-accent-text" aria-hidden="true">{#if item.value === mode}<Icon name="check" size={16} />{/if}</span>
		</button>
		{#if item.value === "work" && specItem}{@render specRow()}{/if}
		{#if item.value === "work" && directItem}{@render directRow()}{/if}
	{/each}
</Menu>
