<script lang="ts">
	import { Button } from "@yard/shared/ui";
	let { text = "Start work", ...rest }: { text?: string; variant?: "primary" | "secondary" | "ghost" | "danger"; size?: "sm" | "md" | "lg"; loading?: boolean; disabled?: boolean; full?: boolean } = $props();
</script>

<Button {...rest}>{text}</Button>
