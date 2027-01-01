<script lang="ts">
	interface Props {
		/** The code's modules, row by row; `true` is dark. Encoding is the caller's (the app uses `uqr`), so this stays a picture. */
		modules: boolean[][];
		/** What the code holds, in words, for screen readers ("QR code for adding Yard to an authenticator app"). */
		label: string;
		/** Width and height in pixels. */
		size?: number;
	}

	let { modules, label, size = 168 }: Props = $props();

	const count = $derived(modules.length);
	/** One path for every dark module: a few hundred rects would be a few hundred elements. */
	const path = $derived(modules.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ""))).join(""));
</script>

<!-- Dark on light paper whatever the theme (`paper-light`): scanners expect it. The quiet zone is part of the padding. -->
<div class="paper-light inline-flex flex-none rounded-(--r-3) bg-(--panel) p-2.5 text-fg" style="width:{size}px;height:{size}px" data-qr>
	<svg viewBox="0 0 {count} {count}" width="100%" height="100%" role="img" aria-label={label} shape-rendering="crispEdges">
		<path d={path} fill="currentColor" />
	</svg>
</div>
