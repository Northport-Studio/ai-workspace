<script lang="ts">
	import { Icon, IconButton, type IconName } from "@yard/shared/ui";
	let { icon = "settings", ...rest }: { icon?: IconName; label: string; shortcut?: string; size?: number; active?: boolean; disabled?: boolean; variant?: "outline" | "bare" | "danger"; toggle?: boolean } = $props();
</script>

<IconButton {...rest}><Icon name={icon} class="p-i" /></IconButton>
