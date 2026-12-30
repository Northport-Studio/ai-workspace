<!--
	A prototype's rounds and the Changes of the one looked at (A47). Rounds lists each, newest first: its screens,
	length, comments and what it changed first; a press opens it. Changes says what the round changed and why and what
	it kept, as the round's `changes` says; a round that does not say shows its screens against the round before
	(added, changed, removed). Stateless.
-->
<script lang="ts">
	import { EmptyState, Icon } from "@yard/shared/ui";
	import type { ProtoRound } from "@yard/shared/objects";
	import type { ScreenChange } from "./proto-review.svelte.ts";
	import { clock } from "./prototypes-list.svelte.ts";

	interface Props {
		view: "rounds" | "changes";
		rounds: readonly { round: number; screens: number; durationMs: number; comments: number; createdAt: string | null; summary: string | null }[];
		current: number | null;
		said: ProtoRound["changes"] | null;
		screens: readonly ScreenChange[];
		onpick?: (round: number) => void;
		onscreen?: (id: string) => void;
	}

	let { view, rounds, current, said, screens, onpick, onscreen }: Props = $props();

	const ST_WORD = { a: "Added", m: "Changed", d: "Removed" } as const;
	const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : null);
</script>

{#if view === "rounds"}
	<ol class="p-steps rounds" aria-label="Rounds" data-proto-rounds>
		{#each rounds as r (r.round)}
			<li>
				<button type="button" class="p-step round" class:is-current={r.round === current} aria-current={r.round === current ? "true" : undefined} onclick={() => onpick?.(r.round)} data-proto-round={r.round}>
					<span class="p-step-ic"><b>{r.round}</b></span>
					<span class="p-step-text">
						<span class="name">Round {r.round}{r.round === current ? " · looking at it" : ""}</span>
						<span class="p-c3">{r.screens} screen{r.screens === 1 ? "" : "s"} · {clock(r.durationMs)}{r.comments ? ` · ${r.comments} comment${r.comments === 1 ? "" : "s"}` : ""}</span>
						{#if r.summary}<span class="p-c3 p-ell">{r.summary}</span>{/if}
					</span>
					{#if day(r.createdAt)}<span class="p-step-time">{day(r.createdAt)}</span>{/if}
				</button>
			</li>
		{/each}
	</ol>
{:else}
	<div class="changes" data-proto-changes>
		{#if said && (said.changed.length || said.untouched.length)}
			{#if said.changed.length}
				<h3 class="p-field-label">Changed on purpose</h3>
				<div class="p-changes">
					{#each said.changed as c, i (i)}
						<div class="p-change said">
							<span class="p-change-st m">M</span>
							<span class="text"><span class="p-change-name">{c.what}</span><span class="p-c3">{c.why}</span></span>
							{#if c.screens?.length}<button type="button" class="p-badge outline" onclick={() => onscreen?.(c.screens![0]!)}>{c.screens.length} screen{c.screens.length === 1 ? "" : "s"}</button>{/if}
						</div>
					{/each}
				</div>
			{/if}
			{#if said.untouched.length}
				<h3 class="p-field-label">Left as in the app</h3>
				<div class="p-changes">
					{#each said.untouched as u, i (i)}
						<div class="p-change said"><Icon name="check" size="xs" /><span class="text"><span class="p-change-name">{u.what}</span>{#if u.note}<span class="p-c3">{u.note}</span>{/if}</span></div>
					{/each}
				</div>
			{/if}
		{/if}
		{#if screens.length}
			<h3 class="p-field-label">Screens{said ? "" : " against the round before"}</h3>
			<div class="p-changes">
				{#each screens as s (s.id + s.st)}
					<button type="button" class="p-change" disabled={s.st === "d"} onclick={() => onscreen?.(s.id)} title={ST_WORD[s.st]}>
						<span class="p-change-st {s.st}">{s.st.toUpperCase()}</span>
						<span class="p-change-name">{s.name}</span>
						<span class="p-change-dir">{ST_WORD[s.st]}</span>
					</button>
				{/each}
			</div>
		{:else if !said}
			<EmptyState title="Nothing changed" icon="git-compare">This round has the same screens as the one before, and says no more.</EmptyState>
		{/if}
	</div>
{/if}

<style>
	.rounds {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.round {
		width: 100%;
		text-align: left;
		background: none;
		border: 0;
		cursor: pointer;
		border-radius: var(--r-2);
	}
	.round:hover {
		background: var(--hover);
	}
	.round.is-current {
		background: var(--select-soft);
	}
	.name {
		font-weight: 500;
	}
	.p-step-text {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.changes {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 8px 0;
	}
	h3 {
		margin: 4px 12px 0;
	}
	.said {
		height: auto;
		min-height: var(--row);
		align-items: flex-start;
		padding-top: 4px;
		padding-bottom: 4px;
		white-space: normal;
	}
	.text {
		display: flex;
		flex-direction: column;
		min-width: 0;
		flex: 1;
	}
	button.p-change {
		background: none;
		border: 0;
		text-align: left;
		width: 100%;
		color: inherit;
		cursor: pointer;
	}
	button.p-change:disabled {
		cursor: default;
		opacity: 0.7;
	}
</style>
