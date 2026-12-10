<script lang="ts">
	/*
	 * Tools & files on the Actions page: the toolbox (programs every action may call, each with the install script that
	 * sets it up on the runner, and where it is cached) and the files/ folders actions read and write by name, each with
	 * what it holds, who uses it, its size and how long its files are kept. Add a tool shows the install's log.
	 */
	import { untrack } from "svelte";
	import { ActionTable, Banner, Button, DialogBody, DialogFooter, DialogHeader, Icon, Modal, Segmented, Spinner, TextArea, TextField } from "@yard/shared/ui";
	import type { ActionToolboxState, FolderDraft } from "./toolbox.svelte.ts";

	interface Props {
		toolbox: ActionToolboxState;
	}

	let { toolbox }: Props = $props();

	$effect(() => untrack(() => void toolbox.load()));

	const tool = $derived(toolbox.tool);
	const folder = $derived(toolbox.folder);
	const KEEP = [
		{ value: "all", label: "Keep all" },
		{ value: "last", label: "Last runs" },
		{ value: "days", label: "Days" },
	];
</script>

<div class="flex min-w-0 flex-col gap-6" data-actions-tools>
	{#if toolbox.error && !toolbox.toolbox}
		<Banner tone="red">The toolbox could not be read: {toolbox.error}</Banner>
	{:else if !toolbox.toolbox}
		<div class="flex justify-center py-6"><Spinner size={14} /></div>
	{:else}
		<section class="flex min-w-0 flex-col gap-2" aria-label="Toolbox">
			<div class="flex min-w-0 flex-wrap items-end gap-3">
				<div class="flex min-w-0 flex-1 flex-col gap-1">
					<h2 class="m-0 text-body font-bold">Toolbox</h2>
					<p class="m-0 text-small text-fg-muted">Programs every action of this workspace can call. Each has its install script, so the computer can set it up again.</p>
				</div>
				<Button variant="secondary" size="sm" disabled={!toolbox.canEdit} onclick={() => toolbox.addTool()}><Icon name="plus" size={14} /><span data-toolbox-add>Add a tool</span></Button>
			</div>
			<ActionTable label="Toolbox" columns={[{ label: "Tool", grow: 1 }, { label: "Version", grow: 1.4 }, { label: "Installed from", grow: 1.6 }, { label: "Cached", grow: 1 }]} rows={toolbox.toolRows} empty="No tools yet. A script that needs a program adds it here, or add one yourself." onremove={toolbox.canEdit ? (id) => void toolbox.removeTool(id) : undefined} removeLabel="Remove tool" />
		</section>

		<section class="flex min-w-0 flex-col gap-2" aria-label="Files actions use">
			<div class="flex min-w-0 flex-wrap items-end gap-3">
				<div class="flex min-w-0 flex-1 flex-col gap-1">
					<h2 class="m-0 text-body font-bold">Files actions use</h2>
					<p class="m-0 text-small text-fg-muted">Folders that stay between runs. Projects, people and agents put files here; actions read and write them by name, never by a path on someone's machine.</p>
				</div>
				<Button variant="secondary" size="sm" disabled={!toolbox.canEdit} onclick={() => toolbox.addFolder()}><Icon name="plus" size={14} /><span data-folders-add>Add a folder</span></Button>
			</div>
			<ActionTable label="Folders" columns={[{ label: "Folder", grow: 1.4 }, { label: "Holds", grow: 1.4 }, { label: "Used by", grow: 1 }, { label: "Size", grow: 0.7 }, { label: "Keep", grow: 0.8 }]} rows={toolbox.folderRows} empty="No folders named yet." onremove={toolbox.canEdit ? (id) => void toolbox.removeFolder(id) : undefined} removeLabel="Forget folder" />
		</section>

		<p class="m-0 flex min-w-0 items-start gap-2 rounded-panel bg-accent-subtle px-4 py-3 text-small text-fg"><Icon name="info" size={14} class="mt-0.5 flex-none" />Agents can use all of this too: they run actions as tools, add a tool when a script needs one, and read or write these folders. Each change becomes a new version you can check.</p>
	{/if}
</div>

{#if tool}
	<Modal label="Add a tool" width={600} sheet onclose={() => toolbox.closeTool()} data-dialog="add-action-tool">
		<DialogHeader title="Add a tool" description="Its install script runs on the computer and installs into $TOOLBOX; $TOOLBOX/bin is on every step's PATH." />
		<DialogBody>
			<div class="flex min-w-0 flex-col gap-3">
				<div class="flex min-w-0 flex-wrap gap-3">
					<TextField label="Name" mono value={tool.name} placeholder="steamcmd" autofocus oninput={(v) => (toolbox.tool = { ...tool, name: v })} class="min-w-[10rem] flex-1" />
					<TextField label="Version" mono value={tool.version} placeholder="latest" oninput={(v) => (toolbox.tool = { ...tool, version: v })} class="min-w-[10rem] flex-1" />
				</div>
				<TextField label="Installed from" value={tool.source} placeholder="Valve's download" oninput={(v) => (toolbox.tool = { ...tool, source: v })} />
				<div class="flex min-w-0 flex-col gap-1.5 font-mono [&_textarea]:font-mono">
					<TextArea label="Install script" rows={8} value={tool.script} oninput={(v) => (toolbox.tool = { ...tool, script: v })} />
				</div>
				{#if toolbox.installed}
					<div class="flex min-w-0 flex-col gap-1" data-toolbox-log={toolbox.installed.ok ? "ok" : "failed"}>
						<span class={["text-small font-semibold", toolbox.installed.ok ? "text-ok-text" : "text-danger-text"]}>{toolbox.installed.ok ? "Installed" : "The install failed"}</span>
						<pre class="m-0 max-h-60 min-w-0 overflow-auto whitespace-pre-wrap break-all rounded-control border border-line bg-bg-subtle p-3 font-mono text-small">{toolbox.installed.log || "(no output)"}</pre>
					</div>
				{/if}
				{#if toolbox.saveError}<Banner tone="red">{toolbox.saveError}</Banner>{/if}
			</div>
		</DialogBody>
		<DialogFooter>
			{#if toolbox.toolProblem && tool.name}<span class="mr-auto min-w-0 text-small text-fg-muted">{toolbox.toolProblem}</span>{/if}
			<Button variant="secondary" size="md" disabled={toolbox.saving} onclick={() => toolbox.closeTool()}>{toolbox.installed ? "Close" : "Cancel"}</Button>
			<Button variant="primary" size="md" loading={toolbox.saving} disabled={!!toolbox.toolProblem} onclick={() => void toolbox.saveTool()}>{toolbox.installed ? "Install again" : "Add and install"}</Button>
		</DialogFooter>
	</Modal>
{/if}

{#if folder}
	<Modal label="Add a folder" width={520} sheet onclose={() => !toolbox.saving && (toolbox.folder = null)} data-dialog="add-action-folder">
		<DialogHeader title="Add a folder" description="A folder under files/ that actions, projects and agents share by name." />
		<DialogBody>
			<div class="flex min-w-0 flex-col gap-3">
				<TextField label="Folder" mono value={folder.path} autofocus oninput={(v) => (toolbox.folder = { ...folder, path: v })} />
				<TextField label="Holds" value={folder.holds} placeholder="Godot exports, one folder per version" oninput={(v) => (toolbox.folder = { ...folder, holds: v })} />
				<div class="flex min-w-0 flex-col gap-1.5">
					<span class="text-body font-semibold">Keep</span>
					<div class="flex min-w-0 flex-wrap items-center gap-2">
						<Segmented role="radio" label="Keep" items={KEEP} value={folder.keep} onchange={(v) => (toolbox.folder = { ...folder, keep: v as FolderDraft["keep"] })} />
						{#if folder.keep !== "all"}<TextField size="sm" ariaLabel={folder.keep === "last" ? "How many runs" : "How many days"} value={folder.count} oninput={(v) => (toolbox.folder = { ...folder, count: v })} class="w-20" /><span class="text-small text-fg-muted">{folder.keep === "last" ? "runs' files" : "days"}</span>{/if}
					</div>
				</div>
				{#if toolbox.saveError}<Banner tone="red">{toolbox.saveError}</Banner>{/if}
			</div>
		</DialogBody>
		<DialogFooter>
			{#if toolbox.folderProblem}<span class="mr-auto min-w-0 text-small text-fg-muted">{toolbox.folderProblem}</span>{/if}
			<Button variant="secondary" size="md" disabled={toolbox.saving} onclick={() => (toolbox.folder = null)}>Cancel</Button>
			<Button variant="primary" size="md" loading={toolbox.saving} disabled={!!toolbox.folderProblem} onclick={() => void toolbox.saveFolder()}>Add folder</Button>
		</DialogFooter>
	</Modal>
{/if}
