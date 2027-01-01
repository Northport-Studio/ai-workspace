<script lang="ts">
	/*
	 * The Code app's bottom panel (plans A20–A22): Problems (with its count), Terminal and Git tabs on the shared
	 * `BottomPanel`. Each tab's body is the caller's snippet; this only says which tabs there are and their counts.
	 * Stateless: the tab, height and open state come in, picks go out.
	 */
	import type { Snippet } from "svelte";
	import { BottomPanel } from "@yard/shared/ui";
	import type { BottomTab } from "./bottom.svelte.ts";

	interface Props {
		tab: BottomTab;
		height: number;
		maximized: boolean;
		problems: number;
		/** Without a worktree there is no Git tab. */
		git: boolean;
		/** A phone reads only: no terminal. */
		terminal: boolean;
		/** The agent run working in the project now: a "Run #1201" tab with its log. */
		run?: { number: number } | null;
		onselect: (tab: BottomTab) => void;
		onresize: (px: number) => void;
		onmaximize: () => void;
		onclose: () => void;
		body: Snippet<[BottomTab]>;
	}

	let { tab, height, maximized, problems, git, terminal, run = null, onselect, onresize, onmaximize, onclose, body }: Props = $props();

	const tabs = $derived([
		{ id: "problems", label: "Problems", count: problems },
		...(terminal ? [{ id: "terminal", label: "Terminal" }] : []),
		...(run ? [{ id: "run", label: `Run #${run.number}` }] : []),
		...(git ? [{ id: "git", label: "Git" }] : []),
	]);
	const shown = $derived<BottomTab>(tabs.some((t) => t.id === tab) ? tab : "problems");
</script>

<div class="code-bottom" data-code-bottom={shown}>
	<BottomPanel {tabs} active={shown} {height} {maximized} onSelect={(id) => onselect(id as BottomTab)} onResize={onresize} onMaximize={onmaximize} {onclose}>
		{#snippet panel(id: string)}{@render body(id as BottomTab)}{/snippet}
	</BottomPanel>
</div>

<style>
	.code-bottom {
		display: contents;
	}
</style>
