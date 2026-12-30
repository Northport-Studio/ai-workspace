<script lang="ts">
	/* "Recover" on an archived workspace when more than one runner could take it (or none can): which one sets it up again. */
	import { Button, DialogBody, DialogFooter, DialogHeader, Modal, RunnerPicker, Spinner } from "@yard/shared/ui";
	import { runnerChoice } from "#lib/format/runners.ts";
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

	let picked = $state<string | null>(null); // ui-state: the dialog's choice
	const online = $derived(runners.filter((runner) => runner.online));
	const runnerId = $derived(online.find((r) => r.id === picked)?.id ?? online.find((r) => r.id === previousRunnerId)?.id ?? online[0]?.id ?? null);

	function submit() {
		if (!busy && runnerId) onrecover(runnerId);
	}
</script>

<Modal width={520} label="Recover {workspaceName}" onclose={() => !busy && onclose()}>
	<DialogHeader title="Recover {workspaceName}" description="The workspace is set up again from its stored copy, on the computer you pick: canvas, files and history come back as they were archived." />
	<DialogBody>
		<div class="flex flex-col gap-[10px]" data-dialog="recover-workspace">
			{#if !loaded}
				<div class="flex justify-center py-[14px]"><Spinner size={14} /></div>
			{:else if online.length === 0}
				<p class="m-0 rounded-(--r-3) border border-dashed border-line-strong p-[12px] text-(length:--text-sm)/(--lh) text-(--text-2)" data-no-runner>
					None of the computers is online, and recovering needs one to hold the files. Start one and try again.
					<a href={runnersHref} class="whitespace-nowrap text-accent-text underline">Open Computers</a>
				</p>
			{:else}
				<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Where it runs</span>
				<RunnerPicker label="Where it runs" runners={online.map((r) => runnerChoice(r, undefined, r.id === previousRunnerId ? "where it was" : undefined))} value={runnerId} onchange={(id) => (picked = id)} />
			{/if}
			{#if error}<p class="m-0 text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{error}</p>{/if}
		</div>
	</DialogBody>
	<DialogFooter>
		<Button variant="ghost" size="sm" disabled={busy} onclick={onclose}>Cancel</Button>
		<Button variant="primary" size="sm" loading={busy} disabled={!runnerId} onclick={submit}>Recover workspace</Button>
	</DialogFooter>
</Modal>
