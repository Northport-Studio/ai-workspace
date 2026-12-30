<script lang="ts">
	import AuthFrame from "#lib/auth/AuthFrame.svelte";

	let { children } = $props();
</script>

<AuthFrame>{@render children()}</AuthFrame>
