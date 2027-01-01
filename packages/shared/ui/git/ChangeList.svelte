<script lang="ts">
	/*
	 * Working-tree changes on Pane's `.p-changes` (F27): Staged, then Changes, a row per file with its status letter,
	 * name, folder and +/- counts. Up/Down move, Space stages or unstages, Enter opens, Mod+Enter commits.
	 */
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import { changeMove, splitPath, STATUS_WORD, type Change } from "./git.ts";

	interface Props {
		staged: Change[];
		unstaged: Change[];
		/** The open file's path. */
		selected?: string;
		onStage?: (paths: string[]) => void;
		onUnstage?: (paths: string[]) => void;
		onDiscard?: (paths: string[]) => void;
		onOpen?: (path: string, staged: boolean) => void;
		onCommit?: () => void;
		rowActions?: Snippet<[Change, boolean]>;
		label?: string;
		class?: string;
	}

	let { staged, unstaged, selected, onStage, onUnstage, onDiscard, onOpen, onCommit, rowActions, label = "Changes", class: klass = "" }: Props = $props();

	let focus = $state<string | null>(null); // ui-state: the row the keys act on
	let root = $state<HTMLElement>(); // ui-state: to move focus with the keys

	const keys = $derived([...staged.map((c) => `staged:${c.path}`), ...unstaged.map((c) => `unstaged:${c.path}`)]);
	const active = $derived(focus && keys.includes(focus) ? focus : (keys[0] ?? null));

	function toggle(key: string) {
		const isStaged = key.startsWith("staged:");
		const path = key.slice(key.indexOf(":") + 1);
		(isStaged ? onUnstage : onStage)?.([path]);
	}

	function keydown(e: KeyboardEvent) {
		if (e.key === "ArrowDown" || e.key === "ArrowUp") {
			e.preventDefault();
			focus = changeMove(keys, active, e.key === "ArrowDown" ? 1 : -1);
			queueMicrotask(() => root?.querySelector<HTMLElement>(`[data-key="${CSS.escape(focus ?? "")}"]`)?.focus());
		} else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
			e.preventDefault();
			onCommit?.();
		} else if (e.key === " " && active) {
			e.preventDefault();
			toggle(active);
		} else if (e.key === "Enter" && active) {
			e.preventDefault();
			onOpen?.(active.slice(active.indexOf(":") + 1), active.startsWith("staged:"));
		}
	}
</script>

{#snippet group(title: string, list: Change[], isStaged: boolean)}
	{#if list.length}
		<div class="p-group-head" role="presentation">
			{title} <span class="p-c3">{list.length}</span>
			<span class="ml-auto inline-flex">
				{#if isStaged && onUnstage}<button type="button" class="p-ib" aria-label="Unstage all" title="Unstage all" onclick={() => onUnstage(list.map((c) => c.path))}><Icon name="minus" size={14} /></button>{/if}
				{#if !isStaged && onStage}<button type="button" class="p-ib" aria-label="Stage all" title="Stage all" onclick={() => onStage(list.map((c) => c.path))}><Icon name="plus" size={14} /></button>{/if}
			</span>
		</div>
		<div role="group" aria-label={title}>
			{#each list as change (change.path)}
				{@const key = `${isStaged ? "staged" : "unstaged"}:${change.path}`}
				{@const part = splitPath(change.path)}
				<!-- svelte-ignore a11y_click_events_have_key_events -->
				<div
					class="p-change"
					class:is-selected={selected === change.path}
					role="treeitem"
					aria-selected={selected === change.path}
					tabindex={key === active ? 0 : -1}
					data-key={key}
					onfocus={() => (focus = key)}
					onclick={() => { focus = key; onOpen?.(change.path, isStaged); }}
				>
					<span class="p-change-st {change.status.toLowerCase()}" title={STATUS_WORD[change.status]}>{change.status}</span>
					<span class="p-change-name">{part.name}</span>
					<span class="p-change-dir">{part.dir}</span>
					{#if change.add || change.del}<span class="p-diffstat">{#if change.add}<span class="add">+{change.add}</span>{/if} {#if change.del}<span class="del">-{change.del}</span>{/if}</span>{/if}
					<span class="p-row-acts">
						{#if rowActions}{@render rowActions(change, isStaged)}{/if}
						{#if !isStaged && onDiscard}<button type="button" class="p-ib" aria-label="Discard {change.path}" title="Discard" onclick={(e) => { e.stopPropagation(); onDiscard([change.path]); }}><Icon name="undo-2" size={14} /></button>{/if}
						{#if isStaged && onUnstage}<button type="button" class="p-ib" aria-label="Unstage {change.path}" title="Unstage (Space)" onclick={(e) => { e.stopPropagation(); onUnstage([change.path]); }}><Icon name="minus" size={14} /></button>{/if}
						{#if !isStaged && onStage}<button type="button" class="p-ib" aria-label="Stage {change.path}" title="Stage (Space)" onclick={(e) => { e.stopPropagation(); onStage([change.path]); }}><Icon name="plus" size={14} /></button>{/if}
					</span>
				</div>
			{/each}
		</div>
	{/if}
{/snippet}

<div class="p-changes p-list {klass}" bind:this={root} role="tree" aria-label={label} tabindex="-1" onkeydown={keydown}>
	{@render group("Staged", staged, true)}
	{@render group("Changes", unstaged, false)}
	{#if !staged.length && !unstaged.length}<div class="p-group-head" role="presentation">No changes</div>{/if}
</div>
