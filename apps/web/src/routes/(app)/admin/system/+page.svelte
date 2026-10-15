<script lang="ts">
	import { onMount } from "svelte";
	import { SettingRow, SettingsHeading, Skeleton, Toggle } from "@yard/shared/ui";
	import { admin } from "#lib/admin/admin.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	onMount(() => void admin.loadSystem());
	const yes = (v: boolean) => (v ? "Configured" : "Not configured");

	async function setEarlyAccess(on: boolean) {
		if (await admin.setSignupRequiresApproval(on)) toasts.show(on ? "New accounts now wait for approval" : "Signup is open");
		else toasts.show(admin.error ?? "Could not change that", "error");
	}
</script>

<SettingsHeading first title="System" description="What this API runs and which settings it has. Values are never shown, only whether they are set." />
{#if !admin.system}
	<Skeleton width={240} />
{:else}
	{@const s = admin.system}
	<div class="flex flex-col gap-[10px]" data-admin-system>
		<SettingRow label="Early access" description="New accounts wait until an admin approves them under People, in Waiting. People who accept an organization invite get in straight away. Off: anyone who signs up is in.">
			<Toggle checked={s.signupRequiresApproval} label="New accounts wait for approval" disabled={admin.busy !== null} onchange={setEarlyAccess} />
		</SettingRow>
		<SettingRow label="Billing" description={s.billing.enabled ? "Plans limit every organization (BILLING is on unless BILLING=0)." : "BILLING=0: nothing is limited."} value={s.billing.enabled ? "On" : "Off"} />
		<SettingRow label="Stripe" description="STRIPE_SECRET_KEY takes payments; STRIPE_WEBHOOK_SECRET lets Stripe report them. Without a key, limits still apply and paid plans cannot be bought." value={s.billing.stripeKey ? (s.billing.stripeWebhook ? "Configured" : "Key only, no webhook secret") : "Not configured"} />
		<SettingRow label="Version" description="The API's build." value={s.version} />
		<SettingRow label="Database" description="Migrations applied." value={String(s.migrations)} />
		<SettingRow label="Email" description={s.email.delivers ? "Mail is delivered." : "Mail is written to the log only."} value={s.email.transport} />
		<SettingRow label="Platform bucket" description="S3_* in the environment: where workspaces without an organization bucket sync." value={yes(s.storage.platformBucket)} />
		<SettingRow label="GitHub App" description="GITHUB_APP_*: repositories, pushes and pull requests." value={yes(s.githubApp)} />
		<SettingRow label="Master key" description="Seals every stored secret. Back it up." value={s.masterKey === "env" ? "MASTER_KEY" : "File (MASTER_KEY_PATH)"} />
		<SettingRow label="Runners with their own address" description="Direct runner domains in use." value={s.directTickets ? "Yes" : "None"} />
		<SettingRow label="API processes" description="One by default. With CLUSTER=postgres several share the work; terminals and agent turns still open on the process that holds the runner (docs/deploy.md)." value="See CLUSTER" />
	</div>
{/if}
