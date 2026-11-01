<script lang="ts">
	import { onMount } from "svelte";
	import { Banner, Button, EmptyState, SettingsHeading, SettingRow, Skeleton, Status } from "@yard/shared/ui";
	import { admin } from "#lib/admin/admin.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	onMount(() => void admin.loadEmail());
	const STATUS = { sent: { label: "Sent", tone: "ok" }, failed: { label: "Failed", tone: "danger" }, logged: { label: "Logged", tone: "neutral" } } as const;

	async function test() {
		const result = await admin.sendTestEmail();
		if (!result) return toasts.show(admin.error ?? "Could not send", "error");
		toasts.show(result.status === "sent" ? `Sent to ${result.to}` : result.status === "logged" ? "Written to the API log (EMAIL_TRANSPORT is console)" : `Failed: ${result.error}`, result.status === "failed" ? "error" : "default");
	}
</script>

<SettingsHeading first title="Email" description="How this instance sends mail, and the last messages it handled. Their text is never kept here: it holds codes and links.">
	{#snippet aside()}<Button variant="secondary" size="sm" loading={admin.busy === "test-email"} onclick={test}>Send me a test email</Button>{/snippet}
</SettingsHeading>
{#if !admin.email}
	<Skeleton width={240} />
{:else}
	{#if !admin.email.delivers}<Banner tone="amber">EMAIL_TRANSPORT is console: messages are written to the API log, not delivered. See the Email section of docs/deploy.md.</Banner>{/if}
	{#if admin.email.emails.length === 0}
		<EmptyState title="No email sent yet">Sign-up codes, invites and security notices show up here.</EmptyState>
	{:else}
		<div class="flex flex-col gap-[6px]" data-admin-email>
			{#each admin.email.emails as e (e.id)}
				<SettingRow variant="list" label={e.subject} description="To {e.to}, {e.kind}, {e.transport}, {relativeTime(e.at)}{e.error ? `, ${e.error}` : ''}">
					{#snippet lead()}<Status label={STATUS[e.status].label} tone={STATUS[e.status].tone} />{/snippet}
				</SettingRow>
			{/each}
		</div>
	{/if}
{/if}
