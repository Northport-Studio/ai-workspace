<script lang="ts">
	import "../app.css";
	import { Toaster } from "@yard/shared/ui";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	let { children } = $props();
</script>

<!-- The default; pages set their own. -->
<svelte:head><title>Yard</title></svelte:head>

{@render children()}

<Toaster toasts={toasts.items} ondismiss={(id) => toasts.dismiss(id)} onaction={(id) => toasts.act(id)} />
