<script lang="ts">
	import type { Snippet } from "svelte";
	import Badge from "../Badge.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		/** Caps kind label: NOTE, IMAGE, FILE, REPO. */
		kind: string;
		title: string;
		oncollapse: () => void;
		/**
		 * `pane`: a side pane beside the live canvas (wide screens), filling the space it is given.
		 * `full`: the whole canvas area on a narrow screen, with a large close button.
		 */
		variant?: "pane" | "full";
		/** Header extras between the title and Close: zoom buttons, a hint. */
		tools?: Snippet;
		children: Snippet;
	}

	let { kind, title, oncollapse, variant = "pane", tools, children }: Props = $props();
</script>

<!-- Not modal: the canvas beside it stays usable. Esc closes it (the canvas listens for that). -->
<div
	role="dialog"
	aria-modal="false"
	aria-label="{kind} · {title}"
	data-nodrag="1"
	data-expand-variant={variant}
	class={cx(
		"flex min-h-0 min-w-0 flex-col overflow-hidden bg-surface-2 leading-[normal]",
		variant === "pane" ? "h-full w-full border-l border-line" : "absolute inset-0 z-40",
	)}
>
	<!-- `--expand-edge-*`: room the page asks for at the top corners (buttons of its own that lie over them). -->
	<div
		class={cx("flex flex-none items-center gap-[10px] border-b border-line", variant === "full" ? "py-[8px]" : "py-[12px]")}
		style="padding-left:calc({variant === 'full' ? 12 : 16}px + var(--expand-edge-left, 0px));padding-right:calc({variant === 'full' ? 12 : 16}px + var(--expand-edge-right, 0px))"
	>
		<Badge>{kind}</Badge>
		<span class="min-w-0 flex-1 truncate text-[14px] font-semibold">{title}</span>
		{#if tools}{@render tools()}{/if}
		<button
			type="button"
			title="Close (Esc)"
			data-expand-close
			class={cx(
				"flex flex-none items-center gap-[6px] rounded-[7px] border-none bg-hover-3 text-fg hover:brightness-115",
				variant === "full" ? "px-[12px] py-[9px] text-[13px]" : "px-[10px] py-[6px] text-[12px]",
			)}
			onclick={() => oncollapse()}
		>
			<Icon name="close" size={variant === "full" ? 14 : 12} />Close
		</button>
	</div>
	<div class="flex min-h-0 flex-1 flex-col">{@render children()}</div>
</div>
