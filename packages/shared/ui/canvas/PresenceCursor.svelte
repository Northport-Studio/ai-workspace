<script lang="ts" module>
	/** Arrow colour for each avatar background (literal so Tailwind generates them). */
	const TEXT: Record<string, string> = {
		"bg-avatar-1": "text-avatar-1",
		"bg-avatar-2": "text-avatar-2",
		"bg-avatar-3": "text-avatar-3",
		"bg-avatar-4": "text-avatar-4",
		"bg-avatar-5": "text-avatar-5",
		"bg-avatar-6": "text-avatar-6",
	};
</script>

<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		x: number;
		y: number;
		name: string;
		/** A `bg-avatar-N` class (see `avatarColor`). */
		colorClass: string;
		/** Matching `text-avatar-N` class for the arrow; derived from `colorClass` when omitted. */
		textClass?: string;
	}

	let { x, y, name, colorClass, textClass }: Props = $props();

	const arrow = $derived(textClass ?? TEXT[colorClass] ?? "text-accent");
</script>

<div class="pointer-events-none absolute z-[25] leading-[normal]" style="left:{x}px;top:{y}px" aria-hidden="true">
	<svg width="16" height="18" viewBox="0 0 16 18" class={cx("block", arrow)}>
		<path d="M1.5 1.2l12.2 6.5-5.4 1.5-2.6 5.2z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" />
	</svg>
	<span class={cx("absolute left-[12px] top-[15px] whitespace-nowrap rounded-[6px] px-[6px] py-[2px] text-[11px] font-semibold text-on-light", colorClass)}>
		{name}
	</span>
</div>
