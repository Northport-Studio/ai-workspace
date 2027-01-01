<script lang="ts">
	/**
	 * A frame's compose sidebar (`yard.compose`, see `frame-compose.svelte.ts`): its title, the Docs editor for its text
	 * (files, images, docs, projects and repositories go in with the paperclip, a drop, `@` or `/`), the frame's fields,
	 * what went wrong, and its submit. A side panel on a desktop, the whole screen on a phone.
	 */
	import { Banner, Button, Field, Segmented, Select, SidePanel, TextField, Toggle } from "@yard/shared/ui";
	import { richEditor } from "#lib/editor/load.svelte.ts";
	import type { EditorFiles } from "#lib/editor/attachments.svelte.ts";
	import type { EditorReferences } from "#lib/editor/reference-shown.ts";
	import type { FrameComposeDraft } from "./frame-compose.svelte.ts";

	interface Props {
		draft: FrameComposeDraft;
		files: EditorFiles;
		references: EditorReferences;
	}

	let { draft, files, references }: Props = $props();

	const LoadedEditor = $derived(richEditor()); // ui-state: the editor, once its chunk has loaded
	const spec = $derived(draft.spec);
	const user = { name: "You", color: "var(--accent)" };
</script>

<SidePanel title={spec.heading} onclose={() => draft.cancel()} data={{ "data-frame-compose": "" }}>
	{#if spec.title}
		<TextField
			value={draft.title}
			label={spec.title.label}
			placeholder={spec.title.placeholder}
			autofocus
			data={{ "data-frame-compose-title": "" }}
			oninput={(value) => draft.setTitle(value)}
			onenter={() => void draft.submit()}
		/>
	{/if}
	{#if spec.body}
		<Field label={spec.body.label}>
			<div class="min-h-40 rounded-(--r-2) border border-line bg-(--panel) px-3 py-2 focus-within:border-accent" data-frame-compose-body>
				{#if LoadedEditor}
					<LoadedEditor
						fragment={draft.fragment}
						provider={null}
						{user}
						editable
						compact
						plus={false}
						label={spec.body.label}
						placeholder={spec.body.placeholder || "Write, or type / for a block and @ to mention"}
						{files}
						{references}
					/>
				{/if}
			</div>
		</Field>
	{/if}
	{#each spec.fields as field (field.name)}
		{#if field.type === "toggle"}
			<div class="flex flex-col gap-1">
				<Toggle checked={draft.fields[field.name] === true} label={field.label} onchange={(on) => draft.setField(field.name, on)} />
				{#if field.hint}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{field.hint}</p>{/if}
			</div>
		{:else if field.type === "choice"}
			<Field label={field.label} hint={field.hint}>
				<Segmented
					role="radio"
					label={field.label}
					items={field.options.map((o) => ({ value: o.value, label: o.label, hint: o.hint }))}
					value={String(draft.fields[field.name] ?? "")}
					onchange={(value) => draft.setField(field.name, value)}
				/>
			</Field>
		{:else}
			<Field label={field.label} hint={field.hint}>
				<Select
					full
					label={field.label}
					hideLabel
					options={field.options.map((o) => ({ value: o.value, label: o.label, hint: o.group ?? o.hint }))}
					value={String(draft.fields[field.name] ?? "")}
					onchange={(value) => draft.setField(field.name, value)}
				/>
			</Field>
		{/if}
	{/each}
	{#if draft.error}
		<Banner tone="red" data-frame-compose-error="">{draft.error}</Banner>
	{/if}
	{#snippet foot()}
		{#if draft.uploading}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Uploading {draft.uploading === 1 ? "a file" : `${draft.uploading} files`}…</span>{/if}
		<div class="ml-auto flex gap-2">
			<Button variant="ghost" disabled={draft.busy} onclick={() => draft.cancel()}>Cancel</Button>
			<Button variant="primary" loading={draft.busy} disabled={draft.uploading > 0} data-frame-compose-submit onclick={() => void draft.submit()}>{spec.submit}</Button>
		</div>
	{/snippet}
</SidePanel>
