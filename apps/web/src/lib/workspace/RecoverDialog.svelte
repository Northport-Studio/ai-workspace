<script lang="ts">
	/* "Recover" on an archived workspace when more than one runner could take it (or none can): which one sets it up again. */
	import { Button, DialogBody, DialogFooter, DialogHeader, Modal, SettingRow, Spinner, Status } from "@yard/shared/ui";
	import { runnerSpec } from "#lib/format/runners.ts";
	import type { Runner } from "#lib/state/runners.svelte.ts";

	interface Props {
		workspaceName: string;
		/** The runner it was on before it was archived, picked first when it is online. */
		previousRunnerId: string | null;
		runners: Runner[];
		/** The runner list has been fetched at least once. */
		loaded: boolean;
		runnersHref: string;
		busy: boolean;
		error: string | null;
		onrecover: (runnerId: string) => void;
		onclose: () => void;
	}

	let { workspaceName, previousRunnerId, runners, loaded, runnersHref, busy, error, onrecover, onclose }: Props = $props();

	let picked = $state<string | null>(null);
	const online = $derived(runners.filter((runner) => runner.online));
	const runnerId = $derived(online.find((r) => r.id === picked)?.id ?? online.find((r) => r.id === previousRunnerId)?.id ?? online[0]?.id ?? null);

	function submit() {
		if (!busy && runnerId) onrecover(runnerId);
	}
</script>

<Modal width={520} label="Recover {workspaceName}" onclose={() => !busy && onclose()}>
	<DialogHeader title="Recover {workspaceName}" description="The workspace is set up again from its stored copy, on the runner you pick: canvas, files and history come back as they were archived." />
	<DialogBody>
		<div class="flex flex-col gap-[10px]" data-dialog="recover-workspace">
			{#if !loaded}
				<div class="flex justify-center py-[14px]"><Spinner size={14} /></div>
			{:else if online.length === 0}
				<p class="m-0 rounded-panel border border-dashed border-line-strong p-[12px] text-small text-fg-muted" data-no-runner>
					None of this organization's runners is online, and recovering needs one to hold the files. Start one and try again.
					<a href={runnersHref} class="whitespace-nowrap text-accent-text underline">Go to Runners</a>
				</p>
			{:else}
				<span class="text-small font-medium text-fg-muted">Which runner?</span>
				<div role="radiogroup" aria-label="Runner" class="flex flex-col gap-[6px]">
					{#each online as option (option.id)}
						<SettingRow variant="radio" label={option.name} description={runnerSpec(option) + (option.id === previousRunnerId ? ", where it was" : "")} selected={option.id === runnerId} onselect={() => (picked = option.id)}>
							{#snippet lead()}<Status variant="icon" tone="ok" label="Online" />{/snippet}
						</SettingRow>
					{/each}
				</div>
			{/if}
			{#if error}<p class="m-0 text-small text-danger-text" role="alert">{error}</p>{/if}
		</div>
	</DialogBody>
	<DialogFooter>
		<Button variant="ghost" size="sm" disabled={busy} onclick={onclose}>Cancel</Button>
		<Button variant="primary" size="sm" loading={busy} disabled={!runnerId} onclick={submit}>Recover workspace</Button>
	</DialogFooter>
</Modal>
