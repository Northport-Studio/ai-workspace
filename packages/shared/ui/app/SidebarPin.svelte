<script lang="ts">
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		/** Which sidebar the pin belongs to. */
		side: "left" | "right";
		/** Docked next to the canvas (pressed); otherwise it floats over the canvas and hides when the pointer leaves. */
		pinned: boolean;
		/** What the sidebar is called in the tooltip: "sidebar", "chat". */
		name?: string;
		class?: string;
		onclick: () => void;
	}

	let { side, pinned, name = "sidebar", class: klass = "", onclick }: Props = $props();

	const label = $derived(pinned ? `Unpin ${name}: float over the canvas` : `Pin ${name} beside the canvas`);
</script>

<!-- Sits next to the sidebar's SidebarToggle, the same size. -->
<button
	type="button"
	title={label}
	aria-label={label}
	aria-pressed={pinned}
	data-sidebar-pin={side}
	data-pinned={pinned ? "true" : "false"}
	onclick={() => onclick()}
	class={cx(
		"inline-grid size-[26px] flex-none place-items-center rounded-[7px] border-none transition-colors duration-100",
		pinned ? "bg-transparent text-fg-3 hover:bg-white/6 hover:text-fg" : "bg-accent/14 text-accent-text hover:bg-accent/22",
		klass,
	)}
>
	<Icon name="pin" size={14} class={cx("transition-transform duration-100", !pinned && "rotate-45")} />
</button>
