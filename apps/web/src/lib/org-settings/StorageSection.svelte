<script lang="ts">
	/* Organization settings, Storage & git: where workspace files live, buckets and retention. */
	import { Banner, Button, Select, SettingsHeading, SettingsPanel, TextField } from "@yard/shared/ui";
	import { RETENTION_OPTIONS } from "#lib/format/retention.ts";
	import type { OrgState } from "#lib/state/orgs.svelte.ts";
	import type { StorageKind } from "#lib/state/storage.svelte.ts";
	import BucketsPanel from "#lib/settings/BucketsPanel.svelte";
	import { storageSection } from "./storage-section.svelte.ts";

	interface Props {
		orgState: OrgState;
	}

	let { orgState }: Props = $props();

	const org = $derived(orgState.org);
	const { storage, buckets, save, setRetention } = storageSection(() => orgState);

	const PROVIDERS: { kind: StorageKind; label: string }[] = [
		{ kind: "managed", label: "Yard managed" },
		{ kind: "r2", label: "Cloudflare R2" },
		{ kind: "s3", label: "Amazon S3" },
		{ kind: "gcs", label: "Google Cloud Storage" },
	];
	const ENDPOINT_HINT: Record<StorageKind, string> = {
		managed: "",
		r2: "https://<account-id>.r2.cloudflarestorage.com",
		s3: "Leave empty for AWS, or set a custom S3 endpoint",
		gcs: "Leave empty for https://storage.googleapis.com (HMAC keys)",
	};
</script>

<div class="flex w-full min-w-0 max-w-[640px] flex-col gap-3" data-page="settings-storage">
	<SettingsHeading first title="Persistent storage" description="Where workspace files live durably. Computers write here continuously; the API hands out signed upload URLs." />

	{#if !orgState.isAdmin}
		<Banner tone="info">Only admins can view and change storage settings.</Banner>
	{:else}
		<SettingsPanel>
			<div class="flex flex-wrap gap-[8px]" role="radiogroup" aria-label="Storage provider">
				{#each PROVIDERS as p (p.kind)}
					<button
						type="button"
						role="radio"
						aria-checked={storage.draft.kind === p.kind}
						onclick={() => storage.setKind(p.kind)}
						class="h-9 rounded-(--r-2) border px-3 text-(length:--text-md)/(--lh) text-fg transition-colors duration-150 {storage.draft.kind === p.kind ? 'border-accent-text bg-accent-subtle' : 'border-line-strong bg-(--panel) hover:bg-(--hover)'}"
					>
						{p.label}
					</button>
				{/each}
			</div>

			{#if storage.draft.kind === "managed"}
				<span class="text-(length:--text-md)/(--lh) text-(--text-2)">
					{#if storage.saved?.kind === "managed" && storage.saved.usable}
						Files are stored in this Yard instance's default bucket (set by its admins).
					{:else}
						This Yard instance has no default bucket configured, so uploads and backups are off until an instance admin adds one or you connect your own bucket.
					{/if}
				</span>
			{:else}
				<div class="grid gap-[12px] sm:grid-cols-2">
					<TextField label="Bucket for {org?.name ?? 'this organization'}" mono placeholder="northport-yard" value={storage.draft.bucket} oninput={(v) => (storage.draft.bucket = v)} />
					<TextField label="Region" mono placeholder={storage.draft.kind === "s3" ? "us-east-1" : "auto"} value={storage.draft.region} oninput={(v) => (storage.draft.region = v)} />
					<TextField class="sm:col-span-2" label="Endpoint" mono placeholder={ENDPOINT_HINT[storage.draft.kind]} value={storage.draft.endpoint} oninput={(v) => (storage.draft.endpoint = v)} />
					<TextField label="Access key id" mono value={storage.draft.accessKeyId} autocomplete="off" oninput={(v) => (storage.draft.accessKeyId = v)} />
					<TextField
						label="Secret access key"
						type="password"
						mono
						autocomplete="new-password"
						placeholder={storage.saved?.hasSecret ? "Stored. Leave empty to keep it" : ""}
						value={storage.draft.secretAccessKey}
						oninput={(v) => (storage.draft.secretAccessKey = v)}
					/>
				</div>
			{/if}

			{#if storage.error}<Banner tone="red">{storage.error}</Banner>{/if}
			{#if storage.result}
				<Banner tone={storage.result.ok ? "info" : "red"}>
					{storage.result.ok ? "The bucket works: a test object was written, read back and deleted." : `The ${storage.result.step} step failed. ${storage.result.detail ?? ""}`}
				</Banner>
			{/if}

			<div class="flex flex-wrap items-center gap-[8px]">
				<Button variant="primary" size="sm" loading={storage.busy} disabled={!storage.dirty} onclick={save}>Save</Button>
				<Button variant="secondary" size="sm" loading={storage.testing} disabled={storage.dirty} onclick={() => storage.test()}>Test connection</Button>
				{#if storage.dirty}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Save before testing.</span>{/if}
			</div>

			<div class="flex flex-wrap items-center gap-[12px] border-t border-line pt-[14px]">
				<div class="flex min-w-[200px] flex-1 flex-col gap-[3px]">
					<span class="text-(length:--text-md)/(--lh) font-medium">Keep deleted projects and archived workspaces for</span>
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Runtime is removed right away; files stay in the bucket until this runs out.</span>
				</div>
				<Select class="[&>button]:py-[8px]" value={String(org?.retentionDays ?? 90)} options={RETENTION_OPTIONS} onchange={setRetention} label="Retention" hideLabel />
			</div>
		</SettingsPanel>

		<BucketsPanel {buckets} kind="org" manageable={(b) => b.scope === "org"} />
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-history-remote-note>Pushing a workspace's history to a GitHub repository is chosen per workspace, in Workspace settings, under General.</p>
	{/if}
</div>
