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
		/** One chip standing for several ("3 Pinned"): a click lists them, each with its own remove (and branch) button. */
		group?: ComposerChip[];
		/** Attached from elsewhere in the workspace, not part of the chat's place: a dashed chip with a link, "from Docs". */
		linked?: { from: string };
		/** Stays on every message (the chat's own place): no remove button. */
		fixed?: boolean;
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
		/** "+" at the end of the row: what else to add, hung from the button. */
		onadd?: (anchor: HTMLElement) => void;
		/** The label of "+" when the row is empty: "Drag in docs, files, prototypes, projects, research". */
		addLabel?: string;
		/** A chip's branch button was pressed: its popover hangs from `anchor`. */
		onbranch?: (id: string, anchor: HTMLElement) => void;
		/** Said after the chips: "and 3 more". */
		note?: string;
		/** Something is dragged over the composer that it takes as context. */
		dropping?: boolean;
		/** What the hint says while something is dragged over. */
		dropLabel?: string;
		disabled?: boolean;
	}

	let { chips, onremove, onadd, addLabel, onbranch, note, dropping = false, dropLabel = "Drop to add as context", disabled = false }: Props = $props();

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
		if (chip.branch || chip.fixed || chip.accent) return {};
		if (chip.kind) return { word: chip.kind };
		return ref ? kindWord(ref, chip.label) : {};
	}

	/** The group chip whose list is open. */
	let open = $state<string | null>(null);
</script>

<div class="flex min-w-0 flex-wrap items-center gap-2" data-composer-chips>
	{#each chips as chip (chip.id)}
		{#if chip.group}
			<span class="relative inline-flex flex-none" data-composer-chip={chip.id} data-composer-group>
				<button
					type="button"
					aria-haspopup="dialog"
					aria-expanded={open === chip.id}
					class={["inline-flex h-8 items-center gap-2 rounded-control border px-2 text-small text-fg hover:bg-surface-hover", open === chip.id ? "border-fg-muted bg-surface-active" : "border-gray-9 bg-bg-subtle"]}
					onclick={() => (open = open === chip.id ? null : chip.id)}
				>
					<Icon name="pin" size={16} class="flex-none" />{chip.label}<Icon name="chevron-down" size={14} class="flex-none text-fg-muted" />
				</button>
				{#if open === chip.id}
					<div role="dialog" aria-label={chip.label} class="absolute left-0 top-8 z-20 flex w-72 max-w-[80vw] flex-col gap-0.5 rounded-panel border border-line bg-bg p-1 shadow-overlay" data-composer-group-list>
						{#each chip.group as member (member.id)}
							<div class="flex min-w-0 items-center gap-1.5 rounded-control px-1.5 py-1 text-small hover:bg-surface-hover" data-composer-group-item={member.id}>
								{#if member.icon}<Icon name={member.icon} size={14} class="flex-none opacity-70" />{/if}
								<span class="min-w-0 flex-1 truncate" title={member.label}>{member.label}</span>
								{#if member.branch}
									<button type="button" class="inline-flex h-6 min-w-0 items-center gap-1 rounded-control border border-line bg-transparent px-1.5 font-mono text-small text-fg hover:bg-surface-hover" data-composer-chip-branch={member.branch.label} aria-label="{member.branch.reading ? 'Branch to read in' : 'Where the project starts in'} {member.label}: {member.branch.label}" onclick={(event) => onbranch?.(member.id, event.currentTarget)}>
										<Icon name="branch" size={12} class="flex-none text-fg-muted" /><span class="max-w-[110px] truncate">{member.branch.label}</span>
									</button>
								{/if}
								{#if onremove && !disabled}
									<button type="button" aria-label="Remove {member.label} from this message" title="Remove for this message (stays pinned)" class="grid size-6 flex-none place-items-center rounded-control border-none bg-transparent text-current opacity-70 hover:opacity-100" onclick={() => onremove(member.id)}><Icon name="close" size={12} /></button>
								{/if}
							</div>
						{/each}
					</div>
				{/if}
			</span>
		{:else}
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
			class="min-w-0 flex-none"
			data-composer-chip={chip.id}
			data-composer-linked={chip.linked ? chip.linked.from : undefined}
		>
			{#snippet trailing()}
				{#if chip.branch}
					<button
						type="button"
						draggable="false"
						aria-haspopup="dialog"
						aria-expanded={chip.branch.open}
						aria-label="{chip.branch.reading ? 'Branch to read in' : 'Where the project starts in'} {chip.label}: {chip.branch.label}"
						data-tip={chip.branch.reading ? "The branch it reads" : "Where the project starts"}
						class="-ml-1 inline-flex h-6 min-w-0 items-center gap-1 rounded-control border-none bg-transparent px-1 font-mono text-small text-fg-muted hover:bg-surface-active hover:text-fg"
						data-composer-chip-branch={chip.branch.label}
						onclick={(event) => onbranch?.(chip.id, event.currentTarget)}
					>
						<span class="max-w-[160px] truncate">{chip.branch.label}</span>
					</button>
				{/if}
			{/snippet}
		</ResourceChip>
		{/if}
	{/each}
	{#if note}<span class="text-small text-fg-muted" data-composer-chips-note>{note}</span>{/if}
	{#if dropping}
		<span class="[:root[data-drag-layer]_&]:hidden inline-flex min-h-7 min-w-0 max-w-full items-center gap-1.5 rounded-control border border-dashed border-accent-text bg-accent-subtle px-2 py-1 text-small font-medium text-accent-text" data-composer-drop-hint><Icon name="plus" size={12} class="flex-none" /><span class="min-w-0">{dropLabel}</span></span>
	{:else if onadd && !disabled}
		<button
			type="button"
			aria-label={addLabel ?? "Add context"}
			title={addLabel ?? "Add context"}
			class={["inline-flex h-7 flex-none items-center gap-1 rounded-control border border-dashed border-line-strong bg-transparent text-small text-fg-muted hover:bg-surface-hover hover:text-fg", chips.length === 0 && addLabel ? "px-2" : "w-7 justify-center"]}
			data-composer-chip-add
			onclick={(event) => onadd(event.currentTarget)}
		>
			<Icon name="plus" size={12} />{#if chips.length === 0 && addLabel}<span>{addLabel}</span>{/if}
		</button>
	{/if}
</div>
