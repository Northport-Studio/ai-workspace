<script lang="ts">
	/*
	 * One thing that is under way or waits for a person, as Home lists it: its name (a link), its status and a line of
	 * detail, the size of its change, and one action ("Answer", "Review", "Open").
	 */
	import Button from "../Button.svelte";
	import Status, { type StatusTone } from "../Status.svelte";

	interface Props {
		title: string;
		href: string;
		status: { label: string; tone: StatusTone };
		/** After the status: "4 of 9 steps done", what the agent asks. */
		detail?: string;
		additions?: number;
		deletions?: number;
		/** The action's word. */
		action: string;
		/** The action stands out (something waits for the person); else it is quiet. */
		prominent?: boolean;
		/** A plain click on the name or the action: the host goes there. */
		onopen: () => void;
	}

	let { title, href, status, detail, additions = 0, deletions = 0, action, prominent = false, onopen }: Props = $props();

	function go(event: MouseEvent) {
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
		event.preventDefault();
		onopen();
	}
</script>

<div class="flex min-h-14 items-center gap-3 px-4 py-2 max-sm:flex-wrap" data-work-row>
	<span class="flex min-w-0 flex-1 basis-[200px] flex-col">
		<a {href} class="truncate text-body font-medium text-fg no-underline hover:underline" onclick={go}>{title}</a>
		<span class="flex min-w-0 items-center gap-2 text-small text-fg-muted">
			<Status variant="plain" label={status.label} tone={status.tone} />
			{#if detail}<span class="truncate" data-work-detail>{detail}</span>{/if}
		</span>
	</span>
	{#if additions > 0 || deletions > 0}
		<span class="flex flex-none items-center gap-1.5" aria-label="{additions} lines added, {deletions} removed"><span class="font-mono text-small text-ok-text">+{additions}</span><span class="font-mono text-small text-danger-text">−{deletions}</span></span>
	{/if}
	<span class="flex flex-none" data-work-action><Button variant={prominent ? "secondary" : "ghost"} size="sm" {href} onclick={go}>{action}</Button></span>
</div>
