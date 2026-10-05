<script lang="ts">
	import type { Snippet } from "svelte";
	import Badge from "../Badge.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import Modal from "../Modal.svelte";

	interface Props {
		/** Caps kind label: NOTE, IMAGE, FILE, REPO. */
		kind: string;
		title: string;
		oncollapse: () => void;
		/**
		 * `overlay`: a window over the page, centred when it opens; drag it by the header, resize it from its edges. The canvas stays usable around it.
		 * `full`: the whole canvas area on a narrow screen, with a large close button.
		 */
		variant?: "overlay" | "full";
		/** Header extras between the title and Close: zoom buttons, a hint. */
		tools?: Snippet;
		children: Snippet;
		/** `data-*` attributes for the window (`overlay`), which is moved to the end of `<body>`. */
		[data: `data-${string}`]: string | undefined;
	}

	let { kind, title, oncollapse, variant = "overlay", tools, children, ...data }: Props = $props();
</script>

{#snippet panel()}
	<!-- Not modal: everything around the canvas stays usable. Esc closes it. As a window the `Modal` around it is the dialog. -->
	<div
		role={variant === "full" ? "dialog" : undefined}
		aria-modal={variant === "full" ? "false" : undefined}
		aria-label={variant === "full" ? `${kind} · ${title}` : undefined}
		data-nodrag="1"
		data-expand-variant={variant}
		class={cx(
			"flex min-h-0 min-w-0 flex-col overflow-hidden bg-surface-2 leading-[normal]",
			variant === "overlay" ? "h-full w-full" : "absolute inset-0 z-40",
		)}
	>
		<!-- `--expand-edge-*`: room the page asks for at the top corners (buttons of its own that lie over them). Only the full variant reaches them. -->
		<div
			data-window-handle
			class={cx("flex flex-none items-center gap-[10px] border-b border-line", variant === "overlay" && "cursor-grab active:cursor-grabbing", variant === "full" ? "py-[8px]" : "py-[12px]")}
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
	<!-- A window: fixed to the page, not the canvas, so panning leaves it where it is. -->
	<Modal label="{kind} · {title}" modal={false} draggable resizable width={1100} height={780} minWidth={360} minHeight={240} onclose={oncollapse} {...data}>
		{@render panel()}
	</Modal>
{:else}
	{@render panel()}
{/if}
