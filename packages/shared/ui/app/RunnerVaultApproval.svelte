<script lang="ts">
	import Button from "../Button.svelte";

	interface Props {
		runner: string;
		/** The machine it runs on, as its device reported it; null when not known. */
		hostname: string | null;
		/** Fingerprint of the runner's encryption key (what the vault key is wrapped for); null: the runner is too old to have one. */
		fingerprint: string | null;
		online: boolean;
		busy?: boolean;
		onapprove: () => void;
	}

	let { runner, hostname, fingerprint, online, busy = false, onapprove }: Props = $props();
</script>

<!-- A runner of the organization without access to its vault: it cannot open the org's secrets until an admin approves it. -->
<div class="flex min-w-0 flex-col gap-[10px] rounded-panel border border-line bg-surface p-[14px]" data-runner-vault-approval={runner}>
	<div class="flex flex-col gap-[3px]">
		<span class="text-body font-semibold text-fg">{runner} has no vault access</span>
		<span class="text-body text-fg-muted">
			It cannot open this organization's secrets (agent sign-ins, app and monitor secrets) until you approve it. Compare the key fingerprint with the <span class="font-mono">encryptionKey</span> that <span class="font-mono">yard runner status</span> prints on that machine first.
		</span>
	</div>
	<dl class="m-0 grid grid-cols-[auto_1fr] gap-x-[14px] gap-y-[4px] rounded-panel bg-bg px-[12px] py-[10px] text-small">
		<dt class="text-fg-muted">Machine</dt>
		<dd class="m-0 truncate font-mono text-fg-muted">{hostname ?? "Unknown"}</dd>
		<dt class="text-fg-muted">Key fingerprint</dt>
		<dd class="m-0 truncate font-mono text-fg" data-vault-fingerprint>{fingerprint ?? "None yet: update the runner"}</dd>
	</dl>
	<div class="flex flex-wrap items-center gap-[8px]">
		<Button variant="primary" size="sm" loading={busy} disabled={busy || !fingerprint} onclick={onapprove}>Approve vault access</Button>
		{#if !online}<span class="text-small text-fg-muted">Offline: it gets the key when it connects.</span>{/if}
	</div>
</div>
