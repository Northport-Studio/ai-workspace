<script lang="ts">
	/*
	 * "Queue for merge": the confirm Merge PRs uses, with the projects in the order they will be merged, the merge
	 * method and whether each project is closed once merged. It says whether the queue waits for CI.
	 */
	import { Checkbox, ConfirmDialog, Segmented } from "@yard/shared/ui";

	type Method = "merge" | "squash" | "rebase";

	interface Props {
		/** The project titles, in queue order. */
		titles: string[];
		/** Selected projects that are not done, and are left out. */
		skipped?: number;
		/** The workspace's "wait for CI checks" setting. */
		waitForChecks: boolean;
		busy?: boolean;
		onconfirm: (options: { method: Method; closeAfter: boolean }) => void;
		oncancel: () => void;
		/** Opens the workspace settings where the CI switch is. */
		onsettings: () => void;
	}

	let { titles, skipped = 0, waitForChecks, busy = false, onconfirm, oncancel, onsettings }: Props = $props();

	// What the person picks in the dialog; it goes with the confirm.
	let method = $state<Method>("squash");
	let closeAfter = $state(true);

	const METHODS = [
		{ value: "squash", label: "Squash" },
		{ value: "merge", label: "Merge commit" },
		{ value: "rebase", label: "Rebase" },
	];
	const one = $derived(titles.length === 1);
</script>

<ConfirmDialog
	title={one ? `Queue “${titles[0]}” for merge?` : `Queue ${titles.length} projects for merge?`}
	body={`Yard merges ${one ? "its pull requests" : "their pull requests one project at a time, in this order"}, as you: it pushes and opens pull requests where needed, and merges the base branch in when it conflicts. Conflicts git cannot merge go to the project's agent. This runs on the server; you can close the page.${skipped ? `\n${skipped} selected ${skipped === 1 ? "project is" : "projects are"} not done and ${skipped === 1 ? "is" : "are"} left out.` : ""}`}
	confirmLabel="Queue for merge"
	{busy}
	onconfirm={() => onconfirm({ method, closeAfter })}
	{oncancel}
>
	<div class="mt-[6px] flex flex-col gap-[12px]" data-queue-dialog>
		<ol class="m-0 flex max-h-[160px] list-none flex-col gap-[4px] overflow-y-auto rounded-[9px] bg-input p-[8px]" data-queue-list>
			{#each titles as title, i (i)}
				<li class="flex min-w-0 items-center gap-[8px] text-[12.5px] text-fg-2">
					<span class="w-[18px] flex-none text-right font-mono text-[10.5px] text-fg-5">{i + 1}</span>
					<span class="min-w-0 truncate">{title}</span>
				</li>
			{/each}
		</ol>
		<div class="flex flex-wrap items-center gap-[10px]">
			<span class="text-[12.5px] text-fg-3">Merge method</span>
			<Segmented items={METHODS} value={method} label="Merge method" onchange={(value) => (method = value as Method)} />
		</div>
		<label class="flex cursor-pointer items-center gap-[9px] text-[12.5px] text-fg-2">
			<Checkbox checked={closeAfter} label="Close projects after merging" onchange={(checked) => (closeAfter = checked)} />
			<span>Close projects after merging <span class="text-fg-5">· they can be reopened from Closed</span></span>
		</label>
		<p class="m-0 text-[12px] leading-[1.5] text-fg-4" data-queue-ci={waitForChecks ? "wait" : "no-wait"}>
			{waitForChecks ? "Waits for every CI check to pass before merging; a failing check stops that project and the queue goes on." : "Merges as soon as GitHub allows it, without waiting for CI checks."}
			<button type="button" class="border-none bg-transparent p-0 text-[12px] text-accent-text underline underline-offset-2 hover:text-fg" onclick={onsettings}>Change in settings</button>
		</p>
	</div>
</ConfirmDialog>
