<script lang="ts" module>
	export interface NotePreviewLine {
		kind: "h" | "p" | "li" | "todo";
		text: string;
		/** To-dos only. */
		done?: boolean;
	}

	/** Height of one body line: 13px × 1.55. */
	const LINE_PX = 20.15;
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/** Shown in caps after `NOTE ·`. */
		author: string;
		/** Static content, rendered when no children are given. */
		preview?: NotePreviewLine[];
		/** Clamp the body to this many text lines and fade the cut. */
		maxLines?: number;
		/** Rich-text editor content; replaces `preview`. */
		children?: Snippet;
		onpointerdown?: (event: PointerEvent) => void;
		ondblclick?: (event: MouseEvent) => void;
	}

	let { author, preview = [], maxLines, children, onpointerdown, ondblclick }: Props = $props();

	let body = $state<HTMLDivElement>();
	let bodyWidth = $state(0);
	let clipped = $state(false);

	$effect(() => {
		// Re-measure when the content, the clamp or the block width changes.
		void preview;
		void bodyWidth;
		clipped = maxLines !== undefined && !!body && body.scrollHeight > body.clientHeight + 1;
	});
</script>

<!-- `h-full`: in a block that was given a height the text takes the room under the label and scrolls. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="paper flex h-full flex-col gap-[5px] rounded-[12px] bg-paper px-[14px] py-[12px] leading-[normal] text-ink" {onpointerdown} {ondblclick}>
	<span class="flex-none font-mono text-[10px] font-medium tracking-[.06em] text-ink-5">NOTE · {author.toUpperCase()}</span>
	<!-- The body reaches the card's edges: the editor's block handles sit in that padding and must not be clipped. -->
	<div
		bind:this={body}
		bind:clientWidth={bodyWidth}
		class={cx("relative -mx-[14px] min-h-0 flex-1 px-[14px]", maxLines === undefined ? "overflow-y-auto overflow-x-hidden overscroll-contain" : "overflow-hidden")}
		style={maxLines === undefined ? undefined : `max-height:${Math.round(maxLines * LINE_PX)}px`}
	>
		{#if children}
			<div class="paper-doc compact">{@render children()}</div>
		{:else}
			<div class="flex flex-col gap-[5px]">
				{#each preview as line, i (i)}
					<div class="flex items-start gap-[7px]">
						{#if line.kind === "li"}
							<span class="text-[13px] leading-[1.55] text-ink-5">•</span>
						{:else if line.kind === "todo"}
							<span class="text-[13px] leading-[1.55] text-ink-5" role="img" aria-label={line.done ? "Done" : "To do"}>
								{line.done ? "☑" : "☐"}
							</span>
						{/if}
						<span
							class={cx(
								"min-w-0 flex-1 whitespace-pre-wrap break-words",
								line.kind === "h" ? "text-[15.5px] font-semibold leading-[1.35] text-ink" : "text-[13px] leading-[1.55] text-ink-2",
							)}
						>
							{line.text}
						</span>
					</div>
				{/each}
			</div>
		{/if}
		{#if clipped}
			<span class="pointer-events-none absolute inset-x-0 bottom-0 h-[28px] bg-linear-to-t from-paper to-transparent"></span>
		{/if}
	</div>
</div>
