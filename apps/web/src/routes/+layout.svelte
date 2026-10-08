<script lang="ts">
	import "../app.css";
	import { onMount } from "svelte";
	import { installTooltips, Toaster } from "@yard/shared/ui";
	import { appearance } from "#lib/state/appearance.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	let { children } = $props();

	// Theme and text size are applied before the first paint by app.html; this keeps them following the system.
	void appearance;
	onMount(() => installTooltips());
</script>

<!-- The default; pages set their own. -->
<svelte:head><title>Yard</title></svelte:head>

{@render children()}

<Toaster toasts={toasts.items} ondismiss={(id) => toasts.dismiss(id)} onaction={(id) => toasts.act(id)} />
