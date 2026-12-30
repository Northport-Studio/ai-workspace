<script lang="ts">
	/*
	 * Rules for the agent: the mod's rules file, line by line, and on the right how the agent is given it, about how
	 * many tokens that is, and where to change it (the editor; changes there are drafts, approved like any other).
	 */
	import { Button, EmptyState } from "@yard/shared/ui";
	import FileView from "./FileView.svelte";
	import Pane from "./Pane.svelte";
	import { tokensOf } from "./mod-page.ts";
	import "./mod-page.css";

	interface Props {
		rules: { path: string; text: string } | null;
		canEdit: boolean;
		editHref: string | null;
	}
	let { rules, canEdit, editHref }: Props = $props();
</script>

<div class="mod-cols">
	<div class="mod-col">
		{#if rules}
			<Pane title="Rules for the agent" note={`${rules.path} · ~${tokensOf(rules.text)} tokens`}>
				<FileView text={rules.text} label={rules.path} />
			</Pane>
		{:else}
			<EmptyState title="No rules" size="sm">This mod gives the agent no rules. Add a <code>rules</code> file in mod.json to tell the agent how to use it.</EmptyState>
		{/if}
	</div>
	<div class="mod-col">
		<Pane title="How the agent gets them">
			<p class="mod-p">Added to the agent's system prompt while the mod is on, where it runs. They are cached with the prompt, so they cost their tokens once a chat.</p>
			<p class="mod-p dim">Lines you change go through a draft: the AI's edits and yours are reviewed before they apply.</p>
			{#if canEdit && editHref}<Button size="sm" variant="secondary" class="mod-fit" href={editHref}>Edit by hand</Button>{/if}
		</Pane>
	</div>
</div>
