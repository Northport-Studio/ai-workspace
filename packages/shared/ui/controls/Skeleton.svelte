<script lang="ts">
	interface Props {
		/** `paper` for the spec pane while spec.md is being written; `dark` elsewhere. Both draw Pane's skeleton colour. */
		tone?: "dark" | "paper";
		/** CSS width (`90%`) or pixels. */
		width?: string | number;
		/** Pane's shapes: a line of text (the default), a title, or a circle (an avatar). */
		shape?: "text" | "title" | "circle";
		/** CSS height or pixels; a circle takes its width when left out. */
		height?: string | number;
	}

	let { tone = "dark", width = "100%", shape = "text", height }: Props = $props();

	const px = (v: string | number | undefined) => (typeof v === "number" ? `${v}px` : v);
	const h = $derived(px(height) ?? (shape === "circle" ? px(width) : undefined));
</script>

<span aria-hidden="true" class="p-skel {shape}" style:width={px(width)} style:height={h} style:max-width="100%" data-tone={tone}></span>
