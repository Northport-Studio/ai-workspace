<script lang="ts">
	import { ConflictFilePick } from "@yard/shared/ui";

	type A = Record<string, any>;
	let p: A = $props();
	const kind = $derived<string>(p.kind ?? "ConflictFilePick");

	let picked = $state("nothing yet");
</script>

{#if kind === "ConflictFilePick"}
	<div class="w-full max-w-[720px]">
		{#if p.file === "image"}
			<ConflictFilePick kind="image" name="hero.png" base={p.withBase ? { label: "Where both started", url: "/icon-192.png" } : null} ours={{ label: "The workspace", url: "/icon-512.png", size: "24 KB" }} theirs={{ label: 'Project "Hero art"', url: "/og.png", size: "61 KB" }} onpick={(v) => (picked = v)} />
		{:else}
			<ConflictFilePick kind="binary" name="export.zip" base={null} ours={{ label: "Agent", url: "#", size: "1.2 MB" }} theirs={{ label: "Alex Kim", url: "#", size: "1.1 MB" }} canResolve={!!p.canResolve} onpick={(v) => (picked = v)} />
		{/if}
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Picked: {picked}</span>
	</div>
{/if}
