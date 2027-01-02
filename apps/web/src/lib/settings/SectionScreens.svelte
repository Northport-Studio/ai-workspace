<script lang="ts">
	/*
	 * The open settings section, and the next one while it loads: the next is mounted out of sight and takes the place
	 * of the one on screen once it has its content, so switching never shows an empty page. Stateless: the settings
	 * page's state holds the screens.
	 */
	import type { Snippet } from "svelte";
	import { Skeleton } from "@yard/shared/ui";
	import SectionView from "./SectionView.svelte";
	import { whenSettled } from "./screen-settled.ts";
	import type { SettingsScreen } from "./settings-page.svelte.ts";

	interface Props {
		screens: readonly SettingsScreen[];
		orgName: string;
		/** The waiting screen has its content: it becomes the one on screen. */
		onsettled: (key: string) => void;
		/** A section the route draws itself (the project's Danger zone). */
		drawn?: Snippet<[SettingsScreen]>;
	}

	let { screens, orgName, onsettled, drawn }: Props = $props();

	const waiting = (key: string) => (node: HTMLElement) =>
		whenSettled(node, () => {
			node.closest(".p-main-body")?.scrollTo(0, 0);
			onsettled(key);
		});
</script>

{#each screens as screen, i (screen.key)}
	<div class="screen" hidden={i > 0} inert={i > 0} {@attach i > 0 ? waiting(screen.key) : undefined}>
		<SectionView {screen} {orgName} {drawn} />
	</div>
{:else}
	<div class="p-vstack" aria-busy="true"><Skeleton shape="title" width="40%" /><Skeleton /><Skeleton width="70%" /></div>
{/each}

<style>
	.screen:not([hidden]) {
		display: contents;
	}
</style>
