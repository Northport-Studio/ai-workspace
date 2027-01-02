<script lang="ts">
	/* Project → Access to org resources (O25): machines, secrets and integrations. Stateless: the system is `./project-access.svelte.ts`. */
	import { onMount } from "svelte";
	import { Alert, Badge, Button, Icon, Skeleton } from "@yard/shared/ui";
	import SecretsTable from "./SecretsTable.svelte";
	import SetSecretDialog from "./SetSecretDialog.svelte";
	import type { SectionContext } from "../../registry.ts";
	import type { ProjectAccessSystem } from "./project-access.svelte.ts";

	interface Props {
		system: ProjectAccessSystem;
		ctx: SectionContext;
	}

	let { system, ctx }: Props = $props();

	onMount(system.mount);
	$effect(() => system.useProject(ctx.project));

	const org = $derived(system.orgState.org?.slug ?? "");
</script>

<div class="p-settings" data-project-section="access">
	{#if system.error}
		<Alert tone="danger" title="Access did not load">{system.error}</Alert>
	{:else if !system.loaded}
		<section class="p-setgroup" aria-busy="true"><div class="p-setgroup-body"><div class="p-setting wide"><Skeleton width={260} /></div></div></section>
	{:else}
		<section class="p-setgroup" aria-labelledby="pa-machines">
			<div class="p-setgroup-head"><h2 id="pa-machines">Machines</h2><span class="p-c3">Where {system.project?.name ?? "the project"} lives and who keeps a copy</span><span class="p-ml-auto"><Button size="sm" variant="ghost" href={`/${org}/settings/machines`}>All machines</Button></span></div>
			<div class="p-setgroup-body" data-project-machines>
				{#each system.holders as h (h.machine.id)}
					<div class={["p-setting", !h.machine.online && "is-off"]}>
						<div class="p-setting-text pa-row">
							<Icon name={h.machine.kind === "box" ? "box" : "monitor"} class="p-i" />
							<span class="p-machine-name"><span>{h.machine.name}{#if h.machine.id === system.homeRunnerId}<Badge tone="accent">Home</Badge>{/if}</span><span>{h.why}</span></span>
						</div>
						<div class="p-setting-ctl"><span class="p-c3">{h.machine.online ? "Online" : "Offline"}</span></div>
					</div>
				{:else}
					<div class="p-setting"><div class="p-setting-text"><span class="p-setting-label">No machine holds it yet</span></div></div>
				{/each}
			</div>
		</section>

		<section class="p-setgroup" aria-labelledby="pa-secrets">
			<div class="p-setgroup-head">
				<h2 id="pa-secrets">Secrets</h2>
				<span class="p-c3">Sealed to the organization's vault</span>
				{#if system.canEdit}<span class="p-ml-auto"><Button size="sm" variant="primary" icon="plus" onclick={() => system.openSet()} data-add-secret>Set a secret</Button></span>{/if}
			</div>
			<SecretsTable secrets={system.secrets} canEdit={system.canEdit} onset={system.openSet} />
		</section>

		<section class="p-setgroup" aria-labelledby="pa-integrations">
			<div class="p-setgroup-head"><h2 id="pa-integrations">Integrations</h2></div>
			<div class="p-setgroup-body">
				<div class="p-setting">
					<div class="p-setting-text"><span class="p-setting-label">Outside services</span><div class="p-setting-desc">The project's agents and automations use the services connected for you and the org</div></div>
					<div class="p-setting-ctl"><Button size="sm" href={`/${org}/settings/integrations`}>Open Integrations</Button></div>
				</div>
			</div>
		</section>
	{/if}
</div>

{#if system.setting}
	<SetSecretDialog {system} />
{/if}

<style>
	.pa-row {
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
	}
</style>
