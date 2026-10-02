<script lang="ts">
	import { AuthShell } from "@yard/shared/ui";

	let { children } = $props();
</script>

<AuthShell>{@render children()}</AuthShell>
