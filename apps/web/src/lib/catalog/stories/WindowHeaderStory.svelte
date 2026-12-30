<script lang="ts">
	import { Button, WindowHeader } from "@yard/shared/ui";
	let { title = "notes.md", subtitle = "development/notes.md · Markdown", icon = "file", tag = "", size = "md", withTools = false }: { title?: string; subtitle?: string; icon?: string; tag?: string; size?: "md" | "lg"; withTools?: boolean } = $props();
	let closed = $state(0);
</script>

<div class="w-[640px] max-w-full overflow-hidden rounded-(--r-3) border border-line bg-(--panel)">
	<WindowHeader {title} subtitle={subtitle || undefined} icon={icon ? (icon as "file") : undefined} tag={tag || undefined} {size} onclose={() => closed++}>
		{#snippet tools()}
			{#if withTools}<Button size="sm" variant="ghost">Open in Files</Button>{/if}
		{/snippet}
	</WindowHeader>
	<p class="m-0 p-4 text-(length:--text-sm)/(--lh) text-(--text-2)">The window's content. Close pressed {closed} times.</p>
</div>
