<script lang="ts">
	/*
	 * In a chat, under the agent's message: a change it proposed to an action ("Draft v4 · branch chat/post-to-releases"),
	 * each file it changed with lines added and removed, the problems of its action.yaml in red, and Apply / View diff.
	 * Apply is off while there are problems; once applied it says so. `error` is why the last Apply was refused.
	 */
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		/** "Draft v4 · branch chat/post-to-releases", or the action's title. */
		title: string;
		files: { path: string; added: number; removed: number }[];
		problems?: string[];
		/** Applied: "v4 · applied". Then there is no Apply. */
		applied?: string | null;
		busy?: boolean;
		error?: string | null;
		canApply?: boolean;
		onapply: () => void;
		ondiff: () => void;
	}

	let { title, files, problems = [], applied = null, busy = false, error = null, canApply = true, onapply, ondiff }: Props = $props();
</script>

<div class="flex min-w-0 flex-col gap-2 rounded-(--r-3) border border-line bg-bg-subtle px-3 py-2.5" data-action-change-card>
	<span class="min-w-0 text-(length:--text-sm)/(--lh) font-semibold">{applied ?? title}</span>
	{#if files.length}
		<ul class="m-0 flex min-w-0 list-none flex-col gap-1 p-0">
			{#each files as file (file.path)}
				<li class="flex min-w-0 items-center gap-2 font-mono text-(length:--text-sm)/(--lh)">
					<Icon name="file" size={12} class="flex-none text-(--text-2)" /><span class="min-w-0 flex-1 truncate" title={file.path}>{file.path}</span>
					<span class="flex-none text-ok-text" aria-label={`${file.added} lines added`}>+{file.added}</span><span class="flex-none text-danger-text" aria-label={`${file.removed} lines removed`}>−{file.removed}</span>
				</li>
			{/each}
		</ul>
	{/if}
	{#if problems.length}
		<ul class="m-0 flex min-w-0 list-none flex-col gap-0.5 p-0 text-(length:--text-sm)/(--lh) text-danger-text" data-action-change-problems>
			{#each problems as problem (problem)}<li class="flex items-start gap-1.5"><Icon name="circle-alert" size={12} class="mt-1 flex-none" /><span class="min-w-0 break-words">{problem}</span></li>{/each}
		</ul>
	{/if}
	{#if error}<p class="m-0 text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{error}</p>{/if}
	<div class="flex flex-wrap gap-2">
		{#if !applied}
			<Button variant="primary" size="sm" loading={busy} disabled={!canApply || problems.length > 0} title={problems.length ? "Fix the problems first" : undefined} onclick={onapply}><Icon name="check" size={14} />Apply</Button>
		{/if}
		<Button variant="secondary" size="sm" onclick={ondiff}>View diff</Button>
	</div>
</div>
