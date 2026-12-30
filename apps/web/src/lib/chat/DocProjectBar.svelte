<script lang="ts">
	/* A doc's chat with a project: how far its work is, and the way to the project. */
	import { Icon, Spinner } from "@yard/shared/ui";

	let { project, onopen }: { project: { working: boolean; progress: string | null }; onopen: () => void } = $props();
</script>

<div class="flex flex-none items-center gap-2 border-b border-line px-3 py-2 text-(length:--text-sm)/(--lh)" data-project-tab>
	{#if project.working}<Spinner size={12} />{:else}<Icon name="layers" size={14} class="text-(--text-2)" />{/if}
	<span class="min-w-0 flex-1 truncate">{project.working ? `Working${project.progress ? ` ${project.progress}` : ""}` : project.progress ? `Done ${project.progress}` : "Project"}</span>
	<button type="button" class="inline-flex h-7 items-center gap-1 rounded-(--r-2) border border-line bg-bg px-2 text-(length:--text-sm)/(--lh) text-fg hover:bg-(--hover)" onclick={onopen}><Icon name="external-link" size={12} />Open project</button>
</div>
