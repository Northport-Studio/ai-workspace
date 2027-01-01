<script lang="ts">
	import { InlineEdit } from "@yard/shared/ui";

	let { value = "Q3 roadmap", multiline = false, required = true, slow = false, disabled = false, draw = "" }: { value?: string; multiline?: boolean; required?: boolean; slow?: boolean; disabled?: boolean; draw?: string } = $props();

	// ui-state: the value committed in the story; a changed arg starts it over.
	let saved = $state<string | null>(null);

	function commit(next: string) {
		if (!slow) return void (saved = next);
		return new Promise<void>((done) => setTimeout(() => ((saved = next), done()), 900));
	}
</script>

<div class="frame">
	<InlineEdit
		label="Title"
		value={saved ?? value}
		placeholder="Untitled"
		{multiline}
		{disabled}
		validate={required ? (v) => (v.trim() ? null : "A title is needed.") : undefined}
		oncommit={commit}
		show={draw ? (draw as "hover" | "focus" | "editing" | "saving" | "error") : undefined}
	/>
</div>

<style>
	.frame {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		font-size: var(--text-lg);
		font-weight: 600;
	}
</style>
