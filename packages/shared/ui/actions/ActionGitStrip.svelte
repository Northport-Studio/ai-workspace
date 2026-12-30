<script lang="ts">
	/*
	 * Over the Actions list: where the actions are versioned. With git on, "Versioned with git · owner/repo · main", the
	 * last push (or why it failed) and History / Settings; with it off, one quiet line that it can be turned on.
	 */
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import Status from "../Status.svelte";

	interface Props {
		enabled: boolean;
		remote?: string | null;
		branch?: string;
		/** "Pushed 3 min ago"; left out when nothing was pushed yet. */
		pushed?: string | null;
		pushError?: string | null;
		onhistory?: () => void;
		onsettings: () => void;
	}

	let { enabled, remote = null, branch = "main", pushed = null, pushError = null, onhistory, onsettings }: Props = $props();
</script>

{#if enabled}
	<div class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-(--r-3) border border-line bg-bg-subtle px-4 py-3" data-action-git="on">
		<span class="flex min-w-0 flex-[1_1_16rem] items-start gap-2 text-(length:--text-md)/(--lh)">
			<Icon name="git-branch" size={16} class="mt-0.5 flex-none text-(--text-2)" />
			<span class="min-w-0 [overflow-wrap:anywhere]"><b class="font-semibold">Versioned with git</b>{#if remote} · <span class="font-mono">{remote}</span>{/if} · <span class="font-mono">{branch}</span></span>
		</span>
		{#if pushError}
			<span data-action-git-error><Status label={`Push failed: ${pushError}`} tone="danger" class="max-w-full min-w-0 shrink" /></span>
		{:else if pushed}
			<Status label={pushed} tone="ok" />
		{:else if remote}
			<Status label="Not pushed yet" tone="neutral" />
		{/if}
		<span class="min-w-0 flex-[1_1_14rem] text-(length:--text-sm)/(--lh) text-(--text-2)">Every save, yours or an agent's, is a commit. Drafts are branches.</span>
		<span class="flex flex-none gap-2">
			{#if onhistory}<Button variant="secondary" size="sm" onclick={onhistory}><Icon name="history" size={14} />History</Button>{/if}
			<Button variant="secondary" size="sm" onclick={onsettings}>Settings</Button>
		</span>
	</div>
{:else}
	<p class="m-0 flex min-w-0 flex-wrap items-center gap-x-1 text-(length:--text-sm)/(--lh) text-(--text-2)" data-action-git="off">
		<Icon name="git-branch" size={14} class="flex-none" />Yard keeps every version of your actions. They can also be kept in a git repository and pushed to a remote:
		<button type="button" class="border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-accent-text underline" onclick={onsettings}>turn it on in Settings</button>.
	</p>
{/if}
