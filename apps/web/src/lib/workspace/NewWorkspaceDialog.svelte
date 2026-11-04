<script lang="ts">
	import { LOOKALIKE_NAME_WARNING, looksLikeDomain } from "@yard/shared";
	import { Button, Checkbox, DialogBody, DialogFooter, DialogHeader, Modal, SettingRow, Spinner, Status, Tag, TextField } from "@yard/shared/ui";
	import { runnerSpec } from "#lib/format/runners.ts";
	import type { Runner } from "#lib/state/runners.svelte.ts";

	interface Props {
		runners: Runner[];
		/** The runner list has been fetched at least once. */
		loaded: boolean;
		/** Where runners are registered, for when none is online. */
		runnersHref: string;
		busy: boolean;
		error: string | null;
		/** Buckets a new workspace can keep its files in, the default first. A choice is offered only when there are several. */
		buckets?: { id: string; name: string; provider: string; scope: "instance" | "org" }[];
		oncreate: (name: string, runnerId: string, useGpu: boolean, storageBucketId: string | null) => void;
		onclose: () => void;
	}

	let { runners, loaded, runnersHref, busy, error, buckets = [], oncreate, onclose }: Props = $props();
	let bucketPicked = $state<string | null>(null);
	const bucketId = $derived(buckets.find((b) => b.id === bucketPicked)?.id ?? buckets[0]?.id ?? null);

	const KIND: Record<Runner["kind"], string> = { official: "Official", "official-pro": "Official Pro", org: "Organization", personal: "Personal" };

	let name = $state("");
	let picked = $state<string | null>(null);
	let useGpu = $state(false);

	// Someone else's personal runner is not offered: only its owner can put workspaces on it.
	const online = $derived(runners.filter((runner) => runner.online && (runner.kind !== "personal" || runner.mine)));
	// Until one is picked (or when the picked one drops offline) the first online runner is the choice.
	const runnerId = $derived(online.find((runner) => runner.id === picked)?.id ?? online[0]?.id ?? null);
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
		{#if looksLikeDomain(name)}<p class="m-0 text-small text-warn-text" data-name-lookalike>{LOOKALIKE_NAME_WARNING}</p>{/if}

		<span class="text-small font-medium text-fg-muted">Which runner?</span>
		{#if !loaded}
			<div class="flex justify-center py-[14px]"><Spinner size={14} /></div>
		{:else}
			{#if runners.length > 0}
				<div role="radiogroup" aria-label="Runner" class="flex flex-col gap-[6px]">
					{#each runners as option (option.id)}
						<SettingRow variant="radio" label={option.name} description={runnerSpec(option) + (option.online ? "" : ", offline")} selected={option.id === runnerId} disabled={!option.online} onselect={() => (picked = option.id)}>
							{#snippet lead()}<Status variant="icon" tone={option.online ? "ok" : "danger"} label={option.online ? "Online" : "Offline"} />{/snippet}
							{#snippet actions()}
								<Tag>{KIND[option.kind]}</Tag>
							{/snippet}
						</SettingRow>
					{/each}
				</div>
			{/if}
			{#if online.length === 0}
				<p class="m-0 rounded-panel border border-dashed border-line-strong p-[12px] text-small text-fg-muted" data-no-runner>
					{runners.length ? "None of this organization's runners is online." : "This organization has no runner yet."} A workspace needs a running one to hold its files.
					<a href={runnersHref} class="whitespace-nowrap text-accent-text underline">Go to Runners</a>
				</p>
			{/if}
		{/if}

		{#if buckets.length > 1}
			<span class="text-small font-medium text-fg-muted">Where its files are kept</span>
			<div role="radiogroup" aria-label="Storage bucket" class="flex flex-col gap-[6px]" data-bucket-choice>
				{#each buckets as option (option.id)}
					<SettingRow variant="radio" label={option.name} description="{option.provider}{option.scope === 'org' ? ', this organization' : ', provided by this instance'}" selected={option.id === bucketId} onselect={() => (bucketPicked = option.id)} />
				{/each}
			</div>
		{/if}

		{#if hasGpu}
			<div class="flex items-center rounded-panel bg-bg px-[12px] py-[10px] text-small text-fg">
				<Checkbox checked={useGpu} label="Give this workspace's containers the GPU" onchange={(checked) => (useGpu = checked)} />
			</div>
		{/if}

		<p class="m-0 text-small text-fg-muted">A workspace lives on one runner. Pick a GPU runner for heavy builds or model work. You can move it later.</p>
		{#if error}<p class="m-0 text-small text-danger-text" role="alert">{error}</p>{/if}
	</DialogBody>
	<DialogFooter>
		<Button variant="secondary" size="md" disabled={busy} onclick={() => onclose()}>Cancel</Button>
		<Button variant="primary" size="md" loading={busy} disabled={!runnerId} onclick={submit}>Create workspace</Button>
	</DialogFooter>
</Modal>
