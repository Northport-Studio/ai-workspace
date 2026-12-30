<script lang="ts" module>
	import { KIND_GLYPH, KIND_LABEL, TEXT_KINDS, type TableEdit, type TextKind } from "@yard/shared/doc";

	export interface BlockMenuTarget {
		/** What the block is now; null for one that is not text (a divider, an attachment). */
		kind: TextKind | null;
		/** Set for a table: how many rows and columns it has. */
		table?: { rows: number; columns: number } | null;
		/** Set for an image, a file, a link card or a reference card. */
		attachment: "image" | "file" | "link" | "reference" | null;
		/** A reference card (`card`), or a paragraph that is nothing but one mention (`inline`): each can be shown as the other. */
		reference?: "card" | "inline" | null;
		/** A paragraph that is nothing but a web link: it can be shown as a card. */
		linkOnly: boolean;
		canMoveUp: boolean;
		canMoveDown: boolean;
		/** Files can be uploaded into this document. */
		canAttach: boolean;
		/** Blocks and repositories can be referenced from this document. */
		canReference?: boolean;
	}
</script>

<script lang="ts">
	import { cx, Icon, Menu, MenuDivider, MenuItem } from "@yard/shared/ui";

	interface Props {
		/** The block handle the menu hangs off. */
		anchor: HTMLElement | null;
		target: BlockMenuTarget;
		onturn: (kind: TextKind) => void;
		/** Add a row or a column at the end of a table, or take the last one away. */
		ontable?: (edit: TableEdit) => void;
		/** A link paragraph becomes a card, or a card a paragraph. */
		oncard: () => void;
		/** Open an image or a link, download a file. */
		onopen: () => void;
		onattach: () => void;
		/** A reference card becomes a mention in a line of text, or such a line a card. */
		onreference?: () => void;
		/** Pick a block or a repository to reference below this block. */
		onpick?: (scope: "block" | "repo") => void;
		onduplicate: () => void;
		onmove: (direction: -1 | 1) => void;
		ondelete: () => void;
		onclose: () => void;
	}

	let { anchor, target, onturn, ontable, oncard, onopen, onattach, onreference, onpick, onduplicate, onmove, ondelete, onclose }: Props = $props();

	let turning = $state(false); // ui-state: the menu shows the turn-into choices
	let body = $state<HTMLDivElement>(); // ui-state: the menu body's element

	// The other list of choices replaced the one that had focus.
	$effect(() => {
		void turning;
		const first = body?.querySelector<HTMLElement>('[role^="menuitem"]:not([disabled])');
		queueMicrotask(() => first?.focus());
	});

	const OPEN = { image: "Open image", file: "Download", link: "Open link", reference: "Open" };
</script>

{#snippet glyph(text: string)}
	<!-- Letters in the mono face; the marks (bullet, box, quote) larger, as they are drawn in a note. -->
	<span class={cx("grid h-[20px] w-[24px] flex-none place-items-center rounded-(--r-2) bg-(--press) text-(--text-2)", /^[\w.<>/]+$/.test(text) ? "font-mono text-(length:--text-sm)/(--lh)" : "text-(length:--text-sm)/(--lh) leading-none")} aria-hidden="true">{text}</span>
{/snippet}

<Menu {anchor} placement="bottom-start" width={216} label="Block options" {onclose}>
	<div bind:this={body} class="contents">
		{#if turning}
			<!-- Choosing a row here closes the menu; going back does not. -->
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
			<div class="contents" onclick={(event) => event.stopPropagation()}>
				<MenuItem onselect={() => (turning = false)}>
					{#snippet leading()}<span class="grid w-[24px] flex-none place-items-center text-(--text-2)" aria-hidden="true"><Icon name="chevron-left" size={16} /></span>{/snippet}
					<span class="text-(--text-2)">Turn into</span>
				</MenuItem>
			</div>
			<MenuDivider />
			{#each TEXT_KINDS as kind (kind)}
				<MenuItem checked={target.kind === kind} onselect={() => onturn(kind)}>
					{#snippet leading()}{@render glyph(KIND_GLYPH[kind])}{/snippet}
					{KIND_LABEL[kind]}
				</MenuItem>
			{/each}
		{:else}
			{#if target.kind}
				<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
				<div class="contents" onclick={(event) => event.stopPropagation()}>
					<MenuItem onselect={() => (turning = true)}>
						<span class="flex items-center gap-[8px]">
							<span class="min-w-0 flex-1">Turn into</span>
							<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{KIND_LABEL[target.kind]}</span>
							<Icon name="chevron-right" size={16} class="flex-none text-(--text-2)" />
						</span>
					</MenuItem>
				</div>
			{/if}
			{#if target.table}
				<MenuItem onselect={() => ontable?.("addRow")}>Add row</MenuItem>
				<MenuItem onselect={() => ontable?.("addColumn")}>Add column</MenuItem>
				<MenuItem disabled={target.table.rows < 2} onselect={() => ontable?.("deleteRow")}>Delete last row</MenuItem>
				<MenuItem disabled={target.table.columns < 2} onselect={() => ontable?.("deleteColumn")}>Delete last column</MenuItem>
				<MenuDivider />
			{/if}
			{#if target.linkOnly}
				<MenuItem onselect={oncard}>Show as card</MenuItem>
			{/if}
			{#if target.attachment}
				<MenuItem onselect={onopen}>{OPEN[target.attachment]}</MenuItem>
				{#if target.attachment === "link"}
					<MenuItem onselect={oncard}>Show as link</MenuItem>
				{/if}
			{/if}
			{#if target.reference}
				<MenuItem onselect={() => onreference?.()}>{target.reference === "card" ? "Show inline" : "Show as card"}</MenuItem>
			{/if}
			{#if target.canAttach}
				<MenuItem onselect={onattach}>{target.canReference ? "Reference an image or file below…" : "Attach image or file below…"}</MenuItem>
			{/if}
			{#if target.canReference}
				<MenuItem onselect={() => onpick?.("block")}>Reference a block below…</MenuItem>
				<MenuItem onselect={() => onpick?.("repo")}>Mention a repository below…</MenuItem>
			{/if}
			<MenuDivider />
			<MenuItem onselect={onduplicate}>Duplicate</MenuItem>
			<MenuItem disabled={!target.canMoveUp} onselect={() => onmove(-1)}>Move up</MenuItem>
			<MenuItem disabled={!target.canMoveDown} onselect={() => onmove(1)}>Move down</MenuItem>
			<MenuDivider />
			<MenuItem tone="danger" onselect={ondelete}>Delete</MenuItem>
		{/if}
	</div>
</Menu>
