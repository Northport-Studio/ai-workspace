<script lang="ts">
	import { Banner, Button, Select, SettingRow, TextField } from "@horus/shared/ui";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { type StorageKind, StorageState } from "#lib/state/storage.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const orgState = getOrgState();
	const org = $derived(orgState.org);
	const storage = new StorageState(() => orgState.org?.id);

	$effect(() => {
		if (orgState.org?.id && orgState.isAdmin) void storage.load();
	});

	const PROVIDERS: { kind: StorageKind; label: string }[] = [
		{ kind: "managed", label: "Horus managed" },
		{ kind: "r2", label: "Cloudflare R2" },
		{ kind: "s3", label: "Amazon S3" },
		{ kind: "gcs", label: "Google Cloud Storage" },
	];
	const RETENTION = [
		{ value: "30", label: "30 days" },
		{ value: "90", label: "90 days" },
		{ value: "365", label: "1 year" },
		{ value: "0", label: "Forever" },
	];
	const ENDPOINT_HINT: Record<StorageKind, string> = {
		managed: "",
		r2: "https://<account-id>.r2.cloudflarestorage.com",
		s3: "Leave empty for AWS, or set a custom S3 endpoint",
		gcs: "Leave empty for https://storage.googleapis.com (HMAC keys)",
	};

	let remote = $state<string | null>(null);
	const remoteValue = $derived(remote ?? org?.historyRemote ?? "");

	async function save() {
		if (await storage.save()) toasts.show("Storage settings saved");
	}

	async function setRetention(value: string) {
		if (await orgState.update({ retentionDays: Number(value) as 0 | 30 | 90 | 365 })) toasts.show("Retention updated");
		else toasts.show(orgState.error ?? "Could not update retention", "error");
	}

	async function saveRemote() {
		const value = remoteValue.trim();
		if (value === (org?.historyRemote ?? "")) return;
		if (await orgState.update({ historyRemote: value || null })) {
			remote = null;
			toasts.show("History remote updated");
		} else toasts.show(orgState.error ?? "Could not update the remote", "error");
	}
</script>

<svelte:head><title>Storage · {org?.name ?? "Horus"}</title></svelte:head>

<div class="flex min-w-0 flex-col gap-[12px]" data-page="settings-storage">
	<span class="text-[18px] font-semibold">Persistent storage</span>
	<span class="-mt-[6px] text-[13px] leading-[1.5] text-fg-3">Where workspace files live durably. Runners write here continuously; the API hands out signed upload URLs.</span>

	{#if !orgState.isAdmin}
		<Banner tone="info">Only admins can view and change storage settings.</Banner>
	{:else}
		<div class="flex flex-col gap-[14px] rounded-[12px] border border-line bg-surface-2 p-[16px]">
			<div class="flex flex-wrap gap-[8px]" role="radiogroup" aria-label="Storage provider">
				{#each PROVIDERS as p (p.kind)}
					<button
						type="button"
						role="radio"
						aria-checked={storage.draft.kind === p.kind}
						onclick={() => storage.setKind(p.kind)}
						class="rounded-[8px] border-[1.5px] px-[13px] py-[8px] text-[13px] text-fg {storage.draft.kind === p.kind ? 'border-accent bg-accent/12' : 'border-line-2 bg-transparent hover:bg-white/4'}"
					>
						{p.label}
					</button>
				{/each}
			</div>

			{#if storage.draft.kind === "managed"}
				<span class="text-[12.5px] leading-[1.5] text-fg-3">
					{#if storage.saved?.kind === "managed" && storage.saved.usable}
						Files are stored in the bucket this Horus instance provides.
					{:else}
						This Horus instance has no managed bucket configured, so uploads and backups are off until you connect your own bucket.
					{/if}
				</span>
			{:else}
				<div class="grid gap-[12px] sm:grid-cols-2">
					<TextField label="Bucket for {org?.name ?? 'this organization'}" mono placeholder="northport-horus" value={storage.draft.bucket} oninput={(v) => (storage.draft.bucket = v)} />
					<TextField label="Region" mono placeholder={storage.draft.kind === "s3" ? "us-east-1" : "auto"} value={storage.draft.region} oninput={(v) => (storage.draft.region = v)} />
					<TextField class="sm:col-span-2" label="Endpoint" mono placeholder={ENDPOINT_HINT[storage.draft.kind]} value={storage.draft.endpoint} oninput={(v) => (storage.draft.endpoint = v)} />
					<TextField label="Access key id" mono value={storage.draft.accessKeyId} autocomplete="off" oninput={(v) => (storage.draft.accessKeyId = v)} />
					<TextField
						label="Secret access key"
						type="password"
						mono
						autocomplete="new-password"
						placeholder={storage.saved?.hasSecret ? "Stored — leave empty to keep it" : ""}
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
				<Button size="sm" loading={storage.busy} disabled={!storage.dirty} onclick={save}>Save</Button>
				<Button variant="outline" size="sm" loading={storage.testing} disabled={storage.dirty} onclick={() => storage.test()}>Test connection</Button>
				{#if storage.dirty}<span class="text-[12px] text-fg-5">Save before testing.</span>{/if}
			</div>

			<div class="flex flex-wrap items-center gap-[12px] border-t border-line pt-[14px]">
				<div class="flex min-w-[200px] flex-1 flex-col gap-[3px]">
					<span class="text-[14px] font-medium">Keep deleted containers and archived workspaces for</span>
					<span class="text-[12px] text-fg-4">Runtime is removed right away; files stay in the bucket until this runs out.</span>
				</div>
				<Select class="[&>button]:py-[8px]" value={String(org?.retentionDays ?? 90)} options={RETENTION} onchange={setRetention} label="Retention" hideLabel />
			</div>
		</div>

		<SettingRow label="Workspace history remote" description="Push every workspace commit to this git remote (optional)">
			<div class="flex items-center gap-[8px]">
				<TextField size="sm" mono placeholder="github.com/northport/horus-history" value={remoteValue} oninput={(v) => (remote = v)} onenter={saveRemote} class="w-[260px] max-w-full" />
				<Button variant="soft" size="xs" disabled={remoteValue.trim() === (org?.historyRemote ?? "")} onclick={saveRemote}>Save</Button>
			</div>
		</SettingRow>
	{/if}
</div>
