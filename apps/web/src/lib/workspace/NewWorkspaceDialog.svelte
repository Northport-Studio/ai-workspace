<script lang="ts">
	import { Button, Checkbox, Modal, OptionRow, Spinner, StatusDot, TextField } from "@yard/shared/ui";
	import { type Runner, runnerSpec } from "#lib/state/runners.svelte.ts";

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

	const KIND: Record<Runner["kind"], string> = { official: "OFFICIAL", "official-pro": "OFFICIAL · PRO", org: "ORG", personal: "PERSONAL" };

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

<Modal width={600} label="New workspace" onclose={() => !busy && onclose()}>
	<div class="flex min-h-0 flex-col gap-[14px] overflow-y-auto p-[20px]" data-dialog="new-workspace">
		<h2 class="m-0 text-[17px] font-semibold">New workspace</h2>
		<TextField value={name} name="workspace-name" placeholder="Project name, e.g. Asset library" autofocus oninput={(value) => (name = value)} onenter={submit} />

		<span class="font-mono text-[10.5px] font-medium tracking-[.05em] text-fg-4">WHICH RUNNER?</span>
		{#if !loaded}
			<div class="flex justify-center py-[14px]"><Spinner size={14} /></div>
		{:else}
			{#if runners.length > 0}
				<div role="radiogroup" aria-label="Runner" class="flex flex-col gap-[6px]">
					{#each runners as option (option.id)}
						<OptionRow
							title={option.name}
							description={runnerSpec(option) + (option.online ? "" : " · offline")}
							mono
							selected={option.id === runnerId}
							disabled={!option.online}
							onselect={() => (picked = option.id)}
						>
							{#snippet lead()}<StatusDot tone={option.online ? "green" : "red"} size={8} label={option.online ? "online" : "offline"} />{/snippet}
							{#snippet trailing()}
								<span class={["flex-none rounded-[4px] px-[6px] py-[2px] font-mono text-[10px]", option.kind === "org" ? "bg-hover-2 text-fg-3" : "bg-accent/16 text-accent-text"]}>{KIND[option.kind]}</span>
							{/snippet}
						</OptionRow>
					{/each}
				</div>
			{/if}
			{#if online.length === 0}
				<p class="m-0 rounded-[10px] border border-dashed border-line-2 p-[12px] text-[12.5px] leading-[1.5] text-fg-3" data-no-runner>
					{runners.length ? "None of this organization's runners is online." : "This organization has no runner yet."} A workspace needs a running one to hold its files.
					<a href={runnersHref} class="whitespace-nowrap">Go to Runners →</a>
				</p>
			{/if}
		{/if}

		{#if buckets.length > 1}
			<span class="font-mono text-[10.5px] font-medium tracking-[.05em] text-fg-4">WHERE ITS FILES ARE KEPT</span>
			<div role="radiogroup" aria-label="Storage bucket" class="flex flex-col gap-[6px]" data-bucket-choice>
				{#each buckets as option (option.id)}
					<OptionRow title={option.name} description="{option.provider}{option.scope === 'org' ? ' · this organization' : ' · provided by this instance'}" selected={option.id === bucketId} onselect={() => (bucketPicked = option.id)} />
				{/each}
			</div>
		{/if}

		{#if hasGpu}
			<div class="flex items-center rounded-[10px] bg-input px-[12px] py-[10px] text-[13px] text-fg-2">
				<Checkbox checked={useGpu} label="Give this workspace's containers the GPU" onchange={(checked) => (useGpu = checked)} />
			</div>
		{/if}

		<p class="m-0 text-[12px] leading-[1.5] text-fg-4">A workspace lives on one runner. Pick a GPU runner for heavy builds or model work. You can move it later.</p>
		{#if error}<p class="m-0 text-[12.5px] text-red-text" role="alert">{error}</p>{/if}

		<div class="flex justify-end gap-[8px]">
			<Button variant="ghost" size="sm" class="!text-[13px]" disabled={busy} onclick={() => onclose()}>Cancel</Button>
			<Button size="sm" class="!px-[15px] !text-[13px]" loading={busy} disabled={!runnerId} onclick={submit}>Create workspace</Button>
		</div>
	</div>
</Modal>
