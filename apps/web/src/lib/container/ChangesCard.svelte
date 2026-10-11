<script lang="ts">
	/*
	 * The Changes card of a project's page: the files its worktrees changed against their base, the most changed
	 * first, and the way to the Git view for all of them.
	 */
	import { Icon, PageCard, Spinner } from "@yard/shared/ui";
	import type { ContainerDto } from "#lib/state/containers.svelte.ts";
	import { filesCount } from "./project-page.ts";
	import type { ProjectChanges } from "./project-changes.svelte.ts";

	interface Props {
		container: ContainerDto;
		changes: ProjectChanges;
		/** The Git view's address. */
		gitHref: string;
		/** Files listed before "Review all N files". */
		shown?: number;
	}

	let { container, changes, gitHref, shown = 3 }: Props = $props();

	const files = $derived(changes.files ?? []);
	const several = $derived(container.repos.filter((repo) => repo.mode === "worktree").length > 1);
</script>

{#snippet numbers(additions: number, deletions: number)}
	<span class="flex flex-none items-center gap-1.5 font-mono text-small"><span class="text-ok-text">+{additions}</span><span class="text-danger-text">−{deletions}</span></span>
{/snippet}

<PageCard title="Changes" data={{ "data-project-card": "changes", "data-changed-files": changes.files ? String(files.length) : undefined }}>
	{#snippet aside()}
		{#if changes.files && files.length > 0}<span>{filesCount(files.length)}</span>{/if}
		{#if container.additions || container.deletions}{@render numbers(container.additions, container.deletions)}{/if}
	{/snippet}
	{#if changes.files === null}
		<p class="m-0 flex items-center gap-2 text-body text-fg-muted" role="status"><Spinner size={14} />Reading the changes.</p>
	{:else if files.length === 0}
		<p class="m-0 text-body text-fg-muted" data-changes-state={changes.failed ? "error" : "empty"}>{changes.failed ? "The changes cannot be read right now." : "No changes yet."}</p>
	{:else}
		<ul class="m-0 flex list-none flex-col p-0">
			{#each files.slice(0, shown) as file (`${file.repo}:${file.path}`)}
				<li class="flex min-h-8 items-center gap-2" data-changed-file={file.path}>
					<Icon name="file" size={16} class="flex-none text-fg-muted" />
					<!-- Cut at the start: the file's name is what tells the rows apart. -->
					<span class="min-w-0 flex-1 truncate text-left font-mono text-small text-fg [direction:rtl]" title={several ? `${file.repo}: ${file.path}` : file.path}><bdi>{file.path}</bdi></span>
					{@render numbers(file.additions, file.deletions)}
				</li>
			{/each}
		</ul>
		<a href={gitHref} class="inline-flex min-h-6 items-center self-start text-small text-accent-text underline underline-offset-2 hover:text-fg max-sm:min-h-11" data-changes-review>{files.length === 1 ? "Review the file" : `Review all ${files.length} files`}</a>
	{/if}
</PageCard>
