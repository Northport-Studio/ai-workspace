<script lang="ts">
	import "../app.css";
	import { Toaster } from "@horus/shared/ui";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	let { children } = $props();
</script>

{@render children()}

<Toaster toasts={toasts.items} ondismiss={(id) => toasts.dismiss(id)} />
