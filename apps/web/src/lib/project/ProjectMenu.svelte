<script lang="ts">
	/* The project menu: what ends the project. Everything else is where it belongs: the report, the chat, Files, Plan, Attached, the title. */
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

<Menu {anchor} placement="bottom-end" width={200} label="Project menu" onclose={close}>
	<MenuItem onselect={() => session.closeContainer(target.id, target.slug)}><span data-project-command="close">Close project</span></MenuItem>
	<MenuItem tone="danger" onselect={() => session.deleteContainer(target.id, target.slug)}><span data-project-command="delete">Delete project…</span></MenuItem>
</Menu>
