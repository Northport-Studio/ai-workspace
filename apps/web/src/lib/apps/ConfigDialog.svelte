<script lang="ts">
	/* Edits one app's config as JSON. The editor checks it against AppSpec before it is sent. */
	import { Banner, Button, Modal, Select, TextField } from "@yard/shared/ui";
	import type { ConfigEditor } from "./config-editor.svelte.ts";

	interface Props {
		editor: ConfigEditor;
		onclose: () => void;
	}

	let { editor, onclose }: Props = $props();
	const LAYER = { org: "org default", workspace: "workspace", project: "project" } as const;
</script>

<Modal width={620} sheet label={editor.isNew ? "New app" : `Edit ${editor.name}`} onclose={() => !editor.saving && onclose()}>
	<div class="flex min-h-0 flex-1 flex-col" data-dialog="app-config" data-layer={editor.layer}>
		<div class="flex flex-col gap-[4px] px-[20px] pt-[18px] pb-[10px]">
			<h2 class="m-0 text-[16px] font-semibold">{editor.isNew ? "New app" : `Edit ${editor.name}`}<span class="ml-[8px] font-mono text-[11px] font-normal text-fg-4">{editor.repo} · {LAYER[editor.layer]}</span></h2>
			{#if editor.note}<p class="m-0 text-[12.5px] leading-[1.5] text-fg-3">{editor.note}</p>{/if}
		</div>
		<div class="flex min-h-0 flex-1 flex-col gap-[10px] overflow-auto px-[20px] pb-[14px]">
			{#if editor.isNew}
				<div class="flex flex-wrap gap-[10px]">
					{#if editor.repos.length > 1}
						<Select label="Repository" value={editor.repo} options={editor.repos.map((repo) => ({ value: repo, label: repo }))} onchange={(value) => (editor.repo = value)} class="min-w-[160px] flex-1" />
					{/if}
					<TextField label="Name" mono size="sm" placeholder="web" value={editor.name} oninput={(value) => (editor.name = value.trim())} class="min-w-[160px] flex-1" />
				</div>
			{/if}
			<label class="flex min-h-0 flex-1 flex-col gap-[6px]">
				<span class="text-[12px] text-fg-3">Spec (JSON)</span>
				<textarea
					class="min-h-[260px] flex-1 resize-y rounded-[9px] border border-line-2 bg-input px-[12px] py-[10px] font-mono text-[12px] leading-[1.5] text-fg outline-none focus:border-accent"
					spellcheck="false"
					value={editor.text}
					oninput={(event) => {
						editor.text = event.currentTarget.value;
						editor.error = null;
					}}
					data-app-spec
				></textarea>
			</label>
			<p class="m-0 text-[11.5px] leading-[1.5] text-fg-5">
				kind: service, static, dockerfile or database. Commands run on the hoster. <code class="font-mono">{"{{secret:NAME}}"}</code> and <code class="font-mono">{"{{app.<name>.url}}"}</code> are filled in at start.
			</p>
			{#if editor.error}<Banner tone="red">{editor.error}</Banner>{/if}
		</div>
		<div class="flex flex-none justify-end gap-[8px] border-t border-line px-[20px] py-[12px]">
			<Button variant="ghost" size="sm" disabled={editor.saving} onclick={onclose}>Cancel</Button>
			<Button variant="ink" size="sm" class="!px-[14px]" loading={editor.saving} onclick={() => void editor.save()}>Save</Button>
		</div>
	</div>
</Modal>
