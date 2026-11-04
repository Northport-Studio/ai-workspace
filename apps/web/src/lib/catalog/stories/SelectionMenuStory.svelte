<script lang="ts">
	import { Button, SelectionMenu } from "@yard/shared/ui";

	let { about = "these 2 lines" }: { about?: string } = $props();
	let open = $state(false);
	const close = () => (open = false);
	const targets = [{ id: "context", label: "Your context", icon: "paperclip" as const }, { id: "p1", label: "Resumable uploads" }];
</script>

<div class="relative h-[320px] w-full max-w-md overflow-hidden" style="transform:translateZ(0)">
	<Button variant="secondary" onclick={() => (open = true)}>Open</Button>
	{#if open}
		<SelectionMenu ref={{ kind: "file-lines", id: "src/routes/uploads.ts", label: "uploads.ts:41-42" }} {about} x={0} y={44} {targets} onask={close} onstart={close} onattach={close} oncopy={close} onclose={close} />
	{/if}
</div>
