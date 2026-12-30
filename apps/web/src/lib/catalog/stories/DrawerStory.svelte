<script lang="ts">
	import { Button, Drawer } from "@yard/shared/ui";
	let { open = false, label = "Projects" }: { open?: boolean; label?: string } = $props();
	let shown = $state(false);
	$effect(() => {
		shown = open;
	});
</script>

<Button variant="secondary" onclick={() => (shown = true)}>Open the drawer</Button>
{#if shown}
	<Drawer {label} onclose={() => (shown = false)}>
		<div class="flex flex-col gap-1 p-3">
			<h2 class="m-0 px-2 pb-2 text-h3 font-bold">{label}</h2>
			{#each ["Bulk select for assets", "Faster thumbnails", "Undo in the editor"] as name (name)}
				<button type="button" class="flex min-h-11 items-center rounded-(--r-2) border-none bg-transparent px-2 text-left text-(length:--text-md)/(--lh) text-fg hover:bg-(--hover)" onclick={() => (shown = false)}>{name}</button>
			{/each}
		</div>
	</Drawer>
{/if}
