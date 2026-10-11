<script lang="ts">
	/*
	 * Edits one app's config: a form for the fields most apps set, over the JSON it writes into. Either can be edited;
	 * the editor checks the JSON against AppSpec before it is sent.
	 */
	import { Banner, Button, Modal, Select, Tag, TextField } from "@yard/shared/ui";
	import type { ConfigEditor } from "./config-editor.svelte.ts";

	interface Props {
		editor: ConfigEditor;
		onclose: () => void;
	}

	let { editor, onclose }: Props = $props();
	const LAYER = { org: "Org default", workspace: "Workspace", project: "Project" } as const;
	const KINDS = [
		{ value: "service", label: "Service", hint: "A process that keeps running: a web app, an API, a worker" },
		{ value: "static", label: "Static site", hint: "Built once, then a folder is served" },
		{ value: "dockerfile", label: "Dockerfile", hint: "Built from the repository's own Dockerfile" },
		{ value: "database", label: "Database", hint: "Postgres, MySQL or Redis, with its data kept" },
	];
	const ENGINES = [
		{ value: "postgres", label: "Postgres" },
		{ value: "mysql", label: "MySQL" },
		{ value: "redis", label: "Redis" },
	];
	const fields = $derived(editor.fields);
</script>

<Modal width={620} sheet label={editor.isNew ? "New app" : `Edit ${editor.name}`} onclose={() => !editor.saving && onclose()}>
	<div class="flex min-h-0 flex-1 flex-col" data-dialog="app-config" data-layer={editor.layer}>
		<div class="flex flex-col gap-[4px] px-[20px] pt-[18px] pb-[10px]">
			<div class="flex flex-wrap items-center gap-[8px]">
				<h2 class="m-0 text-body font-semibold">{editor.isNew ? "New app" : `Edit ${editor.name}`}</h2>
				<span class="font-mono text-small text-fg-muted">{editor.repo}</span>
				<Tag>{LAYER[editor.layer]}</Tag>
			</div>
			{#if editor.note}<p class="m-0 text-small text-fg-muted">{editor.note}</p>{/if}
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
			{#if fields}
				<div class="grid grid-cols-2 gap-[10px] max-[480px]:grid-cols-1" data-app-form data-app-kind={fields.kind}>
					<Select label="Kind" full value={fields.kind} options={KINDS} onchange={(value) => editor.setField("kind", value as typeof fields.kind)} />
					{#if fields.kind === "database"}
						<Select label="Engine" full value={fields.engine || "postgres"} options={ENGINES} onchange={(value) => editor.setField("engine", value)} />
					{:else}
						<TextField label="Port" mono size="sm" placeholder="3000" value={fields.port} oninput={(value) => editor.setField("port", value)} />
						<TextField label="Folder in the repository" mono size="sm" placeholder="apps/web" value={fields.workdir} oninput={(value) => editor.setField("workdir", value.trim())} />
						<TextField label="Build command" mono size="sm" placeholder="bun install" value={fields.build} oninput={(value) => editor.setField("build", value)} />
						{#if fields.kind === "service"}
							<TextField label="Start command" mono size="sm" placeholder="bun run start" value={fields.start} oninput={(value) => editor.setField("start", value)} class="col-span-2 max-[480px]:col-span-1" />
						{:else if fields.kind === "static"}
							<TextField label="Folder to publish" mono size="sm" placeholder="dist" value={fields.publishDir} oninput={(value) => editor.setField("publishDir", value.trim())} class="col-span-2 max-[480px]:col-span-1" />
						{:else}
							<TextField label="Dockerfile" mono size="sm" placeholder="Dockerfile" value={fields.file} oninput={(value) => editor.setField("file", value.trim())} class="col-span-2 max-[480px]:col-span-1" />
						{/if}
					{/if}
				</div>
			{:else}
				<p class="m-0 text-small text-fg-muted" data-app-form-waiting>The form comes back once the JSON below is valid again.</p>
			{/if}
			<label class="flex min-h-0 flex-1 flex-col gap-[6px]">
				<span class="text-small text-fg-muted">Everything, as JSON</span>
				<textarea
					class="min-h-[180px] flex-1 resize-y rounded-panel border border-line-strong bg-bg px-[12px] py-[10px] font-mono text-small text-fg outline-none focus:border-accent"
					spellcheck="false"
					value={editor.text}
					oninput={(event) => {
						editor.text = event.currentTarget.value;
						editor.error = null;
					}}
					data-app-spec
				></textarea>
			</label>
			<p class="m-0 text-small text-fg-muted">
				The form writes into this. Commands run on the runner that hosts the apps. <code class="font-mono">{"{{secret:NAME}}"}</code> and <code class="font-mono">{"{{app.<name>.url}}"}</code> are filled in at start.
			</p>
			{#if editor.error}<Banner tone="red">{editor.error}</Banner>{/if}
		</div>
		<div class="flex flex-none justify-end gap-[8px] border-t border-line px-[20px] py-[12px]">
			<Button variant="ghost" size="sm" disabled={editor.saving} onclick={onclose}>Cancel</Button>
			<Button variant="primary" size="sm" class="!px-[14px]" loading={editor.saving} onclick={() => void editor.save()}>Save</Button>
		</div>
	</div>
</Modal>
