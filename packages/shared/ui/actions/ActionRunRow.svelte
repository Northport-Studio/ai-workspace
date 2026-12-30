<script lang="ts">
	/*
	 * One run in a Runs list: the action's title over "Run 15 · tag v0.9.3 · by Claude Code in Store page refresh", its
	 * status as a word (Waiting for Steam Guard · step 4 of 5, Succeeded, Failed at step 4), the result (12 files, 810 MB)
	 * and when. The four columns line up on a wide list and stack on a narrow one.
	 */
	import Status, { type StatusTone } from "../Status.svelte";
	import type { IconName } from "../icons.ts";

	interface Props {
		title: string;
		href: string;
		line: string;
		status: { label: string; tone: StatusTone; icon?: IconName };
		result: string;
		when: string;
	}

	let { title, href, line, status, result, when }: Props = $props();
</script>

<a {href} class="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,17rem)_minmax(0,8rem)_minmax(0,5rem)] items-center gap-x-4 gap-y-1 px-4 py-3 text-fg no-underline hover:bg-(--hover) max-md:grid-cols-[minmax(0,1fr)_auto]" data-action-run-row={title}>
	<span class="flex min-w-0 flex-col gap-0.5 max-md:col-span-2">
		<span class="min-w-0 truncate text-(length:--text-md)/(--lh) font-semibold">{title}</span>
		<span class="min-w-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{line}</span>
	</span>
	<span class="min-w-0" data-action-run-status={status.label}><Status label={status.label} tone={status.tone} icon={status.icon} class="max-w-full min-w-0 shrink" /></span>
	<span class="min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2) max-md:text-right" title={result}>{result}</span>
	<span class="min-w-0 text-(length:--text-sm)/(--lh) text-(--text-2) max-md:col-span-2">{when}</span>
</a>
