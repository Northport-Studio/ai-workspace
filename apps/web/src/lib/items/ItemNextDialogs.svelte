<script lang="ts">
	/*
	 * What an item's next step asks before it goes on (step W16): the merge queue's options, and whether to close the
	 * work. Apart from the bar, which is drawn only over the conversation: the head's action opens them on any tab.
	 */
	import { ConfirmDialog, QueueMergeDialog } from "@yard/shared/ui";
	import type { NextStepView } from "./pr.svelte.ts";

	interface Props {
		next: NextStepView;
		title: string;
		waitForChecks?: boolean;
		/** Opens the workspace settings where the queue's CI switch is. */
		onsettings?: () => void;
	}

	let { next, title, waitForChecks = false, onsettings = () => {} }: Props = $props();
</script>

{#if next.dialog === "queue"}
	<QueueMergeDialog titles={[title]} {waitForChecks} busy={next.busy === "queue"} onconfirm={(o) => void next.queue(o)} oncancel={() => next.cancel()} {onsettings} />
{:else if next.dialog === "close"}
	<ConfirmDialog title="Mark it done?" body="Its box is put away: the worktrees stop and the pull requests stay as they are. It can be reopened later." confirmLabel="Mark done" tone="accent" busy={next.busy === "close"} onconfirm={() => void next.confirmClose()} oncancel={() => next.cancel()} />
{/if}
