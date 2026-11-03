<script lang="ts" module>
	import type { IconName } from "../icons.ts";
	import type { RuleCardAgent } from "../resource/RuleCard.svelte";

	export interface DraftRepoRow {
		id: string;
		name: string;
		/** "Worktree from main", "Read-only at fix/x"; empty while it is not ticked. */
		detail: string;
		ticked: boolean;
		/** Marked read-only in the workspace: its branch button offers only the branch it reads. */
		readOnly?: boolean;
	}

	export interface DraftRuleRow {
		id: string;
		name: string;
		agents: RuleCardAgent[];
	}

	/** What a draft starts as. */
	export interface DraftStartOption {
		value: string;
		label: string;
		icon?: IconName;
	}
</script>

<script lang="ts">
	/*
	 * The draft's Set up: what it is about, the repositories, the crew's rules, the directory, and what it starts as.
	 * Start and Create empty end it. Stateless: `rule` draws a rule unfolded, by what the caller gives it.
	 */
	import type { Snippet } from "svelte";
	import Button from "../Button.svelte";
	import Checkbox from "../Checkbox.svelte";
	import Icon from "../Icon.svelte";
	import Segmented from "../controls/Segmented.svelte";
	import AgentLogo from "../resource/AgentLogo.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		about: string;
		repos: DraftRepoRow[];
		rules: DraftRuleRow[];
		/** "project/resumable-uploads": all repositories on this branch. */
		branch?: string;
		/** "projects/resumable-uploads/". */
		directory: string;
		attached: number;
		starts: DraftStartOption[];
		start: string;
		/** Said under what it starts as; `extra` is a control that goes with it (autonomy). */
		startLine?: string;
		extra?: Snippet;
		/** The rule unfolded, and what it unfolds to. */
		openRule?: string | null;
		rule?: Snippet<[string]>;
		/** Why it cannot start. */
		blocked?: string | null;
		busy?: boolean;
		/** Can an empty project be made of it. */
		canEmpty?: boolean;
		onabout: (text: string) => void;
		onrepo: (id: string, ticked: boolean) => void;
		onbranch?: (id: string, anchor: HTMLElement) => void;
		onstart: (value: string) => void;
		ontogglerule: (id: string) => void;
		onback: () => void;
		onempty: () => void;
		ongo: () => void;
	}

	let { about, repos, rules, branch, directory, attached, starts, start, startLine, extra, openRule = null, rule, blocked = null, busy = false, canEmpty = true, onabout, onrepo, onbranch, onstart, ontogglerule, onback, onempty, ongo }: Props = $props();
	const HEAD = "m-0 mb-2 text-body font-bold";
	const LIST = "m-0 flex list-none flex-col divide-y divide-line rounded-panel border border-line p-0";
</script>

<div class="flex max-h-full min-h-0 flex-col rounded-panel border border-line bg-surface shadow-overlay" data-draft-setup role="region" aria-label="Set up the project">
	<div class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
		<textarea class="min-h-[28px] w-full resize-none rounded-control border-none bg-transparent p-0 text-body text-fg outline-none placeholder:text-fg-muted" rows="1" aria-label="What needs doing" placeholder="What needs doing?" value={about} oninput={(event) => onabout(event.currentTarget.value)} data-draft-about></textarea>
		<div class="grid gap-4 md:grid-cols-2">
			<section aria-label="Repositories" data-draft-repos>
				<h2 class={HEAD}>Repositories</h2>
				{#if repos.length}
					<ul class={LIST}>
						{#each repos as repo (repo.id)}
							<li class="flex min-h-[35px] min-w-0 items-center gap-2 py-1 pl-3 pr-3 max-sm:min-h-11" data-draft-repo={repo.name} data-draft-ticked={repo.ticked}>
								<Checkbox checked={repo.ticked} size={18} label="Work in {repo.name}" onchange={(on) => onrepo(repo.id, on)} />
								<span class="min-w-0 flex-1 truncate font-mono text-small">{repo.name}</span>
								{#if repo.ticked && repo.detail}
									{#if onbranch}
										<button type="button" class="flex-none rounded-control border-none bg-transparent px-1 py-0.5 text-small text-fg-muted hover:bg-surface-hover hover:text-fg" data-draft-branch onclick={(event) => onbranch(repo.id, event.currentTarget)}>{repo.detail}</button>
									{:else}
										<span class="flex-none text-small text-fg-muted">{repo.detail}</span>
									{/if}
								{/if}
							</li>
						{/each}
					</ul>
				{:else}
					<p class="m-0 text-small text-fg-muted" data-draft-repos-empty>No repositories on this workspace yet: it works in its own files.</p>
				{/if}
				{#if branch && repos.some((repo) => repo.ticked)}<p class="m-0 mt-2 text-small text-fg-muted">All on one branch, <span class="font-mono">{branch}</span></p>{/if}
			</section>
			<section aria-label="Crew rules" data-draft-rules>
				<h2 class={HEAD}>Crew rules</h2>
				{#if rules.length}
					<ul class={LIST}>
						{#each rules as item (item.id)}
							{@const open = openRule === item.id}
							<li class="min-w-0" data-draft-rule={item.id}>
								<button type="button" class="flex min-h-[35px] w-full min-w-0 items-center gap-2 border-none bg-transparent px-3 py-1 text-left text-small font-medium text-fg hover:bg-surface-hover max-sm:min-h-11" aria-expanded={open} onclick={() => ontogglerule(item.id)}>
									<span class="min-w-0 flex-1 truncate">{item.name}</span>
									{#each item.agents as agent (agent.id)}<AgentLogo provider={agent.provider} size={18} />{/each}
									<Icon name={open ? "chevron-up" : "chevron-down"} size={14} class="flex-none text-fg-muted" />
								</button>
								{#if open && rule}<div class="border-t border-line">{@render rule(item.id)}</div>{/if}
							</li>
						{/each}
					</ul>
					<p class="m-0 mt-2 text-small text-fg-muted">From the workspace. Change them for this project if you need to.</p>
				{:else}
					<p class="m-0 text-small text-fg-muted">The workspace's default agent does the work.</p>
				{/if}
			</section>
		</div>
		<p class="m-0 flex min-w-0 items-center gap-2 text-small text-fg-muted" data-draft-directory><Icon name="folder" size={16} class="flex-none" /><span class="min-w-0 truncate">Works in its own directory, <span class="font-mono text-fg">{directory}</span></span></p>
		<section class="flex flex-wrap items-center gap-x-3 gap-y-2" aria-label="What it starts as" data-draft-starts>
			<Segmented items={starts.map((one) => ({ value: one.value, label: one.label }))} value={start} label="What it starts as" onchange={onstart} />
			{#if extra}{@render extra()}{/if}
			{#if startLine}<span class={cx("min-w-0 basis-full text-small text-fg-muted")} data-draft-start-line>{startLine}</span>{/if}
		</section>
	</div>
	{#if blocked}<p class="m-0 px-4 pb-2 text-small text-warn-text" role="status" data-draft-blocked>{blocked}</p>{/if}
	<div class="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3">
		<span data-draft-back><Button variant="secondary" onclick={onback}>Back</Button></span>
		<span class="flex flex-wrap items-center gap-2">
			<span class="text-small text-fg-muted" data-draft-attached={attached}>{attached} attached</span>
			{#if canEmpty}<span data-draft-empty-project><Button variant="secondary" disabled={!!blocked || busy} onclick={onempty}>Create empty</Button></span>{/if}
			<span data-draft-start><Button variant="primary" loading={busy} disabled={!!blocked} onclick={ongo}>Start</Button></span>
		</span>
	</div>
</div>
