<script lang="ts">
	/* Demo of Settings → Machines → a machine's run settings: Hosting, Agents at once, Direct address and Token, with the Hosting dialog and the new token shown once. */
	import HostingDialog from "#lib/settings/sections/machines/HostingDialog.svelte";
	import MachineRunSettings from "#lib/settings/sections/machines/MachineRunSettings.svelte";
	import RotatedTokenDialog from "#lib/settings/sections/machines/RotatedTokenDialog.svelte";
	import type { Runner } from "#lib/state/runners.svelte.ts";
	import { DEMO_HOSTING, demoHostingForm } from "../machine-run-demo.ts";

	let { kind = "Settings", hosting = true, direct = "ok", delivered = true }: { kind?: string; hosting?: boolean; direct?: string; delivered?: boolean } = $props();

	const HOUR = 3_600_000;
	const runner = $derived({
		id: "run_studio",
		name: "studio-mac",
		kind: "org",
		online: true,
		agentConcurrency: 4,
		hosting: { enabled: hosting, domain: hosting ? "apps.northport.dev" : null, domainStatus: "pending", publicSubdomains: hosting, acceptsWorkspaces: true },
		direct: direct === "none" ? null : { url: "https://studio.northport.dev:7481", status: direct, checkedAt: new Date(Date.now() - 2 * HOUR).toISOString(), error: direct === "unreachable" ? "Connection timed out after 5 s" : null },
		token: { rotatedAt: new Date(Date.now() - 30 * 24 * HOUR).toISOString(), rotatedBy: { id: "u1", name: "Hannah Lee" } },
	} as unknown as Runner);

	// ui-state: the demo's typed direct address
	let typed = $state<string | null>(null);
	const form = demoHostingForm();
	const noop = () => {};
</script>

{#if kind === "Settings"}
	<div class="p-settings w-full max-w-[760px]">
		<MachineRunSettings
			{runner}
			directValue={typed ?? runner.direct?.url ?? ""}
			directDirty={typed !== null && typed !== runner.direct?.url}
			onhosting={noop}
			onagents={noop}
			ondirect={(v) => (typed = v)}
			onsavedirect={() => (typed = null)}
			oncheckdirect={noop}
			oncleardirect={noop}
			onrotate={noop}
		/>
	</div>
{:else if kind === "Hosting"}
	<HostingDialog name="studio-mac" hosting={DEMO_HOSTING} {form} oncopy={noop} onsave={noop} onverify={noop} onclose={noop} />
{:else}
	<RotatedTokenDialog rotated={{ token: "demo-token-not-real", command: "yard-runner login --token demo-token-not-real", delivered, fromEnv: false, runner: { name: "studio-mac" } }} oncopy={noop} ondone={noop} />
{/if}
