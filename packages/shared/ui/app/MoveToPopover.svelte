<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** Somewhere a file can be moved to: a folder, a kind's group, a doc. */
	export interface MoveToOption {
		id: string;
		icon: IconName;
		label: string;
		/** At the right: "where the other 5 are", "14", "3 folders". */
		note?: string;
	}
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";
	import Popover from "../controls/Popover.svelte";

	interface Props {
		anchor: HTMLElement;
		/** "Move 2 files to". */
		title: string;
		query: string;
		onquery: (value: string) => void;
		suggested: MoveToOption[];
		folders: MoveToOption[];
		docs: MoveToOption[];
		onpick: (id: string) => void;
		/** "New folder…" is being named. */
		naming: boolean;
		folderName: string;
		onnaming: (on: boolean) => void;
		onfoldername: (value: string) => void;
		onmakefolder: () => void;
		onclose: () => void;
	}

	let { anchor, title, query, onquery, suggested, folders, docs, onpick, naming, folderName, onnaming, onfoldername, onmakefolder, onclose }: Props = $props();
</script>

{#snippet option(item: MoveToOption)}
	<button type="button" class="flex min-h-9 w-full items-center gap-2.5 rounded-control border-none bg-transparent px-2 text-left text-small hover:bg-surface-hover" data-move-option={item.id} onclick={() => onpick(item.id)}>
		<Icon name={item.icon} size={14} class="flex-none text-fg-muted" />
		<span class="min-w-0 flex-1 truncate text-fg">{item.label}</span>
		{#if item.note}<span class="flex-none text-fg-muted">{item.note}</span>{/if}
	</button>
{/snippet}

<Popover {anchor} placement="bottom-end" width={300} padding={8} maxHeight={460} label={title} {onclose}>
	<div class="flex flex-col gap-1" data-move-to>
		<p class="m-0 px-1 text-small font-semibold text-fg">{title}</p>
		<label class="flex h-9 items-center gap-2 rounded-control border border-line-strong bg-bg px-3">
			<Icon name="search" size={14} class="text-fg-muted" />
			<input class="min-w-0 flex-1 border-none bg-transparent text-body text-fg outline-none" placeholder="Find a folder or a doc" aria-label="Find a folder or a doc" value={query} oninput={(event) => onquery((event.currentTarget as HTMLInputElement).value)} />
		</label>
		{#if suggested.length}
			<p class="m-0 px-1 pt-2 text-small font-semibold text-fg-muted">Suggested</p>
			{#each suggested as item (item.id)}{@render option(item)}{/each}
		{/if}
		<p class="m-0 px-1 pt-2 text-small font-semibold text-fg-muted">Folders</p>
		{#each folders as item (item.id)}{@render option(item)}{/each}
		{#if docs.length}
			<p class="m-0 px-1 pt-2 text-small font-semibold text-fg-muted">Docs</p>
			{#each docs as item (item.id)}{@render option(item)}{/each}
		{/if}
		{#if naming}
			<form class="flex items-center gap-2 px-1 pt-1" onsubmit={(event) => (event.preventDefault(), onmakefolder())}>
				<!-- svelte-ignore a11y_autofocus -->
				<input class="h-9 min-w-0 flex-1 rounded-control border border-line-strong bg-bg px-2.5 text-body text-fg outline-none focus:border-accent" placeholder="research/interviews" aria-label="New folder" value={folderName} autofocus oninput={(event) => onfoldername((event.currentTarget as HTMLInputElement).value)} onkeydown={(event) => event.key === "Escape" && (event.stopPropagation(), onnaming(false))} />
				<button type="submit" class="h-9 rounded-control border-none bg-accent px-3 text-small font-semibold text-accent-contrast" disabled={!folderName.trim()}>Move</button>
			</form>
		{:else}
			<button type="button" class="flex min-h-9 w-full items-center gap-2.5 rounded-control border-none bg-transparent px-2 text-left text-small text-fg hover:bg-surface-hover" data-new-folder onclick={() => onnaming(true)}><Icon name="plus" size={14} class="text-fg-muted" />New folder…</button>
		{/if}
		<p class="m-0 mt-1 flex items-start gap-1.5 border-t border-line px-1 pt-2 text-small text-fg-muted"><Icon name="info" size={12} class="mt-0.5 flex-none" />Moving keeps every doc and chat that uses them working</p>
	</div>
</Popover>
