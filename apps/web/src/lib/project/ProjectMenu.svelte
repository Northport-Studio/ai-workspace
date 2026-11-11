<script lang="ts">
	/*
	 * The project menu: the views that are not tabs (Overview, all the context, Crew), the big chat, and what ends the
	 * project. Everything else is where it belongs: the next step, the chat, Plan, Files, the context row, the title.
	 */
	import { Menu, MenuItem } from "@yard/shared/ui";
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

<Menu {anchor} placement="bottom-end" width={240} label="Project menu" onclose={close}>
	{#each project.moreViews as view (view.id)}
		<MenuItem onselect={() => (close(), project.go(view.id))}><span data-project-view-item={view.id}>{view.label}</span></MenuItem>
	{/each}
	{#if !project.narrow}
		<MenuItem onselect={() => (close(), project.toggleBig())}><span data-project-command={project.big ? "show-work" : "big-chat"}>{project.big ? "Show the work" : "Big chat: put the work away"}</span></MenuItem>
	{/if}
	{#if project.canEdit}
		<MenuItem onselect={() => session.closeContainer(target.id, target.slug)}><span data-project-command="close">Close project</span></MenuItem>
		<MenuItem tone="danger" onselect={() => session.deleteContainer(target.id, target.slug)}><span data-project-command="delete">Delete project…</span></MenuItem>
	{/if}
</Menu>
