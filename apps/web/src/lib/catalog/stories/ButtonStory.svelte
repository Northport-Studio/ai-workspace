<script lang="ts">
	import { Button } from "@yard/shared/ui";
	let { text = "Start work", show = "", ...rest }: { text?: string; variant?: "primary" | "secondary" | "ghost" | "danger"; size?: "xs" | "sm" | "md" | "lg"; loading?: boolean; disabled?: boolean; full?: boolean; pressed?: boolean; show?: "" | "hover" | "pressed" | "focus" } = $props();
</script>

<Button {...rest} show={show || undefined}>{text}</Button>
