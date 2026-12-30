<script lang="ts">
	/*
	 * Build integration…: the project it lives in, a title (the folder name follows it), and the prompt the agent
	 * builds it from. Stateless: the draft and what happens come from the page's state.
	 */
	import type { BuildDraft } from "./built.ts";

	interface Props {
		draft: BuildDraft;
		projects: { id: string; name: string }[];
		valid: boolean;
		submitting: boolean;
		error: string | null;
		onChange: (patch: Partial<BuildDraft>) => void;
		onSubmit: () => void;
		onCancel: () => void;
	}
	const { draft, projects, valid, submitting, error, onChange, onSubmit, onCancel }: Props = $props();
</script>

<form
	class="p-card"
	onsubmit={(e) => {
		e.preventDefault();
		onSubmit();
	}}
>
	<div class="p-card-head">Build integration</div>
	<div class="p-card-body fields">
		<label class="p-field">
			<span class="p-field-label">Project</span>
			<span class="p-input">
				<select value={draft.project} onchange={(e) => onChange({ project: e.currentTarget.value })}>
					{#each projects as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
				</select>
			</span>
			<span class="p-field-hint">Its folder, <code>.yard/integrations/{draft.name || "…"}</code>, lives in this project's home; its computer builds and tests it.</span>
		</label>
		<label class="p-field">
			<span class="p-field-label">Title</span>
			<span class="p-input"><input value={draft.title} placeholder="Shop orders" oninput={(e) => onChange({ title: e.currentTarget.value })} /></span>
		</label>
		<label class="p-field">
			<span class="p-field-label">Name</span>
			<span class="p-input"><input value={draft.name} placeholder="shop-orders" oninput={(e) => onChange({ name: e.currentTarget.value })} /></span>
			<span class="p-field-hint">Lower-case letters, digits and dashes.</span>
		</label>
		<label class="p-field">
			<span class="p-field-label">What should it do?</span>
			<span class="p-input prompt"><textarea rows="4" value={draft.prompt} placeholder="Read today's orders from the shop's API and return them as JSON." oninput={(e) => onChange({ prompt: e.currentTarget.value })}></textarea></span>
		</label>
		{#if error}<div class="p-field-error">{error}</div>{/if}
	</div>
	<div class="p-card-foot">
		<button type="submit" class="p-btn primary" disabled={!valid || submitting}>{submitting ? "Starting…" : "Build"}</button>
		<button type="button" class="p-btn ghost" onclick={onCancel}>Cancel</button>
	</div>
</form>

<style>
	.fields {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.prompt {
		height: auto;
		padding: 6px 8px;
	}
	.p-input select {
		flex: 1;
		border: 0;
		background: transparent;
		outline: none;
	}
</style>
