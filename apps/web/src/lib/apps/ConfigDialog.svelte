<script lang="ts">
	/*
	 * Edits one app's config: a form for the fields most apps set, over the JSON it writes into. Either can be edited;
	 * the editor checks the JSON against AppSpec before it is sent.
	 */
	import { AppEnvList, Banner, Button, DialogBody, DialogFooter, DialogHeader, Modal, Select, Spinner, TextField } from "@yard/shared/ui";
	import type { ConfigEditor } from "./config-editor.svelte.ts";

	interface Props {
		editor: ConfigEditor;
		onclose: () => void;
	}

	let { editor, onclose }: Props = $props();
	/** Where the config lives, after the repository: "From atlas, for this workspace". */
	const LAYER = { org: "as the org default", workspace: "for this workspace", project: "for this project only" } as const;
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
	const env = $derived(editor.env);

	// Opened from an app's "N need a value": straight to the Environment section.
	let envSection = $state<HTMLElement>(); // ui-state: the environment section's element
	$effect(() => {
		if (editor.focus === "env" && envSection && env?.loaded) envSection.scrollIntoView({ block: "start" });
	});
</script>

<Modal width={680} sheet label={editor.isNew ? "New app" : `Edit ${editor.name}`} onclose={() => !editor.saving && onclose()}>
	<div class="flex min-h-0 flex-1 flex-col" data-dialog="app-config" data-layer={editor.layer}>
		<DialogHeader title={editor.isNew ? "New app" : `Edit ${editor.name}`} description="From {editor.repo}, {LAYER[editor.layer]}" />
		<DialogBody class="flex-1 gap-[10px] pt-1.5 pb-[14px]">
			{#if editor.note}<p class="m-0 text-(length:--text-sm) text-(--text-2)">{editor.note}</p>{/if}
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
						{#if fields.kind === "service" || fields.kind === "dockerfile"}
							<TextField label="Release (runs before start)" mono size="sm" placeholder="bun run db:migrate" value={fields.release} oninput={(value) => editor.setField("release", value)} class="col-span-2 max-[480px]:col-span-1" />
						{/if}
					{/if}
				</div>
			{:else}
				<p class="m-0 text-(length:--text-sm) text-(--text-2)" data-app-form-waiting>The form comes back once the JSON below is valid again.</p>
			{/if}
			<!-- With the Environment below, the JSON keeps its height and the dialog scrolls; alone, it fills the dialog. -->
			<label class={env ? "flex flex-none flex-col gap-[6px]" : "flex min-h-0 flex-1 flex-col gap-[6px]"}>
				<span class="text-(length:--text-sm) text-(--text-2)">Everything, as JSON</span>
				<textarea
					class="min-h-[180px] flex-1 resize-y rounded-(--r-3) border border-line-strong bg-bg px-[12px] py-[10px] font-mono text-(length:--text-sm) text-fg outline-none focus:border-accent-text"
					spellcheck="false"
					value={editor.text}
					oninput={(event) => {
						editor.text = event.currentTarget.value;
						editor.error = null;
					}}
					data-app-spec
				></textarea>
			</label>
			<p class="m-0 text-(length:--text-sm) text-(--text-2)">
				The form writes into this. Commands run on the computer that hosts the apps. <code class="font-mono">{"{{secret:NAME}}"}</code> and <code class="font-mono">{"{{app.<name>.url}}"}</code> are filled in at start.
			</p>
			{#if editor.error}<Banner tone="red">{editor.error}</Banner>{/if}
			{#if env}
				<section bind:this={envSection} class="flex flex-none flex-col gap-[8px] border-t border-line pt-[12px]" data-app-config-env>
					<div class="flex flex-wrap items-baseline gap-x-[8px]">
						<h3 class="m-0 text-(length:--text-md) font-semibold">Environment</h3>
						<span class="text-(length:--text-sm) text-(--text-2)">{env.issues ? `${env.issues} ${env.issues === 1 ? "needs" : "need"} attention` : "Everything this app runs with, and where each value comes from"}</span>
					</div>
					{#if !env.loaded && env.error}
						<Banner tone="red">{env.error}</Banner>
					{:else if !env.loaded}
						<div class="flex items-center gap-[8px] text-(length:--text-sm) text-(--text-2)"><Spinner />Reading the env…</div>
					{:else}
						<AppEnvList
							vars={env.vars}
							layer={env.layer}
							siblings={env.siblings}
							draft={env.draft}
							saving={env.saving}
							error={env.error}
							onedit={(name) => env.edit(name)}
							ondraft={(patch) => env.patch(patch)}
							onlink={(app) => env.link(app)}
							onsave={() => void env.save()}
							oncancel={() => env.cancel()}
							onremove={(name) => void env.remove(name)}
						/>
						<p class="m-0 text-(length:--text-sm) text-(--text-2)">Values are saved as you set them, apart from the form above. Values for all apps are under Environment on the Apps page.</p>
					{/if}
				</section>
			{/if}
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" size="md" disabled={editor.saving} onclick={onclose}>Cancel</Button>
			<Button variant="primary" size="md" loading={editor.saving} onclick={() => void editor.save()}>Save</Button>
		</DialogFooter>
	</div>
</Modal>
