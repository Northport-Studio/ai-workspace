<script lang="ts">
	import { LOOKALIKE_NAME_WARNING, looksLikeDomain } from "@yard/shared";
	import { Button, Checkbox, DialogBody, DialogFooter, DialogHeader, Modal, RunnerPicker, SettingRow, Spinner, TextField } from "@yard/shared/ui";
	import { runnerChoice } from "#lib/format/runners.ts";
	import type { Runner } from "#lib/state/runners.svelte.ts";

	interface Props {
		runners: Runner[];
		/** The runner list has been fetched at least once. */
		loaded: boolean;
		/** Connect a machine, for when none of the organization's own is online. */
		connectHref: string;
		busy: boolean;
		error: string | null;
		/** Buckets a new workspace can keep its files in, the default first. A choice is offered only when there are several. */
		buckets?: { id: string; name: string; provider: string; scope: "instance" | "org" }[];
		oncreate: (name: string, runnerId: string, useGpu: boolean, storageBucketId: string | null) => void;
		onclose: () => void;
	}

	let { runners, loaded, connectHref, busy, error, buckets = [], oncreate, onclose }: Props = $props();
	let bucketPicked = $state<string | null>(null); // ui-state: the form's choice
	const bucketId = $derived(buckets.find((b) => b.id === bucketPicked)?.id ?? buckets[0]?.id ?? null);

	let name = $state(""); // ui-state: the form's draft
	let picked = $state<string | null>(null); // ui-state: the form's choice
	let useGpu = $state(false); // ui-state: the form's choice

	// Someone else's personal runner is not offered: only its owner can put workspaces on it.
	const offered = $derived(runners.filter((runner) => (runner.kind !== "personal" || runner.mine) && runner.hosting.acceptsWorkspaces));
	const online = $derived(offered.filter((runner) => runner.online));
	const isOfficial = (r: Runner) => r.kind === "official" || r.kind === "official-pro";
	// Official by default: the first online official runner, else the first online one; a pick wins while it is online.
	const defaultId = $derived(online.find(isOfficial)?.id ?? online[0]?.id ?? null);
	const runnerId = $derived(online.find((runner) => runner.id === picked)?.id ?? defaultId);
	const runner = $derived(runners.find((r) => r.id === runnerId) ?? null);
	const hasGpu = $derived((runner?.capabilities?.gpu.length ?? 0) > 0);

	function submit() {
		if (busy || !runnerId) return;
		oncreate(name.trim() || "Untitled", runnerId, useGpu && hasGpu, buckets.length > 1 ? bucketId : null);
	}
</script>

<Modal width={600} label="New workspace" onclose={() => !busy && onclose()} data-dialog="new-workspace">
	<DialogHeader title="New workspace" />
	<DialogBody class="gap-[14px] pt-1.5 pb-4">
		<TextField value={name} name="workspace-name" placeholder="Workspace name, e.g. Asset library" ariaLabel="Workspace name" autofocus oninput={(value) => (name = value)} onenter={submit} />
		{#if looksLikeDomain(name)}<p class="m-0 text-(length:--text-sm)/(--lh) text-warn-text" data-name-lookalike>{LOOKALIKE_NAME_WARNING}</p>{/if}

		<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Where it runs</span>
		{#if !loaded}
			<div class="flex justify-center py-[14px]"><Spinner size={14} /></div>
		{:else}
			{#if offered.length > 0}
				<RunnerPicker label="Where it runs" runners={offered.map((r) => runnerChoice(r))} value={runnerId} defaultId={online.find(isOfficial)?.id ?? null} onchange={(id) => (picked = id)} />
			{/if}
			{#if online.length === 0}
				<p class="m-0 rounded-(--r-3) border border-dashed border-line-strong p-[12px] text-(length:--text-sm)/(--lh) text-(--text-2)" data-no-runner>
					{offered.length ? "None of the computers is online." : "No computer yet."} A workspace needs a running one to hold its files.
					<a href={connectHref} class="whitespace-nowrap text-accent-text underline">Connect a machine</a>
				</p>
			{:else}
				<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Change it later in workspace settings. Your own machine? <a href={connectHref} class="text-accent-text underline-offset-2 hover:underline">Connect a machine</a></p>
			{/if}
		{/if}

		{#if buckets.length > 1}
			<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Where its files are kept</span>
			<div role="radiogroup" aria-label="Storage bucket" class="flex flex-col gap-[6px]" data-bucket-choice>
				{#each buckets as option (option.id)}
					<SettingRow variant="radio" label={option.name} description="{option.provider}{option.scope === 'org' ? ', this organization' : ', provided by this instance'}" selected={option.id === bucketId} onselect={() => (bucketPicked = option.id)} />
				{/each}
			</div>
		{/if}

		{#if hasGpu}
			<div class="flex items-center rounded-(--r-3) bg-bg px-[12px] py-[10px] text-(length:--text-sm)/(--lh) text-fg">
				<Checkbox checked={useGpu} label="Give this workspace's containers the GPU" onchange={(checked) => (useGpu = checked)} />
			</div>
		{/if}


		{#if error}<p class="m-0 text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{error}</p>{/if}
	</DialogBody>
	<DialogFooter>
		<Button variant="secondary" size="md" disabled={busy} onclick={() => onclose()}>Cancel</Button>
		<Button variant="primary" size="md" loading={busy} disabled={!runnerId} onclick={submit}>Create workspace</Button>
	</DialogFooter>
</Modal>
