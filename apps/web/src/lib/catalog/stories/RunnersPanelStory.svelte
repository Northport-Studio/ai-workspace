<script lang="ts">
	import { Button, Icon, RunnerPicker, RunnerRow, SidePanel, type RunnerChoice } from "@yard/shared/ui";

	let { kind = "SidePanel", open = false, offline = false }: { kind?: string; open?: boolean; offline?: boolean } = $props();
	let shown = $state(false);
	$effect(() => {
		shown = open;
	});

	const CHOICES: RunnerChoice[] = [
		{ id: "o1", name: "Yard Linux", kind: "official", spec: "Linux · run by Yard", online: true },
		{ id: "r1", name: "northport-gpu-01", kind: "org", spec: "Linux · 36 CPU · 251 GB · GPU", online: true },
		{ id: "r2", name: "alex-macbook", kind: "personal", spec: "macOS · 10 CPU · 32 GB", online: true },
		{ id: "r3", name: "yard-server-01", kind: "org", spec: "Linux · 8 CPU · 32 GB", online: false, disabled: "Offline" },
	];
	let picked = $state<string | null>("o1");
</script>

{#if kind === "RunnerPicker"}
	<div class="max-w-[560px]"><RunnerPicker label="Where it runs" runners={CHOICES} value={picked} defaultId="o1" onchange={(id) => (picked = id)} /></div>
{:else}
	<Button variant="secondary" onclick={() => (shown = true)}>Open the panel</Button>
	{#if shown}
		<SidePanel title="Computers" description="The machines your workspaces run on. Official computers are run by Yard; your own machines connect with the Yard app or the yard command." onclose={() => (shown = false)}>
			<section class="flex flex-col gap-2">
				<h3 class="m-0 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">The organization's</h3>
				<div class="flex flex-col divide-y divide-line rounded-(--r-3) border border-line bg-(--panel) p-0.5">
					<RunnerRow variant="item" name="northport-gpu-01" kind="org" spec="Linux · 36 CPU · 251 GB · GPU" online workspaces={1} href="#SidePanel" />
					<RunnerRow variant="item" name="studio-win11" kind="org" spec="Windows · 16 CPU · 32 GB · real screen" online={!offline} lastSeen={offline ? "2 days ago" : undefined} workspaces={0} href="#SidePanel" />
				</div>
			</section>
			{#snippet foot()}<Button variant="primary"><Icon name="plus" size={16} />Connect a machine</Button>{/snippet}
		</SidePanel>
	{/if}
{/if}
