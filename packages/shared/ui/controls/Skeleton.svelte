<script lang="ts">

	interface Props {
		/** `paper` for the spec pane while spec.md is being written; `dark` elsewhere. */
		tone?: "dark" | "paper";
		/** CSS width (`90%`) or pixels. */
		width?: string | number;
	}

	let { tone = "dark", width = "100%" }: Props = $props();
</script>

<span
	aria-hidden="true"
	class="block h-3 max-w-full rounded-control bg-surface-hover"
	style="width:{typeof width === 'number' ? `${width}px` : width}"
></span>
