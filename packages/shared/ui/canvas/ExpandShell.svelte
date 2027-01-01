<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import { trapTab } from "../dialog-stack.ts";
	import Modal from "../Modal.svelte";
	import WindowHeader from "../controls/WindowHeader.svelte";

	interface Props {
		/** Kind label in sentence case: Note, Image, File, Repository. */
		kind: string;
		title: string;
		oncollapse: () => void;
		/**
		 * `overlay`: a window over the page, centred when it opens; drag it by the header, resize it from its edges. The canvas stays usable around it.
		 * `full`: the whole canvas area on a narrow screen, with a large close button.
		 */
		variant?: "overlay" | "full";
		/** `overlay`: the element the window opens inside (the canvas area), inset from its edges and centred on the page as far as that allows; omit for the whole window. */
		within?: HTMLElement | null;
		/** Header extras between the title and Close: zoom buttons, a hint. */
		tools?: Snippet;
		children: Snippet;
		/** `data-*` attributes for the window (`overlay`), which is moved to the end of `<body>`. */
		[data: `data-${string}`]: string | undefined;
	}

	/** The full variant is the whole view on a narrow screen: Tab stays inside it, as in every full-screen view. */
	let shell = $state<HTMLDivElement>();
	let { kind, title, oncollapse, variant = "overlay", within, tools, children, ...data }: Props = $props();
</script>

{#snippet panel()}
	<!-- Not modal: everything around the canvas stays usable. Esc closes it. As a window the `Modal` around it is the dialog. -->
	<div
		role={variant === "full" ? "dialog" : undefined}
		aria-modal={variant === "full" ? "false" : undefined}
		aria-label={variant === "full" ? `${kind}: ${title}` : undefined}
		data-nodrag="1"
		data-expand-variant={variant}
		bind:this={shell}
		onkeydown={(event) => variant === "full" && shell && trapTab(event, shell)}
		class={cx(
			"flex min-h-0 min-w-0 flex-col overflow-hidden bg-(--panel)",
			variant === "overlay" ? "h-full w-full" : "absolute inset-0 z-40",
		)}
	>
		<!-- `--expand-edge-*`: room the page asks for at the top corners (buttons of its own that lie over them). Only the full variant reaches them. -->
		<div class={variant === "overlay" ? "contents [&_[data-window-handle]]:cursor-grab [&_[data-window-handle]]:active:cursor-grabbing" : "contents"} data-expand-head>
			<WindowHeader tag={kind} {title} size={variant === "full" ? "lg" : "md"} insetLeft={variant === "full" ? "var(--expand-edge-left, 0px)" : undefined} insetRight={variant === "full" ? "var(--expand-edge-right, 0px)" : undefined} {tools} onclose={() => oncollapse()} />
		</div>
		<div class="flex min-h-0 flex-1 flex-col">{@render children()}</div>
	</div>
{/snippet}

{#if variant === "overlay"}
	<!-- A window: fixed to the page, not the canvas, so panning leaves it where it is. -->
	<Modal label="{kind}: {title}" modal={false} draggable resizable width={1100} height={780} minWidth={360} minHeight={240} {within} onclose={oncollapse} {...data}>
		{@render panel()}
	</Modal>
{:else}
	{@render panel()}
{/if}
