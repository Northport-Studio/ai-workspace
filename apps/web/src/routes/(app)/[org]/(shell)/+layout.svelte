<script lang="ts">
	import { getShellState } from "#lib/shell/shell.svelte.ts";

	let { children } = $props();

	// The org-wide apps (`/[org]/inbox`, `/[org]/chat`; plan F37) are over every project: no scope of their own. Their
	// links keep the last scope used.
	const shell = getShellState();
	$effect(() => {
		shell?.setScope(null);
	});
</script>

{@render children()}
