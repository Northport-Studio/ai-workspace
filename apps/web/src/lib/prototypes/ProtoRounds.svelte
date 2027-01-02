<!--
	A prototype's rounds, newest first (A47): each with its screens and open comments; a press opens it. Under the one
	looked at, what it changed and why and what it kept, as the round says, and its screens against the round before.
	Stateless.
-->
<script lang="ts">
	import { plural } from "@yard/shared";
	import { Icon } from "@yard/shared/ui";
	import type { ProtoRound } from "@yard/shared/objects";
	import type { RoundRow, ScreenChange } from "./proto-review.svelte.ts";

	interface Props {
		rounds: readonly RoundRow[];
		current: number | null;
		said: ProtoRound["changes"] | null;
		screens: readonly ScreenChange[];
		onpick?: (round: number) => void;
		onscreen?: (id: string) => void;
	}

	let { rounds, current, said, screens, onpick, onscreen }: Props = $props();

	const ST_WORD = { a: "Added", m: "Changed", d: "Removed" } as const;
	const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : null);
</script>

<ol class="rounds" aria-label="Rounds" data-proto-rounds>
	{#each rounds as r (r.round)}
		{@const on = r.round === current}
		<li class="round" class:on>
			<button type="button" class="pick" aria-current={on ? "true" : undefined} onclick={() => onpick?.(r.round)} data-proto-round={r.round}>
				<b>Round {r.round}</b>
				{#if day(r.createdAt)}<span class="p-c3 when">{day(r.createdAt)}</span>{/if}
				<span class="p-c3 meta">{plural(r.screens, "screen")}{r.comments ? ` · ${plural(r.comments, "open comment")}` : ""}</span>
				{#if r.summary && !on}<span class="p-c3 meta p-ell">{r.summary}</span>{/if}
			</button>
			{#if on && (said?.changed.length || said?.untouched.length || screens.length)}
				<div class="changes" data-proto-changes>
					{#each said?.changed ?? [] as c, i (i)}
						<div class="line">
							<Icon name="pencil" size="xs" />
							<span class="text">{c.what}<span class="p-c3">{c.why}</span>{#if c.screens?.length}<button type="button" class="see" onclick={() => onscreen?.(c.screens![0]!)}>Show it</button>{/if}</span>
						</div>
					{/each}
					{#each said?.untouched ?? [] as u, i (i)}
						<div class="line"><Icon name="check" size="xs" /><span class="text">{u.what}<span class="p-c3">{u.note ?? "left as in the app"}</span></span></div>
					{/each}
					{#if screens.length}
						<div class="p-changes">
							{#each screens as s (s.id + s.st)}
								<button type="button" class="p-change" disabled={s.st === "d"} onclick={() => onscreen?.(s.id)}>
									<span class="p-change-st {s.st}">{s.st.toUpperCase()}</span>
									<span class="p-change-name">{s.name}</span>
									<span class="p-change-dir">{ST_WORD[s.st]}</span>
								</button>
							{/each}
						</div>
					{/if}
				</div>
			{/if}
		</li>
	{/each}
</ol>

<style>
	.rounds {
		list-style: none;
		margin: 0;
		padding: 0;
		flex: 1;
		min-height: 0;
		overflow: auto;
	}
	.round {
		border-bottom: 1px solid var(--line);
	}
	.pick {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: 2px 8px;
		width: 100%;
		padding: 10px 14px;
		border: 0;
		background: none;
		color: inherit;
		text-align: left;
		cursor: pointer;
	}
	.pick:hover {
		background: var(--hover);
	}
	.on .pick {
		background: var(--select-soft);
	}
	.meta {
		grid-column: 1 / -1;
	}
	.changes {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 10px 14px 12px;
	}
	.line {
		display: flex;
		gap: 8px;
		align-items: baseline;
	}
	.text {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		min-width: 0;
	}
	.see {
		padding: 0;
		border: 0;
		background: none;
		color: var(--accent-text);
		cursor: pointer;
	}
	.see:hover {
		text-decoration: underline;
	}
	.p-change {
		width: 100%;
		border: 0;
		background: none;
		color: inherit;
		text-align: left;
	}
	.p-change:not(:disabled) {
		cursor: pointer;
	}
</style>
