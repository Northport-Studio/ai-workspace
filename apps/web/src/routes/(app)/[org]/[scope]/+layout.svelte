<script lang="ts">
	import { page } from "$app/state";
	import { getShellState } from "#lib/shell/shell.svelte.ts";

	let { children } = $props();

	// The shell (made by the org layout) follows the address's scope, and remembers it for the org-wide apps.
	const shell = getShellState();
	$effect(() => {
		shell?.setScope(page.params.scope ?? null);
	});
</script>

{@render children()}
