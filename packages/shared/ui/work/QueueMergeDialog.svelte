<script lang="ts" module>
	/** How the queue merges each pull request. */
	export type QueueMergeMethod = "merge" | "squash" | "rebase";
	/**
	 * What the confirm sends: `into` is a branch to merge into instead of each pull request's base; `newProject` asks
	 * for a new project to merge into, whose agent summarizes the combined changes.
	 */
	export interface QueueMergeOptions {
		method: QueueMergeMethod;
		closeAfter: boolean;
		into?: string;
		newProject?: { title?: string };
	}
	/** Why a branch name cannot be merged into, or null: the same rules as the API's `MergeTargetBranch`. */
	export function branchProblem(name: string): string | null {
		const b = name.trim();
		if (!b) return "Name the branch.";
		if (b.length > 200 || !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(b)) return "Use letters, digits, '.', '_', '-' and '/'.";
		if (b.includes("..") || b.includes("//") || b.endsWith("/") || b.endsWith(".") || b.endsWith(".lock") || b.split("/").some((part) => part.startsWith("."))) return "That is not a valid branch name.";
		return null;
	}
	/** A selected project its open criteria keep out of the queue. */
	export interface QueueHeld {
		title: string;
		/** "9 must-haves open". */
		count: string;
		/** Its criteria. */
		href: string;
	}
</script>

<script lang="ts">
	/*
	 * "Queue for merge": the confirm Merge PRs uses, with the projects in the order they will be merged, the merge
	 * method, where they merge (each pull request's base, or one branch such as `staging` that several projects are
	 * gathered on before it goes to main), and whether each project is closed once merged. It says whether the queue
	 * waits for CI.
	 */
	import Checkbox from "../Checkbox.svelte";
	import ConfirmDialog from "../controls/ConfirmDialog.svelte";
	import Segmented from "../controls/Segmented.svelte";
	import TextField from "../TextField.svelte";

	type Method = QueueMergeMethod;

	interface Props {
		/** The project titles, in queue order. */
		titles: string[];
		/** Selected projects that are not done, and are left out. */
		skipped?: number;
		/** Selected projects left out for their open criteria, each with the way to them. */
		held?: QueueHeld[];
		/** A link to held criteria was followed. */
		onreview?: () => void;
		/** The workspace's "wait for CI checks" setting. */
		waitForChecks: boolean;
		busy?: boolean;
		onconfirm: (options: QueueMergeOptions) => void;
		oncancel: () => void;
		/** Opens the workspace settings where the CI switch is. */
		onsettings: () => void;
	}

	let { titles, skipped = 0, held = [], onreview, waitForChecks, busy = false, onconfirm, oncancel, onsettings }: Props = $props();

	// What the person picks in the dialog; it goes with the confirm.
	let method = $state<Method>("squash");
	let closeAfter = $state(true);
	let target = $state<"base" | "branch" | "project">("base");
	let branch = $state("staging");
	let projectTitle = $state("");
	const problem = $derived(target === "branch" ? branchProblem(branch) : target === "project" && projectTitle.trim().length > 80 ? "At most 80 characters." : null);

	const TARGETS = [
		{ value: "base", label: "Their base" },
		{ value: "branch", label: "Another branch" },
		{ value: "project", label: "A new project" },
	];

	function confirm() {
		if (target === "branch") onconfirm({ method, closeAfter, into: branch.trim() });
		else if (target === "project") onconfirm({ method, closeAfter, newProject: projectTitle.trim() ? { title: projectTitle.trim() } : {} });
		else onconfirm({ method, closeAfter });
	}

	const METHODS = [
		{ value: "squash", label: "Squash" },
		{ value: "merge", label: "Merge commit" },
		{ value: "rebase", label: "Rebase" },
	];
	const one = $derived(titles.length === 1);
	const none = $derived(titles.length === 0);
	const heldLine = $derived(held.length === 1 ? "This project is held by open acceptance criteria. Continue the work or accept it as it is on its Plan tab." : `These ${held.length} projects are held by open acceptance criteria. Continue the work or accept them as they are on their Plan tabs.`);
</script>

<ConfirmDialog
	title={none ? "Nothing can be queued yet" : one ? `Queue “${titles[0]}” for merge?` : `Queue ${titles.length} projects for merge?`}
	body={none ? heldLine : `Yard merges ${one ? "its pull requests" : "their pull requests one project at a time, in this order"}, as you: it pushes and opens pull requests where needed, and merges the base branch in when it conflicts. Conflicts git cannot merge go to the project's agent. This runs on the server; you can close the page.${skipped ? `\n${skipped} selected ${skipped === 1 ? "project is" : "projects are"} not done and ${skipped === 1 ? "is" : "are"} left out.` : ""}`}
	confirmLabel="Queue for merge"
	{busy}
	informOnly={none}
	confirmDisabled={!!problem}
	onconfirm={confirm}
	{oncancel}
>
	<div class="mt-[6px] flex flex-col gap-[12px]" data-queue-dialog>
		{#if !none}
			<ol class="m-0 flex max-h-[160px] list-none flex-col gap-[4px] overflow-y-auto rounded-(--r-3) bg-bg p-[8px]" data-queue-list>
				{#each titles as title, i (i)}
					<li class="flex min-w-0 items-center gap-[8px] text-(length:--text-sm)/(--lh) text-fg">
						<span class="w-[18px] flex-none text-right text-(length:--text-sm)/(--lh) text-(--text-2)">{i + 1}</span>
						<span class="min-w-0 truncate">{title}</span>
					</li>
				{/each}
			</ol>
			<div class="flex flex-wrap items-center gap-[10px]">
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Merge method</span>
				<Segmented items={METHODS} value={method} label="Merge method" onchange={(value) => (method = value as Method)} />
			</div>
			<div class="flex flex-col gap-[8px]" data-queue-target={target}>
				<div class="flex flex-wrap items-center gap-[10px]">
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Merge into</span>
					<Segmented items={TARGETS} value={target} label="Merge into" onchange={(value) => (target = value as "base" | "branch" | "project")} />
				</div>
				{#if target === "branch"}
					<TextField label="Branch" ariaLabel="Branch to merge into" name="queue-into" mono size="sm" value={branch} error={problem} hint="Made from each pull request's base when it is missing. Each pull request is retargeted to it and merged there; open one pull request from it to main when they are ready together." oninput={(value) => (branch = value)} />
				{:else if target === "project"}
					<TextField label="Project title" ariaLabel="Title of the project to merge into" name="queue-into-project" size="sm" value={projectTitle} placeholder={`Merge ${titles.length} ${one ? "project" : "projects"}`} error={problem} hint="A new project on its own branch from the base. Each pull request is merged into it; its spec lists them with their summaries, and its agent checks they work together and summarizes all the changes. Its pull request takes them to main together." oninput={(value) => (projectTitle = value)} />
				{/if}
			</div>
			<label class="flex cursor-pointer items-center gap-[9px] text-(length:--text-sm)/(--lh) text-fg">
				<Checkbox checked={closeAfter} label="Close projects after merging" onchange={(checked) => (closeAfter = checked)} />
				<span>Close projects after merging <span class="text-(--text-2)">(they stay readable under Done and can be reopened)</span></span>
			</label>
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-queue-ci={waitForChecks ? "wait" : "no-wait"}>
				{waitForChecks ? "Waits for every CI check to pass before merging; a failing check stops that project and the queue goes on." : "Merges as soon as GitHub allows it, without waiting for CI checks."}
				<button type="button" class="min-h-6 border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-accent-text underline underline-offset-2 hover:text-fg" onclick={onsettings}>Change in settings</button>
			</p>
		{/if}
		{#if held.length}
			{#if !none}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Left out: open acceptance criteria hold {held.length === 1 ? "it" : "them"} up.</p>{/if}
			<ul class="m-0 flex max-h-[160px] list-none flex-col gap-[4px] overflow-y-auto rounded-(--r-3) bg-bg p-[8px]" data-queue-held>
				{#each held as item (item.href)}
					<li class="flex min-w-0 flex-wrap items-center gap-x-[8px] text-(length:--text-sm)/(--lh) text-fg" data-queue-held-item>
						<span class="min-w-0 flex-1 truncate">{item.title}</span>
						<span class="flex-none text-warn-text">{item.count}</span>
						<a href={item.href} class="inline-flex min-h-6 flex-none items-center text-accent-text underline underline-offset-2 hover:text-fg max-sm:min-h-11" aria-label={`Review criteria of “${item.title}”`} onclick={() => onreview?.()}>Review criteria</a>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
</ConfirmDialog>
