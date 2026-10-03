<script lang="ts">
	import { onMount } from "svelte";
	import { SettingRow, SettingsHeading, Skeleton } from "@yard/shared/ui";
	import { admin } from "#lib/admin/admin.svelte.ts";

	onMount(() => void admin.loadSystem());
	const yes = (v: boolean) => (v ? "configured" : "not configured");
</script>

<SettingsHeading first title="System" description="What this API runs and which settings it has. Values are never shown, only whether they are set." />
{#if !admin.system}
	<Skeleton width={240} />
{:else}
	{@const s = admin.system}
	<div class="flex flex-col gap-[10px]" data-admin-system>
		<SettingRow label="Version" description="The API's build." value={s.version} />
		<SettingRow label="Database" description="Migrations applied." value={String(s.migrations)} />
		<SettingRow label="Email" description={s.email.delivers ? "Mail is delivered." : "Mail is written to the log only."} value={s.email.transport} />
		<SettingRow label="Platform bucket" description="S3_* in the environment: where workspaces without an organization bucket sync." value={yes(s.storage.platformBucket)} />
		<SettingRow label="GitHub App" description="GITHUB_APP_*: repositories, pushes and pull requests." value={yes(s.githubApp)} />
		<SettingRow label="Master key" description="Seals every stored secret. Back it up." value={s.masterKey === "env" ? "MASTER_KEY" : "file (MASTER_KEY_PATH)"} />
		<SettingRow label="Email verification" description="REQUIRE_EMAIL_VERIFICATION" value={s.requireEmailVerification ? "required" : "optional"} />
		<SettingRow label="ADMIN_EMAILS" description="Accounts that are admins because the environment says so." value={String(s.adminEmails)} />
		<SettingRow label="Runners with their own address" description="Direct runner domains in use." value={s.directTickets ? "yes" : "none"} />
		<SettingRow label="API processes" description="Run exactly one API process until the scale-out work is deployed: each would see only some of the runners." value="1" />
	</div>
{/if}
