<script lang="ts" module>
	/** One screen of a prototype's page, as its card shows it. */
	export interface PrototypeCard {
		id: string;
		name: string;
		src: string;
		/** Compared with the round before: "Reworked", "Carried over", "New"; none on a first round. */
		badge?: "Reworked" | "Carried over" | "New" | null;
		/** The capture of the page as it is today: the reference the other screens are compared with. */
		capture?: boolean;
		/** The round is being made and this screen is reworked from this many comments: a placeholder, not its picture. */
		reworking?: number | null;
		/** Open comments on it (not replies). */
		comments: number;
		kept: boolean;
	}
</script>

<script lang="ts">
	/*
	 * A screen in a prototype's grid: its picture with a badge saying what the round did to it, its name, its comment
	 * count (💬 N, or 💬+ to add the first) and Kept / Not kept. A screen that is not kept is dimmed; one being reworked
	 * shows a placeholder until the round is in. The comments popover hangs off the card (`popover`).
	 */
	import type { Snippet } from "svelte";
	import { plural } from "../../src/format.ts";
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";

	interface Props {
		card: PrototypeCard;
		/** Comments can be written and Kept toggled (the newest round, with the right to edit). */
		canEdit?: boolean;
		/** Kept can be toggled (the newest round only). */
		canKeep?: boolean;
		/** Its comments popover is open. */
		commentsOpen?: boolean;
		/** A phone: a taller picture. */
		phone?: boolean;
		/** Kept / Not kept is offered; left out where screens are not kept between rounds (a goal's design). */
		keepable?: boolean;
		onopen: () => void;
		oncomments: () => void;
		onkept: (kept: boolean) => void;
		popover?: Snippet;
	}

	let { card, canEdit = true, canKeep = true, commentsOpen = false, phone = false, keepable = true, onopen, oncomments, onkept, popover }: Props = $props();

	const reworking = $derived(card.reworking !== undefined && card.reworking !== null);
</script>

<article
	class={[
		"relative flex min-w-0 flex-col rounded-(--r-3) border bg-(--panel)",
		commentsOpen ? "border-accent-text shadow-selected" : reworking ? "border-accent-text" : "border-line",
	]}
	data-screen-card={card.id}
	data-kept={card.kept ? "true" : "false"}
	data-badge={reworking ? "Reworking" : (card.badge ?? undefined)}
>
	{#if reworking}
		<div class={["grid w-full place-items-center rounded-t-(--r-3) border-b border-dashed border-line-strong bg-(--panel) text-(length:--text-sm)/(--lh) text-(--text-2)", phone ? "aspect-[4/3]" : "aspect-[16/10]"]} data-screen-reworking>
			<span class="flex flex-col items-center gap-2 px-3 text-center"><Spinner size={16} />Reworking from {plural(card.reworking ?? 0, "comment")}</span>
		</div>
	{:else}
		<button type="button" class="relative block w-full cursor-pointer overflow-hidden rounded-t-(--r-3) border-none bg-transparent p-0" aria-label={`Open ${card.name}`} data-screen-open={card.id} onclick={onopen}>
			<img src={card.src} alt="" loading="lazy" class={["block w-full border-b border-line object-cover object-left-top", phone ? "aspect-[4/3]" : "aspect-[16/10]", !card.kept && "opacity-50 grayscale"]} />
			{#if card.capture}<span class="absolute bottom-1.5 left-1.5 inline-flex h-6 items-center rounded-(--r-2) bg-(--panel) px-1.5 text-(length:--text-sm)/(--lh) font-medium text-fg" data-screen-capture>As it is today</span>{/if}
			{#if card.badge}
				<span class={["absolute left-1.5 top-1.5 inline-flex h-6 items-center rounded-(--r-2) px-1.5 text-(length:--text-sm)/(--lh) font-medium", card.badge === "Carried over" ? "bg-(--panel) text-fg" : "bg-info-bg text-info-text"]} data-screen-badge>{card.badge}</span>
			{/if}
		</button>
	{/if}
	<div class={["flex min-h-12 min-w-0 items-center gap-2 py-1.5 pl-3 pr-1.5", !card.kept && !reworking && "opacity-60"]}>
		<span class="min-w-0 flex-1 truncate text-(length:--text-md)/(--lh) font-semibold" title={card.name}>{card.name}</span>
		{#if !reworking}
			{#if card.comments || canEdit}
				<button
					type="button"
					aria-expanded={commentsOpen}
					aria-label={card.comments ? `${plural(card.comments, "comment")} on ${card.name}` : `Comment on ${card.name}`}
					class={[
						"inline-flex h-8 flex-none items-center gap-2 rounded-(--r-2) border-none px-2 text-(length:--text-sm)/(--lh)",
						commentsOpen ? "bg-(--accent-soft) font-medium text-accent-text" : card.comments ? "bg-transparent font-medium text-accent-text hover:bg-(--hover)" : "bg-transparent text-(--text-2) hover:bg-(--hover) hover:text-fg",
					]}
					data-tip={card.comments ? "Show its comments" : canEdit ? "Comment on it" : undefined}
					data-screen-comments-button={card.id}
					onclick={oncomments}
				>
					{#if card.comments}<Icon name="message-square" size={16} />{card.comments}{:else}No comments{/if}
				</button>
			{/if}
			{#if keepable}
			<button
				type="button"
				aria-pressed={card.kept}
				disabled={!canKeep}
				title={card.kept ? "Kept: click to leave it out of the next round" : "Not kept: click to keep it"}
				class={["inline-flex h-8 flex-none items-center gap-1.5 rounded-(--r-2) border-none bg-transparent px-2 text-(length:--text-sm)/(--lh) disabled:cursor-default", card.kept ? "text-fg" : "text-(--text-2)", canKeep && "hover:bg-(--hover)"]}
				data-screen-kept={card.id}
				onclick={() => onkept(!card.kept)}
			>
				{#if card.kept}<Icon name="check" size={14} class="text-ok-text" />Kept{:else}<Icon name="ban" size={14} />Not kept{/if}
			</button>
			{/if}
		{/if}
	</div>
	{@render popover?.()}
</article>
