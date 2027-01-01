<script lang="ts">
	import { ExportMenu } from "@yard/shared/ui";
	let { variant = "ghost", compact = false }: { variant?: "ghost" | "secondary"; compact?: boolean } = $props();
	let last = $state("");
</script>

<div class="flex items-center gap-3">
	<ExportMenu {variant} {compact} onmarkdown={() => (last = "Markdown")} onpdf={() => (last = "PDF")} />
	{#if last}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Exported as {last}</span>{/if}
</div>
