<script lang="ts">
	/*
	 * The Sub-projects card of a project's Overview: its open sub-projects (projects of their own, on this project's
	 * branch, each with its own box and chat), each with its state and branch. Several are picked with their boxes and
	 * acted on with the same bar as the Projects page; "New sub-project" makes one without starting it.
	 */
	import { Button, Card, Checkbox, Icon, SelectionBar, Status, TextField } from "@yard/shared/ui";
	import type { ContainerDto } from "#lib/state/containers.svelte.ts";
	import { projectStatus } from "#lib/workspace/project-groups.ts";
	import ProjectBulkDialogs from "#lib/workspace/ProjectBulkDialogs.svelte";
	import type { SubProjects } from "./sub-projects.svelte.ts";

	interface Props {
		subs: SubProjects;
		/** The parent's branch the sub-projects start from, when it has one. */
		branch: string | null;
		canEdit: boolean;
		hrefOf: (container: ContainerDto) => string;
		/** The workspace waits for checks before it merges from the queue. */
		waitForChecks: boolean;
		queueBusy: boolean;
		onsettings: () => void;
	}

	let { subs, branch, canEdit, hrefOf, waitForChecks, queueBusy, onsettings }: Props = $props();
	$effect(() => subs.sync());
	const COLUMNS = "grid-template-columns:28px minmax(0,1fr) minmax(0,150px) minmax(0,200px)";
	const waiting = $derived(subs.children.filter((c) => projectStatus(c).tone === "warn").length);
	const drafts = $derived(subs.children.filter((c) => c.unstarted || c.status === "draft").length);
</script>

{#if subs.children.length || canEdit}
	<Card page title="Sub-projects" id="sub-projects" data={{ "data-overview-card": "sub-projects", "data-sub-projects": String(subs.children.length) }}>
		{#snippet actions()}
			{#if subs.children.length}<span>{subs.children.length}{waiting ? ` · ${waiting} need${waiting === 1 ? "s" : ""} you` : ""}{drafts ? ` · ${drafts} draft${drafts === 1 ? "" : "s"}` : ""}</span>{/if}
			{#if canEdit && subs.draft === null}<Button size="xs" onclick={() => (subs.draft = "")} data-new-sub-project><Icon name="plus" size={14} class="flex-none" />New sub-project</Button>{/if}
		{/snippet}
		<div class="flex min-w-0 flex-col gap-3">
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">
				Projects of their own, each with its own box, chat and pull request.{#if branch}
					They start from this project's branch <code class="font-mono">{branch}</code> and move with it until it merges.{/if}
			</p>
			{#if subs.draft !== null}
				<form class="flex flex-wrap items-end gap-2" onsubmit={(event) => (event.preventDefault(), void subs.create())} data-sub-project-form>
					<span class="min-w-0 flex-1 basis-60"><TextField label="Title" value={subs.draft} placeholder="What the sub-project does" autofocus oninput={(value: string) => (subs.draft = value)} /></span>
					<Button type="submit" variant="primary" size="md" loading={subs.creating} disabled={!subs.draft.trim()}>Create</Button>
					<Button variant="ghost" size="md" onclick={() => (subs.draft = null)}>Cancel</Button>
				</form>
			{/if}
			{#if subs.children.length}
				<div class="-mx-4 flex min-w-0 flex-col" role="list" aria-label="Sub-projects">
					<div class="grid items-center gap-3 px-4 py-1.5 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)" style={COLUMNS}>
						<span>{#if canEdit}<Checkbox checked={subs.allState === true} mixed={subs.allState === "mixed"} label="Select all sub-projects" onchange={() => subs.toggleAll()} />{/if}</span>
						<span>Sub-project</span><span>State</span><span>Branch</span>
					</div>
					{#each subs.children as child (child.id)}
						{@const status = projectStatus(child)}
						{@const picked = subs.selection.has(child.id)}
						{@const worktree = child.repos.find((r) => r.mode === "worktree" && !r.worktreeRemoved)}
						<div class={["grid min-h-12 items-center gap-3 border-t border-line px-4", picked && "bg-(--press)"]} style={COLUMNS} role="listitem" data-sub-project={child.slug}>
							<span>{#if canEdit}<Checkbox checked={picked} label={`Select ${child.title}`} onchange={() => subs.pick(child.id, false)} />{/if}</span>
							<a class="min-w-0 truncate text-(length:--text-md)/(--lh) font-medium text-fg no-underline hover:underline" href={hrefOf(child)}>{child.title || child.slug}</a>
							<span class="flex min-w-0"><Status variant="plain" label={child.unstarted ? "Not started" : status.label} tone={child.unstarted ? "neutral" : status.tone} class="min-w-0 shrink" /></span>
							<span class="flex min-w-0 items-center gap-1 text-(length:--text-sm)/(--lh) text-(--text-2)">{#if worktree}<Icon name="git-branch" size={14} class="flex-none" /><span class="truncate font-mono" title={`${worktree.branch} → ${worktree.base.replace(/^origin\//, "")}`}>{worktree.branch}</span>{:else}None{/if}</span>
						</div>
					{/each}
				</div>
				{#if subs.picked.length && subs.actions.length}
					<SelectionBar count={subs.picked.length} label="Selected sub-projects" variant="row" actions={subs.actions} running={subs.bulk.running} onaction={(id) => subs.bulk.ask(id, subs.picked)} onclear={() => subs.selection.clear()} data={{ "data-sub-projects-bar": String(subs.picked.length) }} />
				{/if}
			{:else if subs.draft === null}
				<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">None yet. Make follow-ups of the report into sub-projects, or start one here.</p>
			{/if}
		</div>
	</Card>
	<ProjectBulkDialogs bulk={subs.bulk} {waitForChecks} {queueBusy} {onsettings} />
{/if}
