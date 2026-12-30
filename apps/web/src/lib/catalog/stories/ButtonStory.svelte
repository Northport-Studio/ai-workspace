<script lang="ts">
	import { Button, type ButtonSize, type ButtonVariant, type IconName } from "@yard/shared/ui";
	let { text = "Start work", show = "", icon = "", ...rest }: { text?: string; variant?: ButtonVariant; size?: ButtonSize; icon?: IconName | ""; loading?: boolean; disabled?: boolean; full?: boolean; pressed?: boolean; show?: "" | "hover" | "pressed" | "focus" } = $props();
</script>

<Button {...rest} icon={icon || undefined} show={show || undefined}>{text}</Button>
