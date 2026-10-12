<script lang="ts">
	interface Props {
		/** Inner diameter in px; the 2px ring sits outside it, as in the design. */
		size?: number;
		/** `current` follows the text colour (inside buttons); `accent` is the olive accent text (lichen on stone). */
		tone?: "accent" | "current";
		class?: string;
	}

	let { size = 11, tone = "accent", class: klass = "" }: Props = $props();
</script>

<span
	class="box-content inline-block flex-none animate-spin-fast rounded-full border-2 {tone === 'accent' ? 'border-line-strong border-t-accent-text' : 'border-current/30 border-t-current'} {klass}"
	style="width:{size}px;height:{size}px"
	role="status"
	aria-label="Working"
></span>
