<script lang="ts" generics="C extends KanbanCard">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import { columnCards, focusMove, liftMove, moveCard, overWip, type KanbanCard, type KanbanColumn, type KanbanSpot } from "./kanban.ts";

	interface Props {
		columns: KanbanColumn[];
		cards: C[];
		/** False refuses the column (a drop there is not offered). */
		canDrop?: (card: C, column: KanbanColumn) => boolean;
		/** A card was dropped: by pointer, or Space, arrows, Space. `index` is among the column's other cards. */
		onMove: (cardId: string, column: string, index: number) => void;
		onCollapse?: (column: string, collapsed: boolean) => void;
		/** Enter or a click on a card. */
		onOpen?: (cardId: string) => void;
		/** The card's body; the default draws `title` and `key` fields when the card has them. */
		card?: Snippet<[C]>;
		/** Buttons at the end of a column's head. */
		columnActions?: Snippet<[KanbanColumn]>;
		/** Drawn before a card in its column (a sub-header such as "Queued"); gets the card and its index. */
		before?: Snippet<[C, number]>;
		/** Drawn after a column's cards (a "Show more" button). */
		columnFoot?: Snippet<[KanbanColumn]>;
		/** The selected card (accent ring). */
		selected?: string;
		label?: string;
		class?: string;
	}

	let { columns, cards, canDrop, onMove, onCollapse, onOpen, card, columnActions, before, columnFoot, selected, label = "Board", class: klass = "" }: Props = $props();

	const DRAG = "application/x-yard-kanban-card";

	let focus = $state<KanbanSpot>({ column: 0, index: 0 }); // ui-state: the card with focus (one Tab stop)
	let lifted = $state<{ id: string; from: KanbanSpot; at: KanbanSpot } | null>(null); // ui-state: a card lifted with Space
	let dragging = $state<string | null>(null); // ui-state: a card dragged by pointer
	let over = $state<string | null>(null); // ui-state: the column a pointer drag is over
	let said = $state(""); // ui-state: the live region's last announcement
	let board = $state<HTMLElement>(); // ui-state: the board, to move focus

	const shown = $derived(lifted ? moveCard(cards, lifted.id, columns[lifted.at.column]!.id, lifted.at.index) : cards);
	const byColumn = $derived(columnCards(columns, shown));
	const liftedCard = $derived(lifted ? cards.find((c) => c.id === lifted!.id) : undefined);

	const text = (c: C, key: string) => (typeof c[key] === "string" ? (c[key] as string) : undefined);
	const allowed = (c: C | undefined, col: KanbanColumn) => !c || !canDrop || canDrop(c, col);

	function focusCard(spot: KanbanSpot) {
		focus = spot;
		queueMicrotask(() => board?.querySelector<HTMLElement>(`[data-spot="${spot.column}:${spot.index}"]`)?.focus());
	}

	function spotOf(id: string): KanbanSpot {
		for (const [ci, list] of byColumn.entries()) {
			const index = list.findIndex((c) => c.id === id);
			if (index >= 0) return { column: ci, index };
		}
		return focus;
	}

	function keydown(e: KeyboardEvent, c: C) {
		const at = spotOf(c.id);
		if (lifted) {
			if (e.key === " " || e.key === "Enter") {
				e.preventDefault();
				const { id, at: to } = lifted;
				lifted = null;
				const col = columns[to.column]!;
				said = `Dropped in ${col.title}, position ${to.index + 1}.`;
				onMove(id, col.id, to.index);
				focusCard(to);
			} else if (e.key === "Escape") {
				e.preventDefault();
				const from = lifted.from;
				lifted = null;
				said = "Move cancelled.";
				focusCard(from);
			} else {
				const sizes = columnCards(columns, cards.filter((x) => x.id !== lifted!.id)).map((l) => l.length);
				let next = liftMove(e.key, lifted.at, columns, sizes);
				while (next && !allowed(liftedCard, columns[next.column]!)) next = liftMove(e.key, next, columns, sizes);
				if (!next) return;
				e.preventDefault();
				lifted = { ...lifted, at: next };
				said = `${columns[next.column]!.title}, position ${next.index + 1}.`;
				focusCard(next);
			}
			return;
		}
		if (e.key === " ") {
			e.preventDefault();
			lifted = { id: c.id, from: at, at };
			said = `Lifted ${text(c, "title") ?? c.id}. Arrows move it, Space drops, Escape cancels.`;
		} else if (e.key === "Enter") {
			e.preventDefault();
			onOpen?.(c.id);
		} else {
			const next = focusMove(e.key, at, columns, byColumn.map((l) => l.length));
			if (!next) return;
			e.preventDefault();
			focusCard(next);
		}
	}

	function drop(e: DragEvent, col: KanbanColumn, ci: number) {
		e.preventDefault();
		const id = e.dataTransfer?.getData(DRAG) || dragging;
		over = null;
		dragging = null;
		if (!id) return;
		const body = e.currentTarget as HTMLElement;
		const rest = [...body.querySelectorAll<HTMLElement>("[data-card]")].filter((el) => el.dataset.card !== id);
		const index = rest.filter((el) => el.getBoundingClientRect().top + el.offsetHeight / 2 < e.clientY).length;
		onMove(id, col.id, index);
		focus = { column: ci, index };
	}
</script>

<div class="p-board text-(length:--text-md)/(--lh) {klass}" role="application" aria-label={label} aria-roledescription="board" bind:this={board}>
	{#each columns as col, ci (col.id)}
		{@const list = byColumn[ci] ?? []}
		{@const n = col.count ?? list.length}
		{@const full = overWip(col, list.length)}
		{@const dragged = cards.find((x) => x.id === dragging)}
		<div
			class="p-col"
			class:is-collapsed={col.collapsed}
			class:is-full={full}
			class:is-armed={!!dragging && over !== col.id && allowed(dragged, col)}
			class:is-over={over === col.id}
			role="group"
			aria-label="{col.title}, {n} cards{full ? ', over limit' : ''}{col.collapsed ? ', collapsed' : ''}"
			ondragover={(e) => {
				if (!dragging || !allowed(dragged, col) || col.collapsed) return;
				e.preventDefault();
				over = col.id;
			}}
			ondragleave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && over === col.id && (over = null)}
			ondrop={(e) => drop(e, col, ci)}
		>
			<div class="p-col-head">
				{#if onCollapse}
					<button type="button" class="p-ib xs" aria-label="{col.collapsed ? 'Expand' : 'Collapse'} {col.title}" aria-expanded={!col.collapsed} onclick={() => onCollapse(col.id, !col.collapsed)}>
						<Icon name={col.collapsed ? "chevron-right" : "chevron-down"} size={14} class="p-i" />
					</button>
				{/if}
				{#if col.icon}<Icon name={col.icon} size={14} class="p-i" />{/if}
				{col.title}
				{#if col.wip !== undefined}<span class="p-col-wip">{n} / {col.wip}{full ? " over limit" : ""}{col.note ? ` · ${col.note}` : ""}</span>{:else}<span class="p-c3">{n}{col.note ? ` · ${col.note}` : ""}</span>{/if}
				{@render columnActions?.(col)}
			</div>
			{#if col.about && !col.collapsed}<div class="p-c3 p-sm p-ell px-(--s2) pb-(--s1)" title={col.about} data-col-about>{col.about}</div>{/if}
			<div class="p-col-body">
				{#each list as c, i (c.id)}
					{@render before?.(c, i)}
					<!-- svelte-ignore a11y_click_events_have_key_events -->
					<div
						class="p-kcard"
						class:is-selected={c.id === selected || c.id === lifted?.id}
						class:is-dragging={c.id === dragging}
						role="group"
						tabindex={focus.column === ci && focus.index === i ? 0 : -1}
						aria-label={text(c, "title") ?? c.id}
						aria-roledescription={c.id === lifted?.id ? "card, lifted" : "card"}
						data-card={c.id}
						data-spot="{ci}:{i}"
						draggable="true"
						ondragstart={(e) => {
							dragging = c.id;
							e.dataTransfer?.setData(DRAG, c.id);
							if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
						}}
						ondragend={() => ((dragging = null), (over = null))}
						onfocus={() => (focus = { column: ci, index: i })}
						onkeydown={(e) => keydown(e, c)}
						onclick={() => onOpen?.(c.id)}
					>
						{#if card}
							{@render card(c)}
						{:else}
							{#if text(c, "key")}<div class="p-kcard-top"><span class="p-mono">{text(c, "key")}</span></div>{/if}
							<div class="p-kcard-title">{text(c, "title") ?? c.id}</div>
						{/if}
					</div>
				{/each}
				{@render columnFoot?.(col)}
			</div>
			{#if col.hint}<span class="p-drop-hint" aria-hidden="true"><Icon name="hand" size={14} class="p-i" />{col.hint}</span>{/if}
		</div>
	{/each}
	<div class="sr-only" aria-live="assertive">{said}</div>
</div>
