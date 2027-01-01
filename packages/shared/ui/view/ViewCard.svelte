<script lang="ts">
	/**
	 * A view drafted in a chat (```` ```view ````): drawn by the same renderer as a mod's, with only the data written in
	 * it. Its buttons do not run here (a chat view only shows); "Save to mod" hands it on. Stateless.
	 */
	import type { ViewDef } from "../../src/view/index.ts";
	import Button from "../Button.svelte";
	import ViewRenderer from "./ViewRenderer.svelte";
	import type { Scope, ViewHost } from "./host.ts";

	interface Props {
		view: ViewDef;
		scope: Scope;
		/** Markdown as safe HTML (the app's renderer). */
		markdown?: (text: string) => string;
		theme?: "light" | "dark";
		/** "Save to mod": without it, the button is not shown. */
		onsave?: () => void;
		/** A button in the view was pressed: it does not run in a chat. */
		onaction?: (action: string) => void;
	}

	let { view, scope, markdown, theme = "light", onsave, onaction }: Props = $props();

	const host: ViewHost = $derived({ onaction: (action) => onaction?.(action.action), markdown, theme });
</script>

<figure class="m-0 flex min-w-0 flex-col gap-2 rounded-(--r-3) border border-line bg-bg p-3" data-chat-view={view.title}>
	<figcaption class="flex min-w-0 items-center gap-2">
		<span class="min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) font-medium">{view.title}</span>
		{#if onsave}<Button size="sm" variant="secondary" onclick={onsave} data-chat-view-save>Save to mod</Button>{/if}
	</figcaption>
	<ViewRenderer {view} {scope} {host} />
</figure>
