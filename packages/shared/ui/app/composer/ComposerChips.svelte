<script lang="ts" module>
	import type { IconName } from "../../icons.ts";

	/** One thing a message reads besides its words: a doc, a board, a block, a repository, a monitor. */
	export interface ComposerChip {
		id: string;
		/** What it stands for, when its id does not say: it then drags as that. */
		ref?: import("../../../src/entity/index.ts").EntityRef;
		label: string;
		/** Said before the label in a lighter tone: "Canvas", "Repository". */
		kind?: string;
		icon?: IconName;
		/**
		 * A repository a new project gets a worktree of: where it starts, a button inside the chip; `open` while its popover
		 * is. `reading`: the message only reads it (Ask), and the button names the branch read.
		 */
		branch?: { label: string; open: boolean; reading?: boolean };
		/** Shown in the accent tone: the page the message is about ("This doc"). */
		accent?: boolean;
		/** Attached from elsewhere in the workspace, not part of the chat's place: a dashed chip with a link, "from Docs". */
		linked?: { from: string };
		/** Stays on every message (the chat's own place): no remove button. */
		fixed?: boolean;
		/** It has a choice to make again (a conversation's range): clicking its name reopens it (`onopen`). */
		choose?: boolean;
		/**
		 * How much of the model's context it takes, said short ("3.2k" tokens), and why when the agent would get none
		 * of it (`hidden`: "not yours to open"). Comes from the caller (`POST …/context/preview`); the chip only shows it.
		 */
		size?: { label: string; title?: string; hidden?: boolean };
	}
</script>

<script lang="ts">
	/* The context row of a composer: a chip per thing the message reads, and "+" to add more. */
	import { ENTITY_KINDS, type EntityKind, type EntityRef } from "../../../src/entity/index.ts";
	import Icon from "../../Icon.svelte";
	import ResourceChip from "../../resource/ResourceChip.svelte";
	import { kindWord } from "../../resource/view.ts";

	interface Props {
		chips: ComposerChip[];
		onremove?: (id: string) => void;
		/** A chip with a choice (`choose`) was clicked. */
		onopen?: (id: string) => void;
		/** "+" at the end of the row: what else to add, hung from the button. */
		onadd?: (anchor: HTMLElement) => void;
		/** The label of "+" when the row is empty: "Drag in docs, files, prototypes, projects, research". */
		addLabel?: string;
		/** A chip's branch button was pressed: its popover hangs from `anchor`. */
		onbranch?: (id: string, anchor: HTMLElement) => void;
		/** Said after the chips: "and 3 more". */
		note?: string;
		/** Offered, not added: a dashed "+ name" each, added when clicked (`onsuggest`). */
		suggested?: { id: string; label: string }[];
		onsuggest?: (id: string) => void;
		/** Something is dragged over the composer that it takes as context. */
		dropping?: boolean;
		/** What the hint says while something is dragged over. */
		dropLabel?: string;
		disabled?: boolean;
	}

	let { chips, onremove, onopen, onadd, addLabel, onbranch, note, suggested = [], onsuggest, dropping = false, dropLabel = "Drop to add as context", disabled = false }: Props = $props();

	/** A chip's id is its reference's key (`doc:<id>`), so it drags as that; one that is not (a page's own) stays put. */
	function chipRef(chip: ComposerChip): EntityRef | undefined {
		if (chip.ref) return chip.ref;
		const at = chip.id.indexOf(":");
		const kind = chip.id.slice(0, at);
		if (at < 0 || !(ENTITY_KINDS as readonly string[]).includes(kind)) return undefined;
		return { kind: kind as EntityKind, id: chip.id.slice(at + 1).split("@")[0]!, label: chip.label };
	}

	/** What the chip says after its name: its own word, else its kind ("doc", "upload"); a repository says its branch instead. */
	function chipKind(chip: ComposerChip, ref: EntityRef | undefined): { word?: string; icon?: IconName } {
		if (chip.linked) return { word: `from ${chip.linked.from}` };
		// A chip with a choice says it in its label ("#design · last 50"): no kind word to crowd it.
		if (chip.branch || chip.fixed || chip.accent || chip.choose) return {};
		if (chip.kind) return { word: chip.kind };
		return ref ? kindWord(ref, chip.label) : {};
	}
</script>

<div class="flex min-w-0 flex-wrap items-center gap-2" data-composer-chips>
	{#each chips as chip (chip.id)}
		{@const ref = chipRef(chip)}
		{@const kind = chipKind(chip, ref)}
		<ResourceChip
			{ref}
			label={chip.label}
			icon={chip.linked ? "link" : (kind.icon ?? chip.icon)}
			note={kind.word}
			open={!!chip.branch?.open}
			tone={chip.accent ? "accent" : chip.linked ? "linked" : "default"}
			title={chip.linked ? `${chip.label}: attached as a link from ${chip.linked.from}; it stays where it is` : chip.label}
			removable={!!onremove && !disabled && !chip.fixed}
			onremove={() => onremove?.(chip.id)}
			onopen={chip.choose && onopen && !disabled ? () => onopen(chip.id) : undefined}
			class="min-w-0 flex-none"
			data-composer-chip-choose={chip.choose ? "" : undefined}
			data-composer-chip={chip.id}
			data-composer-linked={chip.linked ? chip.linked.from : undefined}
		>
			{#snippet trailing()}
				{#if chip.size}
					<span class={["flex-none font-mono text-(length:--text-sm)/(--lh) tabular-nums", "text-(--text-2)", chip.size.hidden && "line-through"]} title={chip.size.title} data-composer-chip-size={chip.size.label}>{chip.size.label}</span>
				{/if}
				{#if chip.branch}
					<button
						type="button"
						draggable="false"
						aria-haspopup="dialog"
						aria-expanded={chip.branch.open}
						aria-label="{chip.branch.reading ? 'Branch to read in' : 'Where the project starts in'} {chip.label}: {chip.branch.label}"
						data-tip={chip.branch.reading ? "The branch it reads" : "Where the project starts"}
						class="-ml-1 inline-flex h-6 min-w-0 items-center gap-1 rounded-(--r-2) border-none bg-transparent px-1 font-mono text-(length:--text-sm)/(--lh) text-(--text-2) hover:bg-(--press) hover:text-fg"
						data-composer-chip-branch={chip.branch.label}
						onclick={(event) => onbranch?.(chip.id, event.currentTarget)}
					>
						<span class="max-w-[160px] truncate">{chip.branch.label}</span>
					</button>
				{/if}
			{/snippet}
		</ResourceChip>
	{/each}
	{#if note}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-composer-chips-note>{note}</span>{/if}
	{#if suggested.length && onsuggest && !disabled}
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Suggested:</span>
		{#each suggested as chip (chip.id)}
			<button
				type="button"
				title="Add {chip.label}"
				class="inline-flex h-7 min-w-0 flex-none items-center gap-1 rounded-(--r-2) border border-dashed border-line-strong bg-transparent px-2 text-(length:--text-sm)/(--lh) text-(--text-2) hover:bg-(--hover) hover:text-fg"
				data-composer-suggest={chip.id}
				onclick={() => onsuggest(chip.id)}><Icon name="plus" size={12} class="flex-none" /><span class="max-w-[160px] truncate">{chip.label}</span></button
			>
		{/each}
	{/if}
	{#if dropping}
		<span class="[:root[data-drag-layer]_&]:hidden inline-flex min-h-7 min-w-0 max-w-full items-center gap-1.5 rounded-(--r-2) border border-dashed border-accent-text bg-accent-subtle px-2 py-1 text-(length:--text-sm)/(--lh) font-medium text-accent-text" data-composer-drop-hint><Icon name="plus" size={12} class="flex-none" /><span class="min-w-0">{dropLabel}</span></span>
	{:else if onadd && !disabled}
		<button
			type="button"
			aria-label={addLabel ?? "Add context"}
			title={addLabel ?? "Add context"}
			class={["inline-flex h-7 flex-none items-center gap-1 rounded-(--r-2) border border-dashed border-line-strong bg-transparent text-(length:--text-sm)/(--lh) text-(--text-2) hover:bg-(--hover) hover:text-fg", chips.length === 0 && addLabel ? "px-2" : "w-7 justify-center"]}
			data-composer-chip-add
			onclick={(event) => onadd(event.currentTarget)}
		>
			<Icon name="plus" size={12} />{#if chips.length === 0 && addLabel}<span>{addLabel}</span>{/if}
		</button>
	{/if}
</div>
