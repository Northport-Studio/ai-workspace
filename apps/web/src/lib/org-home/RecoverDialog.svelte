<script lang="ts">
	/* Recover an archived project (plan O3, Pane): which machine sets it up again when more than one could, or none is online. Stateless. */
	import { Alert, Button, DialogBody, DialogFooter, DialogHeader, Modal, Select, Skeleton } from "@yard/shared/ui";
	import type { Runner } from "#lib/state/runners.svelte.ts";

	interface Props {
		name: string;
		/** The machine it was on, picked first when it is online. */
		previousRunnerId: string | null;
		runners: Runner[];
		loaded: boolean;
		machinesHref: string;
		busy: boolean;
		error: string | null;
		onrecover: (runnerId: string) => void;
		onclose: () => void;
	}

	let { name, previousRunnerId, runners, loaded, machinesHref, busy, error, onrecover, onclose }: Props = $props();

	let picked = $state<string | null>(null); // ui-state: the machine chosen in the dialog
	const online = $derived(runners.filter((r) => r.online));
	const runnerId = $derived(online.find((r) => r.id === picked)?.id ?? online.find((r) => r.id === previousRunnerId)?.id ?? online[0]?.id ?? null);
</script>

<Modal width={480} label="Recover {name}" onclose={() => !busy && onclose()} data-dialog="recover-project">
	<DialogHeader title="Recover {name}" description="It is set up again from its stored copy on the machine you pick: items, docs, files and history come back as they were." />
	<DialogBody>
		<div class="p-vstack p-gap14 body">
			{#if !loaded}
				<Skeleton />
			{:else if online.length === 0}
				<Alert tone="warning" title="No machine is online">
					Recovering needs one to hold the files. Start one and try again.
					{#snippet action()}<Button size="sm" href={machinesHref} icon="server">Machines</Button>{/snippet}
				</Alert>
			{:else}
				<div class="p-field">
					<span class="p-field-label">Where it runs</span>
					<Select label="Where it runs" hideLabel full value={runnerId ?? ""} options={online.map((r) => ({ value: r.id, label: r.name, hint: r.id === previousRunnerId ? "where it was" : undefined }))} onchange={(id) => (picked = id)} />
				</div>
			{/if}
			{#if error}<Alert tone="danger" title="It was not recovered">{error}</Alert>{/if}
		</div>
	</DialogBody>
	<DialogFooter>
		<Button variant="ghost" disabled={busy} onclick={onclose}>Cancel</Button>
		<Button variant="primary" icon="archive-restore" loading={busy} disabled={!runnerId} onclick={() => runnerId && onrecover(runnerId)}>Recover project</Button>
	</DialogFooter>
</Modal>

<style>
	.body {
		padding-bottom: var(--s3);
	}
</style>
