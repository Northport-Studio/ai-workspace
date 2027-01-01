<script lang="ts">
	/*
	 * What a failed setup step left behind, under the "Setup failed" bar: the git command, where it ran, how it ended
	 * and git's own output, folded until asked for, with Copy for sending it on.
	 */
	import type { components } from "@yard/shared/client";
	import { Button, Icon } from "@yard/shared/ui";
	import { detailRows } from "./setup-failure.ts";

	interface Props {
		detail: NonNullable<components["schemas"]["SetupFailureDetail"]>;
		expanded: boolean;
		ontoggle: (expanded: boolean) => void;
		/** Copy just worked: the button says so for a moment. */
		copied?: boolean;
		oncopy: () => void;
	}

	let { detail, expanded, ontoggle, copied = false, oncopy }: Props = $props();
	const rows = $derived(detailRows(detail));
</script>

<div class="flex min-w-0 flex-col gap-2" data-setup-detail data-expanded={String(expanded)}>
	<span class="flex flex-wrap items-center gap-2">
		<button type="button" class="inline-flex min-h-6 items-center gap-1 rounded-(--r-2) border-none bg-transparent px-1.5 text-(length:--text-sm)/(--lh) font-medium text-accent-text hover:bg-(--hover) max-sm:min-h-11" aria-expanded={expanded} data-setup-detail-toggle onclick={() => ontoggle(!expanded)}>
			<Icon name={expanded ? "chevron-down" : "chevron-right"} size={14} />Details
		</button>
		<span class="flex-1"></span>
		<span class="flex" data-setup-detail-copy><Button variant="secondary" size="sm" onclick={() => oncopy()}><Icon name={copied ? "check" : "copy"} size={14} />{copied ? "Copied" : "Copy"}</Button></span>
	</span>
	{#if expanded}
		<dl class="m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-1 text-(length:--text-sm)/(--lh)">
			{#each rows as row (row.label)}
				<dt class="text-(--text-2)">{row.label}</dt>
				<dd class="m-0 break-all font-mono text-fg">{row.value}</dd>
			{/each}
		</dl>
		{#if detail.output}
			<pre class="m-0 max-h-64 overflow-auto rounded-(--r-2) bg-bg-subtle p-2 font-mono text-(length:--text-sm)/(--lh) whitespace-pre-wrap break-all text-fg" data-setup-detail-output>{detail.output}</pre>
		{/if}
	{/if}
</div>
