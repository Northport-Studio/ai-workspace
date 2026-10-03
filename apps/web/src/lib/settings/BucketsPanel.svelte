<script lang="ts">
	import { Banner, Button, Checkbox, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, EmptyState, Modal, Pill, Select, SettingsHeading, SettingsListRow, Skeleton, TextField } from "@yard/shared/ui";
	import { type BucketsState, PROVIDER_LABEL, type StorageBucket } from "#lib/state/buckets.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	interface Props {
		buckets: BucketsState;
		/** "instance" on /admin/storage, "org" in an organization's settings. */
		kind: "instance" | "org";
		/** The org's view also lists the host's buckets; only its own are managed here. */
		manageable?: (bucket: StorageBucket) => boolean;
	}

	let { buckets, kind, manageable = () => true }: Props = $props();
	let removing = $state<StorageBucket | null>(null);

	const PROVIDERS = Object.entries(PROVIDER_LABEL).map(([value, label]) => ({ value, label }));
	const ENDPOINT: Record<string, string> = { r2: "https://<account-id>.r2.cloudflarestorage.com", s3: "Leave empty for AWS", gcs: "Leave empty for https://storage.googleapis.com (HMAC keys)", s3c: "https://s3.example.com" };

	const meta = (b: StorageBucket) =>
		[PROVIDER_LABEL[b.provider], b.bucket, b.scope === "instance" && kind === "org" ? "provided by this instance" : null, b.source === "env" ? "from S3_* in the environment" : null, b.workspaces !== null ? `${b.workspaces} ${b.workspaces === 1 ? "workspace" : "workspaces"}` : null, !b.acceptsNew ? "takes no new workspaces" : null]
			.filter(Boolean)
			.join(" · ");

	async function act(promise: Promise<boolean>, done: string) {
		if (await promise) toasts.show(done);
		else toasts.show(buckets.error ?? "That did not work", "error");
	}
</script>

<div class="contents" data-buckets={kind}>
	<SettingsHeading
		title="Buckets"
		description={kind === "instance"
			? "Buckets every organization can keep workspaces in. A workspace stays in the bucket it was made in until someone moves it."
			: "Where this organization's workspaces keep their files. New workspaces go to the default; existing ones stay where they are until you move them (Workspace settings → General)."}
	>
		{#snippet aside()}<Button variant="outline" size="sm" disabled={buckets.busy !== null} onclick={() => buckets.openAdd()}>Add bucket</Button>{/snippet}
	</SettingsHeading>
	{#if buckets.error && !buckets.adding}<Banner tone="red">{buckets.error}</Banner>{/if}
	{#if !buckets.loaded}
		<Skeleton width={240} />
	{:else if buckets.buckets.length === 0}
		<EmptyState title="No buckets in the registry yet">{kind === "instance" ? "Set S3_* in the environment, or add one here." : "Add one, or use the instance's bucket."}</EmptyState>
	{:else}
		<div class="flex flex-col gap-[6px]">
			{#each buckets.buckets as b (b.id)}
				{@const mine = manageable(b)}
				<div data-bucket={b.name}>
					<SettingsListRow title={b.name} meta={meta(b) + (buckets.tested[b.id] ? ` · ${buckets.tested[b.id]!.ok ? "test passed" : `test failed (${buckets.tested[b.id]!.detail})`}` : "")} busy={buckets.busy?.endsWith(b.id) ?? false}>
						{#snippet leading()}{#if b.isDefault}<Pill tone="accent">default</Pill>{/if}{/snippet}
						{#snippet actions()}
							{#if mine}
								{#if !b.isDefault && b.acceptsNew}<Button variant="ghost" size="xs" disabled={buckets.busy !== null} onclick={() => act(buckets.update(b, { isDefault: true }), `New workspaces go to ${b.name}`)}>Make default</Button>{/if}
								<Button variant="ghost" size="xs" disabled={buckets.busy !== null} onclick={() => act(buckets.update(b, { acceptsNew: !b.acceptsNew }), b.acceptsNew ? `${b.name} takes no new workspaces` : `${b.name} takes new workspaces`)}>{b.acceptsNew ? "Stop new workspaces" : "Take new workspaces"}</Button>
								<Button variant="ghost" size="xs" disabled={buckets.busy !== null} onclick={() => void buckets.test(b)}>Test</Button>
								{#if b.source !== "env"}<Button variant="ghost" size="xs" class="text-red-text" disabled={buckets.busy !== null || (b.workspaces ?? 0) > 0} onclick={() => (removing = b)}>Remove</Button>{/if}
							{/if}
						{/snippet}
					</SettingsListRow>
				</div>
			{/each}
		</div>
	{/if}
</div>

{#if buckets.adding}
	<Modal width={560} label="Add bucket" onclose={() => buckets.busy !== "add" && (buckets.adding = false)}>
		<form
			class="contents"
			onsubmit={(event) => {
				event.preventDefault();
				void buckets.add().then((ok) => ok && toasts.show("Bucket added"));
			}}
		>
			<DialogHeader title="Add bucket" description="The secret key is sealed and never shown again. Use a key that can only read and write this one bucket." />
			<DialogBody>
				<div class="grid gap-[12px] sm:grid-cols-2">
					<TextField class="sm:col-span-2" label="Name people pick it by" placeholder="EU (Frankfurt)" autofocus value={buckets.draft.name} oninput={(v) => (buckets.draft.name = v)} />
					<Select label="Provider" size="md" value={buckets.draft.provider} options={PROVIDERS} onchange={(v) => (buckets.draft.provider = v as typeof buckets.draft.provider)} />
					<TextField label="Bucket" mono placeholder="northport-yard-eu" value={buckets.draft.bucket} oninput={(v) => (buckets.draft.bucket = v)} />
					<TextField class="sm:col-span-2" label="Endpoint" mono placeholder={ENDPOINT[buckets.draft.provider]} value={buckets.draft.endpoint ?? ""} oninput={(v) => (buckets.draft.endpoint = v)} />
					<TextField label="Region" mono placeholder="auto" value={buckets.draft.region ?? ""} oninput={(v) => (buckets.draft.region = v)} />
					<TextField label="Access key id" mono autocomplete="off" value={buckets.draft.accessKeyId} oninput={(v) => (buckets.draft.accessKeyId = v)} />
					<TextField class="sm:col-span-2" label="Secret access key" type="password" mono autocomplete="new-password" value={buckets.draft.secretAccessKey} oninput={(v) => (buckets.draft.secretAccessKey = v)} />
					<div class="flex items-center gap-[8px] sm:col-span-2">
						<Checkbox checked={buckets.draft.isDefault ?? false} label="Default for new workspaces" onchange={(v) => (buckets.draft.isDefault = v)} />
						<span class="text-[13px] text-fg-2">Default for new workspaces</span>
					</div>
				</div>
				{#if buckets.error}<p class="m-0 mt-[10px] text-[12.5px] text-red-text" role="alert">{buckets.error}</p>{/if}
			</DialogBody>
			<DialogFooter>
				<Button variant="ghost" size="sm" disabled={buckets.busy === "add"} onclick={() => (buckets.adding = false)}>Cancel</Button>
				<Button type="submit" size="sm" loading={buckets.busy === "add"} disabled={!buckets.draft.name.trim() || buckets.draft.bucket.length < 3 || !buckets.draft.accessKeyId || !buckets.draft.secretAccessKey}>Add bucket</Button>
			</DialogFooter>
		</form>
	</Modal>
{/if}

{#if removing}
	<ConfirmDialog
		tone="danger"
		title={`Remove ${removing.name}?`}
		body="Yard forgets this bucket and its key. Nothing in the bucket is deleted."
		confirmLabel="Remove"
		busy={buckets.busy === `remove:${removing.id}`}
		onconfirm={() => removing && act(buckets.remove(removing), "Bucket removed").then(() => (removing = null))}
		oncancel={() => (removing = null)}
	/>
{/if}
