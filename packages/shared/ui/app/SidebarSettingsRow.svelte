<script lang="ts">
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		/** The settings dialog is open. */
		active?: boolean;
		onselect: () => void;
	}

	let { active = false, onselect }: Props = $props();
</script>

<!-- The foot of the left sidebar: the way into the workspace settings. Named in full for assistive technology. -->
<button
	type="button"
	aria-label="Workspace settings"
	aria-pressed={active}
	title="Workspace settings"
	onclick={onselect}
	class={cx(
		"flex w-full flex-none items-center gap-[9px] rounded-control border-none px-[8px] py-[7px] text-left text-small transition-colors duration-100",
		active ? "bg-surface-hover text-fg" : "bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg",
	)}
>
	<Icon name="gear" size={14} class="flex-none" />
	<span class="min-w-0 flex-1 truncate">Settings</span>
</button>
