<script lang="ts">
	import { Kbd } from "@yard/shared/ui";
	let { text = "⌘K" }: { text?: string } = $props();
</script>

<Kbd>{text}</Kbd>
