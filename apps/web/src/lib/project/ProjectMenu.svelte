<script lang="ts">
	/*
	 * The project menu: the views that are not tabs (Overview, all the context, Crew), the big chat, and what ends the
	 * project. Everything else is where it belongs: the next step, the chat, Plan, Files, the context row, the title.
	 */
	import { Menu, MenuDivider, MenuItem } from "@yard/shared/ui";
	import type { ProjectPage } from "./project.svelte.ts";
	import { parentChoices } from "./sub-projects.svelte.ts";

	interface Props {
		project: ProjectPage;
		anchor: HTMLElement;
	}

	let { project, anchor }: Props = $props();
	const target = $derived(project.container!);
	const session = $derived(project.session);
	const close = () => ((project.menuAnchor = null), (project.moving = false));
	/** "Move under…": the open projects it may go under (no cycle, at most three levels). */
	const choices = $derived(project.moving ? parentChoices(session.containers, target) : []);
	async function moveUnder(parentId: string | null, title?: string) {
		close();
		const moved = await project.containers.setParent(target.id, parentId);
		if (moved) session.toast(parentId ? `Moved under ${title}` : "Moved to the top level");
		else session.toast(project.containers.error ?? "The project could not be moved.", "error");
	}
</script>

{#if project.moving}
	<Menu {anchor} placement="bottom-end" width={300} label="Move under" onclose={close}>
		{#each choices.slice(0, 50) as choice (choice.id)}
			<MenuItem onselect={() => void moveUnder(choice.id, choice.title)}><span class="block truncate" data-move-under={choice.slug}>{choice.title || choice.slug}</span></MenuItem>
		{:else}
			<MenuItem disabled onselect={() => {}}>No project it can go under</MenuItem>
		{/each}
	</Menu>
{:else}
<!-- "Move under…" swaps this menu for the list of projects: closing after that choice keeps the list open. -->
<Menu {anchor} placement="bottom-end" width={240} label="Project menu" onclose={() => (project.moving ? undefined : close())}>
	{#each project.moreViews as view (view.id)}
		<MenuItem onselect={() => (close(), project.go(view.id))}><span data-project-view-item={view.id}>{view.label}</span></MenuItem>
	{/each}
	{#if !project.narrow}
		<MenuItem onselect={() => (close(), project.toggleBig())}><span data-project-command={project.big ? "show-work" : "big-chat"}>{project.big ? "Show the work" : "Big chat: put the work away"}</span></MenuItem>
	{/if}
	{#if project.canEdit}
		<MenuDivider />
		<MenuItem onselect={() => (project.moving = true)}><span data-project-command="move-under">Move under…</span></MenuItem>
		{#if target.parentId}<MenuItem onselect={() => void moveUnder(null)}><span data-project-command="move-top">Move to top level</span></MenuItem>{/if}
		<MenuDivider />
		<MenuItem onselect={() => session.closeContainer(target.id, target.slug)}><span data-project-command="close">Close project</span></MenuItem>
		<MenuItem tone="danger" onselect={() => session.deleteContainer(target.id, target.slug)}><span data-project-command="delete">Delete project…</span></MenuItem>
	{/if}
</Menu>
{/if}
