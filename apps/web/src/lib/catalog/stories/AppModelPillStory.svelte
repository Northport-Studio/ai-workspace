<script lang="ts">
	import { ModelPill } from "@yard/shared/ui";

	let { label = "Claude Opus, high", disabled = false }: { label?: string; disabled?: boolean } = $props();
	let open = $state(false);
</script>

<ModelPill {label} {disabled} {open} onpick={() => (open = !open)} />
