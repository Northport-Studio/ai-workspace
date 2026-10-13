<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One thing the spec reads, in the dialog's tree: a doc, a prototype (with its screens), a file, the overall comments. */
	export interface SpecSource {
		id: string;
		icon: IconName;
		title: string;
		/** At the right: "whole doc · 6 sections", "all 4 kept screens", "3 of 4 screens", "picked". */
		note: string;
		on: boolean;
		/** A prototype's screens, shown when it is unfolded. */
		screens?: { id: string; name: string; thumb?: string; note: string; on: boolean }[];
		expanded?: boolean;
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import Modal from "../Modal.svelte";
	import Spinner from "../Spinner.svelte";

	interface Props {
		board: string;
		sources: SpecSource[];
		ontoggle: (id: string) => void;
		ontogglescreen: (sourceId: string, screenId: string) => void;
		onexpand: (id: string) => void;
		/** "Draft · written from 4 sources, 7 screens". */
		line: string;
		writing: boolean;
		/** The draft as it comes in. */
		draft: Snippet;
		/** `board-docs-and-files.md`. */
		file: string;
		onedit: () => void;
		oncreate: () => void;
		/** Creating a project is not possible (read-only, nothing written yet). */
		createDisabled?: boolean;
		onclose: () => void;
	}

	let { board, sources, ontoggle, ontogglescreen, onexpand, line, writing, draft, file, onedit, oncreate, createDisabled = false, onclose }: Props = $props();
</script>

{#snippet box(on: boolean, label: string, toggle: () => void)}
	<button type="button" role="checkbox" aria-checked={on} aria-label={label} class={["grid size-[18px] flex-none place-items-center rounded-control border p-0", on ? "border-accent bg-accent text-accent-contrast" : "border-line-strong bg-bg"]} onclick={toggle}>{#if on}<Icon name="check" size={12} />{/if}</button>
{/snippet}

<Modal label={`Write a spec from what is picked in ${board}`} width={1020} height={620} sheet {onclose} data-write-spec="">
	<div class="flex h-full min-h-0 flex-col">
		<header class="flex flex-none items-center gap-2.5 border-b border-line px-4 py-3">
			<Icon name="file-text" size={16} class="text-fg-muted" />
			<h2 class="m-0 min-w-0 flex-1 truncate text-body font-semibold">Write a spec from what is picked in {board}</h2>
			<IconButton label="Close" onclick={onclose}><Icon name="close" size={16} /></IconButton>
		</header>
		<div class="flex min-h-0 flex-1 max-sm:flex-col">
			<aside class="flex w-[380px] flex-none flex-col gap-1 overflow-y-auto border-r border-line p-4 max-sm:max-h-[40%] max-sm:w-full max-sm:border-b max-sm:border-r-0" aria-label="What it reads" data-spec-sources>
				<h3 class="m-0 pb-2 text-small font-semibold text-fg-muted">What it reads</h3>
				{#each sources as source (source.id)}
					<div class="flex min-h-9 items-center gap-2" data-spec-source={source.id}>
						{#if source.screens}
							<button type="button" class="grid size-6 flex-none place-items-center rounded-control border-none bg-transparent p-0 text-fg-muted hover:bg-surface-hover" aria-label={source.expanded ? `Fold ${source.title}` : `Show the screens of ${source.title}`} aria-expanded={!!source.expanded} onclick={() => onexpand(source.id)}><Icon name={source.expanded ? "chevron-down" : "chevron-right"} size={14} /></button>
						{:else}
							<span class="size-6 flex-none"></span>
						{/if}
						{@render box(source.on, `Read ${source.title}`, () => ontoggle(source.id))}
						<Icon name={source.icon} size={14} class="flex-none text-fg-muted" />
						<span class="min-w-0 flex-1 truncate text-small text-fg">{source.title}</span>
						<span class="flex-none text-small text-fg-muted">{source.note}</span>
					</div>
					{#if source.expanded && source.screens}
						{#each source.screens as screen (screen.id)}
							<div class="flex min-h-10 items-center gap-2 pl-14" data-spec-screen={screen.id}>
								{@render box(screen.on, `Read ${screen.name}`, () => ontogglescreen(source.id, screen.id))}
								{#if screen.thumb}<img src={screen.thumb} alt="" class="h-7 w-10 flex-none rounded-control border border-line object-cover object-top" />{/if}
								<span class={["min-w-0 flex-1 truncate text-small", screen.on ? "text-fg" : "text-fg-muted"]}>{screen.name}</span>
								<span class="flex-none text-small text-fg-muted">{screen.on ? screen.note : "left out"}</span>
							</div>
						{/each}
					{/if}
				{/each}
				<p class="m-0 mt-3 text-small text-fg-muted">A prototype comes in whole: its kept screens as pictures, their comments as notes. Open it to leave single screens out. Nothing you pick here changes the doc or the prototypes.</p>
			</aside>
			<section class="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Draft">
				<p class="m-0 flex flex-none items-center gap-2 px-5 pt-4 text-small text-fg-muted" role="status" data-spec-draft-line>{#if writing}<Spinner size={12} />{:else}<Icon name="check-circle" size={14} />{/if}{line}</p>
				<div class="min-h-0 flex-1 overflow-y-auto px-5 pb-4 pt-2" data-spec-draft>{@render draft()}</div>
			</section>
		</div>
		<footer class="flex flex-none flex-wrap items-center gap-2 border-t border-line px-4 py-3">
			<p class="m-0 min-w-0 flex-1 text-small text-fg-muted" data-spec-saved>Saved to Specs as {file} · edit it before you start</p>
			<Button variant="secondary" size="md" onclick={onedit}><Icon name="pencil" size={14} />Edit spec</Button>
			<Button variant="primary" size="md" disabled={createDisabled} onclick={oncreate}><Icon name="play" size={14} />Create project</Button>
		</footer>
	</div>
</Modal>
