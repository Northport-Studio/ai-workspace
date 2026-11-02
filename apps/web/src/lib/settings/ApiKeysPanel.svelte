<script lang="ts">
	import { ApiKeySecret, Banner, Button, Checkbox, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, EmptyState, Modal, Select, SettingsHeading, SettingRow, Skeleton, Status, TextField } from "@yard/shared/ui";
	import { type ApiKey, type ApiKeysState, EXPIRY_OPTIONS, GRACE_OPTIONS, SCOPE_INFO } from "#lib/state/api-keys.svelte.ts";
	import { copyText } from "#lib/format/nav.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	interface Props {
		keys: ApiKeysState;
		/** "personal" on Account, "organization" in an org's settings. */
		kind: "personal" | "organization";
		description: string;
	}

	let { keys, kind, description }: Props = $props();

	const meta = (key: ApiKey) =>
		[
			key.prefix + "…",
			key.scopes.map((s) => SCOPE_INFO[s].label.toLowerCase()).join(", "),
			key.role ? `as ${key.role}` : null,
			kind === "organization" && key.createdBy ? `by ${key.createdBy.name}` : null,
			key.lastUsedAt ? `last used ${relativeTime(key.lastUsedAt)}${key.lastUsedIp ? ` from ${key.lastUsedIp}` : ""}` : "never used",
			key.expiresAt ? (new Date(key.expiresAt) < new Date() ? "expired" : `expires ${relativeTime(key.expiresAt)}`) : null,
		]
			.filter(Boolean)
			.join(", ");

	async function copySecret() {
		if (keys.revealed && (await copyText(keys.revealed.secret))) toasts.show("Key copied");
		else toasts.show("Copy failed. Select the key and copy it by hand.", "error");
	}
</script>

<div class="contents" data-api-keys={kind}>
	<SettingsHeading first title="API keys" {description}>
		{#snippet aside()}
			<Button variant="secondary" size="sm" disabled={keys.busy !== null} onclick={() => keys.openCreate()}>Create key</Button>
		{/snippet}
	</SettingsHeading>

	{#if keys.revealed}
		<ApiKeySecret name={keys.revealed.name} secret={keys.revealed.secret} graceUntil={keys.revealed.graceUntil} oncopy={copySecret} ondone={() => (keys.revealed = null)} />
	{/if}
	{#if keys.error && !keys.creating && !keys.rotating && !keys.revoking}<Banner tone="red">{keys.error}</Banner>{/if}

	{#if !keys.loaded}
		<div class="flex flex-col gap-[9px] rounded-panel border border-line bg-surface px-[15px] py-[15px]" aria-busy="true" aria-label="Loading">
			<Skeleton width={130} />
			<Skeleton width={220} />
		</div>
	{:else if keys.keys.length === 0}
		<EmptyState class="rounded-panel! p-[16px]!" title="No API keys">
			{kind === "personal" ? "Signing the yard CLI in makes one for it; make one here for a script or CI." : "Make one for a deploy pipeline or a script that works for the whole organization."}
		</EmptyState>
	{:else}
		<div class="flex flex-col gap-[6px]" data-api-key-list>
			{#each keys.keys as key (key.id)}
				<div data-api-key={key.name}>
					<SettingRow variant="list" label={key.name} description={meta(key)} busy={keys.busy?.endsWith(key.id) ?? false}>
						{#snippet lead()}{#if key.previousExpiresAt}<Status label="Rotating" tone="warn" />{/if}{/snippet}
						{#snippet actions()}
							<Button variant="ghost" size="sm" disabled={keys.busy !== null} onclick={() => ((keys.rotating = key), (keys.grace = "24"))}>Rotate</Button>
							<Button variant="ghost" size="sm" disabled={keys.busy !== null} onclick={() => (keys.revoking = key)}>Revoke</Button>
						{/snippet}
					</SettingRow>
				</div>
			{/each}
		</div>
	{/if}
</div>

{#if keys.creating}
	<Modal width={480} label="New API key" onclose={() => keys.busy !== "create" && (keys.creating = false)}>
		<form
			class="contents"
			onsubmit={(event) => {
				event.preventDefault();
				void keys.create();
			}}
		>
			<DialogHeader title="New API key" description="The key is shown once. It can never do more than {kind === 'personal' ? 'you' : 'its creator'} can, and never manage keys, sessions or sign-ins." />
			<DialogBody>
				<div class="flex flex-col gap-[14px]">
					<TextField label="Name" name="api-key-name" placeholder={kind === "personal" ? "My laptop script" : "GitHub Actions deploy"} autofocus value={keys.name} oninput={(v) => (keys.name = v)} />
					<fieldset class="m-0 flex flex-col gap-[8px] border-0 p-0">
						<legend class="mb-[6px] p-0 text-small font-medium text-fg">Scopes</legend>
						{#each keys.availableScopes as scope (scope)}
							<div class="flex items-start gap-[9px]" data-scope={scope}>
								<Checkbox checked={keys.scopes.includes(scope)} label={SCOPE_INFO[scope].label} onchange={(on) => keys.toggleScope(scope, on)} />
								<span class="flex flex-col gap-[1px]">
									<span class="text-body text-fg">{SCOPE_INFO[scope].label}</span>
									<span class="text-small text-fg-muted">{SCOPE_INFO[scope].hint}</span>
								</span>
							</div>
						{/each}
					</fieldset>
					<div class="flex flex-col gap-[12px]">
						<Select label="Expires" size="md" full value={keys.expiry} options={EXPIRY_OPTIONS} onchange={(v) => (keys.expiry = v)} />
						{#if kind === "organization"}
							<Select label="Acts as" size="md" full value={keys.role} options={[{ value: "member", label: "Member" }, { value: "admin", label: "Admin" }]} onchange={(v) => (keys.role = v as "admin" | "member")} />
						{/if}
					</div>
					{#if keys.error}<p class="m-0 text-small text-danger-text" role="alert">{keys.error}</p>{/if}
				</div>
			</DialogBody>
			<DialogFooter>
				<Button variant="ghost" size="sm" disabled={keys.busy === "create"} onclick={() => (keys.creating = false)}>Cancel</Button>
				<Button variant="primary" type="submit" size="sm" loading={keys.busy === "create"} disabled={!keys.name.trim() || keys.scopes.length === 0}>Create key</Button>
			</DialogFooter>
		</form>
	</Modal>
{/if}

{#if keys.rotating}
	<Modal width={460} label="Rotate API key" onclose={() => keys.busy === null && (keys.rotating = null)}>
		<DialogHeader title="Rotate “{keys.rotating.name}”?" description="A new secret is made and shown once. Whatever uses the old one needs the new one." />
		<DialogBody>
			<Select label="The old secret" size="md" full value={keys.grace} options={GRACE_OPTIONS} onchange={(v) => (keys.grace = v)} />
			{#if keys.error}<p class="m-0 mt-[10px] text-small text-danger-text" role="alert">{keys.error}</p>{/if}
		</DialogBody>
		<DialogFooter>
			<Button variant="ghost" size="sm" disabled={keys.busy !== null} onclick={() => (keys.rotating = null)}>Cancel</Button>
			<Button variant="primary" size="sm" loading={keys.busy?.startsWith("rotate:") ?? false} onclick={() => void keys.rotate()}>Rotate</Button>
		</DialogFooter>
	</Modal>
{/if}

{#if keys.revoking}
	<ConfirmDialog
		tone="danger"
		title={`Revoke ${keys.revoking.name}?`}
		body="Anything using this key stops working at once. This cannot be undone."
		confirmLabel="Revoke"
		busy={keys.busy?.startsWith("revoke:") ?? false}
		onconfirm={() => void keys.revoke()}
		oncancel={() => (keys.revoking = null)}
	/>
{/if}
