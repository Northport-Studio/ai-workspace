<script lang="ts">
	import { Button, Card } from "@yard/shared/ui";

	let { title = "What survives a dropped connection", tone = "neutral", draggable = false, actions = false, footer = false, choice = false, selected = false }: { choice?: boolean; selected?: boolean; title?: string; tone?: "neutral" | "ok" | "warn" | "danger" | "info"; draggable?: boolean; actions?: boolean; footer?: boolean } = $props();
</script>

{#snippet act()}<Button size="sm">Open</Button>{/snippet}
{#snippet foot()}<span class="text-(--text-2)">Updated 4 min ago</span>{/snippet}

<div class="max-w-xl">
	<Card onselect={choice ? () => {} : undefined} {selected} description={choice ? "One choice of a radio group" : undefined} {title} {tone} {draggable} icon={draggable ? undefined : "table"} ref={draggable ? { kind: "doc", id: "d1", label: title } : undefined} actions={actions ? act : undefined} footer={footer ? foot : undefined}>
		A 2 GB upload resumes at the last stored offset instead of starting again.
	</Card>
</div>
