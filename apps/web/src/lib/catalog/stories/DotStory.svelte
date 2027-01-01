<script lang="ts">
	import { Dot, STATUS_TONES, type StatusTone } from "@yard/shared/ui";

	interface Props {
		tone: StatusTone;
		size: 6 | 8 | 10;
		word: string;
	}

	let { tone, size, word }: Props = $props();
</script>

<!-- The dot beside its word, as every caller draws it; then each tone at that size. -->
<div class="flex flex-col gap-4 text-(length:--text-sm)/(--lh) text-fg">
	<span class="inline-flex items-center gap-1.5"><Dot {tone} {size} />{word}</span>
	<span class="flex flex-wrap items-center gap-4 text-(--text-2)">
		{#each STATUS_TONES as each (each)}<span class="inline-flex items-center gap-1.5"><Dot tone={each} {size} />{each}</span>{/each}
	</span>
</div>
