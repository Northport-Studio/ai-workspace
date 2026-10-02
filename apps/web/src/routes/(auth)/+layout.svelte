<script lang="ts">
	import { AuthShell } from "@horus/shared/ui";

	let { children } = $props();
</script>

<AuthShell>{@render children()}</AuthShell>
