<script lang="ts">
	import "../app.css";
	import { onMount } from "svelte";
	import { beforeNavigate } from "$app/navigation";
	import { installTooltips, Toaster } from "@yard/shared/ui";
	import { appearance } from "#lib/state/appearance.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { undoDeletes } from "#lib/state/undo-delete.svelte.ts";

	let { children } = $props();

	// Theme and text size are applied before the first paint by app.html; this keeps them following the system.
	void appearance;
	onMount(() => installTooltips());
	// A delete waiting for its Undo is done when the person leaves the place it was made in, or closes the tab.
	beforeNavigate(({ to }) => {
		if (to?.url) undoDeletes.leave(to.url.pathname);
	});
</script>

<svelte:window onpagehide={() => undoDeletes.flush(true)} />

<!-- The default; pages set their own. -->
<svelte:head><title>Yard</title></svelte:head>

{@render children()}

<Toaster toasts={toasts.items} ondismiss={(id) => toasts.dismiss(id)} onaction={(id) => toasts.act(id)} onhold={(id, by, held) => toasts.hold(id, by, held)} />
