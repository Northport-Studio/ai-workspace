<script lang="ts">
	/* Prototype mode's "Specify": what the run makes, for this run only. */
	import type { Snippet } from "svelte";
	import Icon from "../../Icon.svelte";
	import { PREF_ALSO, PREF_DIRECTIONS, PREF_KINDS, PREF_LOOKS, type ComposerPrefs } from "./work.ts";

	interface Props {
		prefs: ComposerPrefs;
		/** "Left as it is, it would make …". */
		summary: string;
		onchange: (prefs: ComposerPrefs) => void;
	}

	let { prefs, summary, onchange }: Props = $props();

	const toggle = <T,>(list: readonly T[], value: T): T[] => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
	const pill = (on: boolean) => ["inline-flex h-8 items-center rounded-(--r-2) border px-2.5 text-(length:--text-sm)/(--lh)", on ? "border-accent-text bg-accent-subtle font-medium text-accent-text" : "border-line bg-bg text-fg hover:bg-(--hover)"];
	const set = $derived(!!(prefs.kind || prefs.directions || prefs.look || prefs.also.length));
</script>

{#snippet row(label: string, children: Snippet)}
	<div class="flex items-start gap-2">
		<span class="w-[86px] flex-none pt-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">{label}</span>
		<div class="flex min-w-0 flex-1 flex-wrap gap-1.5">{@render children()}</div>
	</div>
{/snippet}
{#snippet kinds()}{#each PREF_KINDS as [id, label] (id)}<button type="button" class={pill(prefs.kind === id)} aria-pressed={prefs.kind === id} data-pref-kind={id} onclick={() => onchange({ ...prefs, kind: prefs.kind === id ? undefined : id })}>{label}</button>{/each}{/snippet}
{#snippet directions()}{#each PREF_DIRECTIONS as [n, label] (n)}<button type="button" class={pill(prefs.directions === n)} aria-pressed={prefs.directions === n} data-pref-directions={n} onclick={() => onchange({ ...prefs, directions: prefs.directions === n ? undefined : n })}>{label}</button>{/each}{/snippet}
{#snippet looks()}{#each PREF_LOOKS as [id, label] (id)}<button type="button" class={pill(prefs.look === id)} aria-pressed={prefs.look === id} data-pref-look={id} onclick={() => onchange({ ...prefs, look: prefs.look === id ? undefined : id })}>{label}</button>{/each}{/snippet}
{#snippet also()}{#each PREF_ALSO as [id, label] (id)}<button type="button" class={pill(prefs.also.includes(id))} aria-pressed={prefs.also.includes(id)} data-pref-also={id} onclick={() => onchange({ ...prefs, also: toggle(prefs.also, id) })}>{label}</button>{/each}{/snippet}

<div class="flex flex-col gap-2 rounded-(--r-2) border border-line bg-bg p-2.5" data-composer-specify>
	<div class="flex items-center gap-2 text-(length:--text-sm)/(--lh)">
		<span class="font-semibold text-fg">For this run</span>
		<span class="min-w-0 flex-1 truncate text-(--text-2)">{set ? "Set for this run only" : "Nothing set: decided from context"}</span>
		<button type="button" class="flex-none rounded-(--r-2) border-none bg-transparent px-1.5 text-(length:--text-sm)/(--lh) font-medium text-fg hover:bg-(--hover)" data-specify-reset onclick={() => onchange({ also: [] })}>Reset</button>
	</div>
	{@render row("Kind", kinds)}
	{@render row("Directions", directions)}
	{@render row("Look", looks)}
	{@render row("Also show", also)}
	<p class="m-0 flex items-start gap-1.5 border-t border-line pt-2 text-(length:--text-sm)/(--lh) text-(--text-2)" data-specify-summary><Icon name="info" size={12} class="mt-0.5 flex-none" />{summary}</p>
</div>
