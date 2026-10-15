<script lang="ts">
	import { Icon, IconButton, type IconName } from "@yard/shared/ui";
	let { icon = "gear", ...rest }: { icon?: IconName; label: string; shortcut?: string; size?: number; active?: boolean; disabled?: boolean; variant?: "outline" | "bare"; toggle?: boolean } = $props();
</script>

<IconButton {...rest}><Icon name={icon} size={16} /></IconButton>
