<script lang="ts">
	import { ModelTag } from "@yard/shared/ui";

	let { provider = "claude", name = "Claude", model = "Opus 5.5", effort = "high" }: { provider?: string; name?: string; model?: string; effort?: string } = $props();
</script>

<ModelTag {provider} {name} model={model || null} effort={effort || null} />
