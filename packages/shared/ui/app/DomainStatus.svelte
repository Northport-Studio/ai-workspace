<script lang="ts">
	import Status, { type StatusTone } from "../Status.svelte";

	interface Props {
		domain: string;
		status: "pending" | "verified" | "failed";
		/** How it was verified: its TXT record, an instance admin, or carried over from before (it already served apps). */
		method?: "txt" | "admin" | "migrated" | null;
		/** What the last check found, in words. */
		lastError?: string | null;
		/** In words (`3 Oct`): a verified domain whose record went away still serves until then. */
		graceUntil?: string | null;
		/** In words (`2m ago`). */
		checked?: string | null;
	}

	let { domain, status, method = null, lastError = null, graceUntil = null, checked = null }: Props = $props();

	const TONE: Record<Props["status"], StatusTone> = { pending: "warn", verified: "ok", failed: "danger" };
	const LABEL: Record<Props["status"], string> = { pending: "Pending", verified: "Verified", failed: "Failed" };
	const HOW = { txt: "by its TXT record", admin: "by an instance admin", migrated: "carried over from before" } as const;
</script>

<!-- A hosting domain's verification: pending until Yard sees its TXT record, verified, or failed after a week. -->
<div class="flex min-w-0 flex-col gap-1" data-domain-status={status}>
	<div class="flex min-w-0 flex-wrap items-center gap-2">
		<span class="min-w-0 truncate font-mono text-(length:--text-md)/(--lh) text-fg">{domain}</span>
		<Status label={LABEL[status]} tone={graceUntil ? "warn" : TONE[status]} />
	</div>
	<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">
		{#if status === "verified"}
			Apps get addresses under it{method ? `. Verified ${HOW[method]}` : ""}.
		{:else if graceUntil}
			Its TXT record is gone. Apps keep their addresses until {graceUntil}; add the record again to keep them.
		{:else if status === "pending"}
			No app gets an address under it until Yard sees the TXT record below. Checked every few minutes for a week.
		{:else}
			The TXT record was not found for a week. Add it, then verify again.
		{/if}
		{#if checked}Last checked {checked}.{/if}
	</span>
	{#if lastError && status !== "verified"}<span class="break-words text-(length:--text-sm)/(--lh) text-danger-text" data-domain-error>{lastError}</span>{/if}
</div>
