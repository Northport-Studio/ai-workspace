<script lang="ts">
	interface Props {
		size?: number;
		/** `current` follows the text colour (inside buttons); `accent` is the default violet. */
		tone?: "accent" | "current";
		class?: string;
	}

	let { size = 11, tone = "accent", class: klass = "" }: Props = $props();
</script>

<span
	class="inline-block flex-none animate-spin-fast rounded-full border-2 {tone === 'accent' ? 'border-accent/30 border-t-accent' : 'border-current/30 border-t-current'} {klass}"
	style="width:{size}px;height:{size}px"
	role="status"
	aria-label="Working"
></span>
