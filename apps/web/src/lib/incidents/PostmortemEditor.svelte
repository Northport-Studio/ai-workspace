<!--
	An incident's postmortem (A63): the six written sections, the action items, and Save / Publish. A published
	postmortem shows on the public incident page. Stateless: the Status page passes `IncidentsState`'s postmortem as
	it is being written and takes every change.
-->
<script lang="ts">
	import { Badge, Button, Checkbox, Icon, IconButton, POSTMORTEM_SECTIONS, type PostmortemValue, TextArea, TextField } from "@yard/shared/ui";

	interface Props {
		value: PostmortemValue;
		published: boolean;
		dirty: boolean;
		busy?: boolean;
		updatedAt?: string | null;
		onchange: (next: PostmortemValue) => void;
		onsave: () => void;
		onpublish: () => void;
		onunpublish: () => void;
	}

	let p: Props = $props();

	const setItem = (i: number, patch: Partial<PostmortemValue["actionItems"][number]>) => p.onchange({ ...p.value, actionItems: p.value.actionItems.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
</script>

<div class="p-card" data-postmortem-editor>
	<div class="p-card-head">
		<Icon name="notebook-pen" class="p-i" /><span class="p-h4">Postmortem</span>
		<Badge tone={p.published ? "success" : "outline"}>{p.published ? "Published" : "Not published"}</Badge>
		{#if p.dirty}<span class="p-c3">Unsaved</span>{/if}
	</div>
	<div class="p-card-body p-vstack">
		{#each POSTMORTEM_SECTIONS as s (s.key)}
			<label class="p-field">
				<span class="p-field-label">{s.label}</span>
				<TextArea value={p.value[s.key] ?? ""} rows={2} autosize placeholder={s.hint} ariaLabel={s.label} oninput={(text) => p.onchange({ ...p.value, [s.key]: text || null })} />
			</label>
		{/each}
		<div class="p-field">
			<span class="p-field-label">Action items</span>
			<div class="p-list">
				{#each p.value.actionItems as item, i (i)}
					<div class="p-row item" data-action-item={i}>
						<Checkbox checked={item.done} label="Done" onchange={(done) => setItem(i, { done })} />
						<div class="title"><TextField value={item.title} size="sm" placeholder="What to do" ariaLabel="Action item" oninput={(title) => setItem(i, { title })} /></div>
						<div class="owner"><TextField value={item.owner ?? ""} size="sm" placeholder="Owner" ariaLabel="Owner" oninput={(owner) => setItem(i, { owner: owner || null })} /></div>
						<IconButton label="Remove action item" variant="danger" onclick={() => p.onchange({ ...p.value, actionItems: p.value.actionItems.filter((_, j) => j !== i) })}><Icon name="x" size={14} /></IconButton>
					</div>
				{/each}
			</div>
			<div><Button size="sm" variant="ghost" icon="plus" onclick={() => p.onchange({ ...p.value, actionItems: [...p.value.actionItems, { title: "", owner: null, dueDate: null, done: false }] })}>Add action item</Button></div>
		</div>
	</div>
	<div class="p-card-foot">
		<Button size="sm" disabled={!p.dirty} loading={p.busy} onclick={p.onsave}>Save</Button>
		{#if p.published}
			<Button size="sm" variant="ghost" onclick={p.onunpublish}>Unpublish</Button>
		{:else}
			<Button size="sm" variant="primary" icon="globe" loading={p.busy} onclick={p.onpublish}>Publish</Button>
		{/if}
	</div>
</div>

<style>
	.item {
		height: auto;
		padding: 4px 0;
	}
	.title {
		flex: 2;
		min-width: 0;
	}
	.owner {
		flex: 1;
		min-width: 0;
	}
</style>
