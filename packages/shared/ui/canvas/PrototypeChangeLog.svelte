<script lang="ts">
	/*
	 * What a round of a prototype did on purpose and what it left as it is in the app: "Deliberately changed" (what, and
	 * why) and "Left untouched" (stays as in the app). Under the screens of a prototype's page and its review.
	 */
	interface Props {
		/** The round it is the log of. */
		round: number;
		changed: { what: string; why: string }[];
		untouched: { what: string; note?: string }[];
	}

	let { round, changed, untouched }: Props = $props();
</script>

{#if changed.length || untouched.length}
	<section class="mt-4 flex flex-col gap-3 rounded-lg border border-line p-3 text-(length:--text-sm)/(--lh)" data-change-log>
		<h2 class="m-0 text-(length:--text-md)/(--lh) font-medium">Change log, round {round}</h2>
		{#if changed.length}
			<div>
				<h3 class="m-0 mb-1 text-(length:--text-sm)/(--lh) font-medium">Deliberately changed</h3>
				<ul class="m-0 flex list-disc flex-col gap-1 pl-5">
					{#each changed as item, i (i)}<li><span>{item.what}</span> <span class="text-(--text-2)">— {item.why}</span></li>{/each}
				</ul>
			</div>
		{/if}
		{#if untouched.length}
			<div>
				<h3 class="m-0 mb-1 text-(length:--text-sm)/(--lh) font-medium">Left untouched <span class="font-normal text-(--text-2)">(stays as in the app)</span></h3>
				<ul class="m-0 flex list-disc flex-col gap-1 pl-5">
					{#each untouched as item, i (i)}<li><span>{item.what}</span>{#if item.note} <span class="text-(--text-2)">— {item.note}</span>{/if}</li>{/each}
				</ul>
			</div>
		{/if}
	</section>
{/if}
