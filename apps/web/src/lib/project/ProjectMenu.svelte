<script lang="ts">
	/* The project menu: everything about the project as a whole that has no place of its own on its tabs. */
	import { Menu, MenuDivider, MenuItem } from "@yard/shared/ui";
	import type { ProjectPage } from "./project.svelte.ts";

	interface Props {
		project: ProjectPage;
		anchor: HTMLElement;
	}

	let { project, anchor }: Props = $props();
	const target = $derived(project.container!);
	const session = $derived(project.session);
	const close = () => (project.menuAnchor = null);
</script>

<Menu {anchor} placement="bottom-end" width={260} label="Project menu" onclose={close}>
	{#if target.reportAt}
		<MenuItem onselect={() => void project.exportReport("markdown")}><span data-project-command="export-md">Export the report as Markdown</span></MenuItem>
		<MenuItem onselect={() => void project.exportReport("pdf")}><span data-project-command="export-pdf">Export the report as PDF</span></MenuItem>
		<MenuItem onselect={() => void project.showFollowUps()}><span data-project-command="follow-ups">Follow-ups</span></MenuItem>
	{/if}
	{#if project.screenshots.length}<MenuItem onselect={() => project.showScreenshots()}><span data-project-command="screenshots">Screenshots</span></MenuItem>{/if}
	{#if target.reportAt || project.screenshots.length}<MenuDivider />{/if}
	{#if project.canEdit}
		<MenuItem onselect={() => (project.renaming = true)}><span data-project-command="rename">Rename</span></MenuItem>
		<MenuItem onselect={() => (project.depthDraft = target.verificationDepth ?? "")}><span data-project-command="depth">Verification depth…</span></MenuItem>
		<MenuItem onselect={() => void session.chatLogToCanvas(target.id)}><span data-project-command="chat-log">{target.chatLogBlockId ? "Show chat log in the workspace" : "Add chat log to the workspace"}</span></MenuItem>
		<MenuItem disabled={target.status === "creating"} onselect={() => session.takeFiles(target.id)}><span data-project-command="take-files">Take files into the workspace…</span></MenuItem>
		<MenuItem disabled={target.status === "creating"} onselect={() => (project.shotAnchor = anchor)}><span data-project-command="screenshot">Take a screenshot…</span></MenuItem>
		<MenuDivider />
		<MenuItem onselect={() => session.closeContainer(target.id, target.slug)}><span data-project-command="close">Close project</span></MenuItem>
		<MenuItem tone="danger" onselect={() => session.deleteContainer(target.id, target.slug)}><span data-project-command="delete">Delete project…</span></MenuItem>
	{/if}
</Menu>
