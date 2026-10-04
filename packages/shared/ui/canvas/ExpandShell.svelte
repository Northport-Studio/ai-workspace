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
		 * `overlay`: a large panel centred over the canvas area, on a scrim; a press on the scrim closes it.
		 * `full`: the whole canvas area on a narrow screen, with a large close button.
		 */
		variant?: "overlay" | "full";
		/** Header extras between the title and Close: zoom buttons, a hint. */
		tools?: Snippet;
		children: Snippet;
	}

	let { kind, title, oncollapse, variant = "overlay", tools, children }: Props = $props();
</script>

{#snippet panel()}
	<!-- Not modal: everything around the canvas stays usable. Esc closes it (the canvas listens for that). -->
	<div
		role="dialog"
		aria-modal="false"
		aria-label="{kind} · {title}"
		data-nodrag="1"
		data-expand-variant={variant}
		class={cx(
			"flex min-h-0 min-w-0 flex-col overflow-hidden bg-surface-2 leading-[normal]",
			variant === "overlay" ? "h-full w-full max-w-[1100px] rounded-[14px] border border-line shadow-toolbar" : "absolute inset-0 z-40",
		)}
	>
		<!-- `--expand-edge-*`: room the page asks for at the top corners (buttons of its own that lie over them). Only the full variant reaches them. -->
		<div
			class={cx("flex flex-none items-center gap-[10px] border-b border-line", variant === "full" ? "py-[8px]" : "py-[12px]")}
			style={variant === "full" ? "padding-left:calc(12px + var(--expand-edge-left, 0px));padding-right:calc(12px + var(--expand-edge-right, 0px))" : "padding-left:16px;padding-right:16px"}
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
{/snippet}

{#if variant === "overlay"}
	<!-- The scrim covers the canvas area only. The panel keeps clear of the page's corner buttons (`--expand-edge-*`) by starting lower when there are any. -->
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
	<div
		data-nodrag="1"
		data-expand-scrim
		class="absolute inset-0 z-40 flex justify-center bg-scrim px-[clamp(12px,4%,40px)] pb-[clamp(12px,4%,32px)]"
		style="padding-top:calc(clamp(12px, 4%, 32px) + min(var(--expand-edge-left, 0px) + var(--expand-edge-right, 0px), 24px))"
		onclick={(event) => event.target === event.currentTarget && oncollapse()}
	>
		{@render panel()}
	</div>
{:else}
	{@render panel()}
{/if}
