<script lang="ts">
	/**
	 * A view's `svg`: markup read by the sanitizer (`parseSvg`: no scripts, handlers, outside links or styles) and drawn
	 * with the view's data (`renderSvg` escapes and checks every bound value). Stateless.
	 */
	import { parseSvg, renderSvg, type Scope } from "../../src/view/index.ts";

	interface Props {
		markup: string;
		scope?: Scope;
		/** What the drawing shows, for assistive technology. Without one it is decoration. */
		title?: string;
		width?: number;
		height?: number;
	}

	let { markup, scope = {}, title, width, height }: Props = $props();

	const parsed = $derived.by(() => {
		try {
			return parseSvg(markup);
		} catch {
			return null;
		}
	});
	const html = $derived(parsed ? renderSvg(parsed.nodes, scope, { width, height, title }) : "");
</script>

{#if parsed}
	<!-- Safe: renderSvg writes only allowed elements and attributes, every value escaped. -->
	<div class="min-w-0 [&>svg]:block [&>svg]:h-auto [&>svg]:max-w-full" style={height && width ? `max-width:${width}px` : undefined} data-view-svg>{@html html}</div>
{:else}
	<p class="text-(length:--text-sm)/(--lh) text-(--text-2)">This drawing is too long to show.</p>
{/if}
