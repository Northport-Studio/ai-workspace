<script lang="ts">
	/*
	 * System: what this API runs, which environment settings are configured (never their values), who runs the instance
	 * (`admin_claim`), and the stored `setting` keys with their values.
	 */
	import { onMount } from "svelte";
	import { EmptyState, KeyValue, Skeleton, Status, Switch, Table, type TableColumn, Tag, TextField } from "@yard/shared/ui";
	import { admin } from "#lib/admin/admin.svelte.ts";
	import InstanceSettings from "#lib/admin/InstanceSettings.svelte";
	import { InstanceSettingsSystem } from "#lib/admin/instance-settings.svelte.ts";
	import { filterSettings, showingText } from "#lib/admin/tables.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	const instance = new InstanceSettingsSystem();
	onMount(() => void admin.loadSystem());
	onMount(() => void instance.load());
	const yes = (v: boolean) => (v ? "Configured" : "Not configured");

	async function setEarlyAccess(on: boolean) {
		if (await admin.setSignupRequiresApproval(on)) toasts.show(on ? "New accounts now wait for approval" : "Signup is open");
		else toasts.show(admin.error ?? "Could not change that", "error");
	}

	const ADMIN_COLUMNS: TableColumn[] = [
		{ key: "name", label: "Person" },
		{ key: "role", label: "Role", width: "120px" },
	];
	const SETTING_COLUMNS: TableColumn[] = [
		{ key: "key", label: "Key", width: "260px" },
		{ key: "value", label: "Value" },
		{ key: "at", label: "Changed", align: "end", width: "120px" },
	];
	let query = $state(""); // ui-state: the settings search
	const settings = $derived(admin.system ? filterSettings(admin.system.settings.map((s) => ({ ...s, id: s.key })), query) : []);
</script>

<p class="p-c2 admin-lede">What this API runs and which settings it has. Environment values are never shown, only whether they are set.</p>
{#if !admin.system}
	<Skeleton width={240} />
{:else}
	{@const s = admin.system}
	<div class="p-card" data-admin-early-access>
		<div class="p-card-body early">
			<div class="early-text">
				<span class="p-strong">Early access</span>
				<span class="p-c2">New accounts wait until an admin approves them under People, in Waiting. People who accept an organization invite get in straight away. Off: anyone who signs up is in.</span>
			</div>
			<Switch checked={s.signupRequiresApproval} label="New accounts wait for approval" disabled={admin.busy !== null} onchange={setEarlyAccess} />
		</div>
	</div>

	<div class="cols">
		<section class="p-card" data-admin-system>
			<div class="p-card-head"><h2 class="p-h3">This API</h2></div>
			<div class="p-card-body">
				<KeyValue
					keyWidth={140}
					rows={[
						{ key: "Version", value: s.version, mono: true },
						{ key: "Migrations applied", value: String(s.migrations) },
						{ key: "Email", value: `${s.email.transport}${s.email.delivers ? "" : " (log only)"}`, mono: true },
						{ key: "Platform bucket", value: yes(s.storage.platformBucket) },
						{ key: "GitHub App", value: yes(s.githubApp) },
						{ key: "Master key", value: s.masterKey === "env" ? "MASTER_KEY" : "File (MASTER_KEY_PATH)", mono: true },
						{ key: "Direct computers", value: s.directTickets ? "Yes" : "None" },
						{ key: "API processes", value: "One, or several with CLUSTER=postgres" },
					]}
				/>
			</div>
		</section>

		<section class="p-card" data-admin-claim>
			<div class="p-card-head">
				<h2 class="p-h3">Admins</h2>
				<Tag>{s.admins.claimMethod === "code" ? "Claimed with a console code" : "Claimed with a button"}</Tag>
			</div>
			{#if s.admins.people.length === 0}
				<div class="p-card-body"><EmptyState icon="shield" title="No admin yet">The first person to claim /admin becomes the owner.</EmptyState></div>
			{:else}
				<Table columns={ADMIN_COLUMNS} rows={s.admins.people} label="Admins">
					{#snippet cell(p, c)}
						{#if c.key === "name"}
							<span class="admin-cell" data-admin-person={p.email}><span>{p.name}</span><span>{p.email}</span></span>
						{:else}
							<Status label={p.isOwner ? "Owner" : "Admin"} tone={p.isOwner ? "info" : "neutral"} />
						{/if}
					{/snippet}
				</Table>
			{/if}
			<div class="p-card-foot p-c2">
				{s.admins.openClaims ? `${s.admins.openClaims} claim ${s.admins.openClaims === 1 ? "code" : "codes"} open` : "No claim code open"}{s.admins.lastClaimAt ? `, last asked for ${relativeTime(s.admins.lastClaimAt)}` : ""}
			</div>
		</section>
	</div>

	<InstanceSettings system={instance} />

	<section class="settings" data-admin-settings>
		<div class="p-section-head"><h2 class="p-h3">Stored settings</h2></div>
		{#if s.settings.length === 0}
			<EmptyState icon="settings" title="Nothing stored yet">Settings changed in this panel (early access, the edge limits, the feedback workspace) are kept here.</EmptyState>
		{:else}
			<div class="admin-filters"><div class="admin-search"><TextField size="sm" label="Search" placeholder="Search by key or value" value={query} oninput={(v) => (query = v)} /></div></div>
			{#if settings.length === 0}
				<EmptyState icon="search" title="No setting matches">Try part of a key.</EmptyState>
			{:else}
				<div class="p-card admin-table">
					<Table columns={SETTING_COLUMNS} rows={settings} label="Stored settings">
						{#snippet cell(row, c)}
							{#if c.key === "key"}
								<span class="p-mono">{row.key}</span>
							{:else if c.key === "value"}
								<span class="p-mono p-c2 value" title={row.value}>{row.value}</span>
							{:else}
								<span class="p-c2">{relativeTime(row.updatedAt)}</span>
							{/if}
						{/snippet}
					</Table>
					<div class="admin-table-foot"><span>{showingText(settings.length, s.settings.length, ["setting", "settings"])}</span></div>
				</div>
			{/if}
		{/if}
	</section>
{/if}

<style>
	.early {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--s4);
	}
	.early-text {
		display: flex;
		min-width: 0;
		flex-direction: column;
		gap: 2px;
	}
	.cols {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--s4);
		align-items: start;
	}
	.settings {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
	}
	.value {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	@media (max-width: 900px) {
		.cols {
			grid-template-columns: minmax(0, 1fr);
		}
		.early {
			flex-direction: column;
			align-items: flex-start;
		}
	}
</style>
