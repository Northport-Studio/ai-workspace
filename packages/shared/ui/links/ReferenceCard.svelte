<script lang="ts" module>
	export type ReferenceCardTone = "neutral" | "info" | "ok" | "warn" | "danger" | "done";

	/** What a card of a referenced thing shows: a pull request, a task, a doc section, a project. */
	export interface ReferenceCardProps {
		/** `task`, `pr`, `doc-section`…: kept on the card as `data-reference-card`. */
		kind: string;
		icon: import("../icons.ts").IconName;
		/** "Pull request", "Task", "Doc section". */
		kindLabel: string;
		title: string;
		/** Where the card opens; null: it is not a link. */
		href?: string | null;
		/** A link outside the app (GitHub) opens in a new tab. */
		external?: boolean;
		state?: { label: string; tone: ReferenceCardTone } | null;
		/** Short facts after the state: "T-42", "Alex Kim", "+120 −30". */
		details?: readonly string[];
		/** A doc section's first lines. */
		lines?: readonly string[];
		/** One action next to the title (Review for a pull request). */
		action?: { label: string; href: string; external?: boolean } | null;
		/** Still being read: the title shows, the rest waits. */
		loading?: boolean;
		/** It could not be read (deleted, or not the reader's to see). */
		missing?: boolean;
	}
</script>

<script lang="ts">
	/*
	 * A live card for a thing a message (or any text) references: what it is, its state now, a few facts, and for a doc
	 * section its first lines. Stateless: the caller reads the thing and passes what to show.
	 */
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	let { kind, icon, kindLabel, title, href = null, external = false, state: shown = null, details = [], lines = [], action = null, loading = false, missing = false }: ReferenceCardProps = $props();

	const TONES: Record<ReferenceCardTone, string> = {
		neutral: "bg-(--hover) text-(--text-2)",
		info: "bg-info-bg text-info-text",
		ok: "bg-ok-bg text-ok-text",
		warn: "bg-warn-bg text-warn-text",
		danger: "bg-danger-bg text-danger-text",
		done: "bg-accent-subtle text-accent-text",
	};
</script>

<div class="flex w-full max-w-[440px] flex-col gap-1 rounded-(--r-2) border border-line bg-(--panel) px-3 py-2" data-reference-card={kind} aria-busy={loading || undefined}>
	<div class="flex min-w-0 items-center gap-2">
		<Icon name={icon} size={14} class="shrink-0 text-(--text-2)" />
		{#if href}
			<a class="min-w-0 flex-1 truncate text-(length:--text-md)/(--lh) font-medium text-fg hover:underline" {href} target={external ? "_blank" : undefined} rel={external ? "noopener noreferrer" : undefined}>{title}</a>
		{:else}
			<span class="min-w-0 flex-1 truncate text-(length:--text-md)/(--lh) font-medium text-fg">{title}</span>
		{/if}
		{#if action}
			<a class="shrink-0 rounded-(--r-2) border border-line px-2 py-0.5 text-(length:--text-sm)/(--lh) text-fg hover:bg-(--hover)" href={action.href} target={action.external ? "_blank" : undefined} rel={action.external ? "noopener noreferrer" : undefined}>{action.label}</a>
		{/if}
	</div>
	<div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-(length:--text-sm)/(--lh) text-(--text-2)">
		<span>{kindLabel}</span>
		{#if missing}
			<span>· Not available</span>
		{:else if loading}
			<span>· Loading…</span>
		{:else}
			{#if shown}<span class={cx("rounded-full px-1.5 py-px font-medium", TONES[shown.tone])} data-reference-state>{shown.label}</span>{/if}
			{#each details as detail, i (i)}<span class="truncate tabular-nums">{detail}</span>{/each}
		{/if}
	</div>
	{#if lines.length && !loading && !missing}
		<div class="border-l-2 border-line pl-2 text-(length:--text-sm)/(--lh) text-(--text-2)">
			{#each lines as line, i (i)}<p class="truncate">{line}</p>{/each}
		</div>
	{/if}
</div>
