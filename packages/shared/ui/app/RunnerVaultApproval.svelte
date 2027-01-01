<script lang="ts">
	import Button from "../Button.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		runner: string;
		/** The machine it runs on, as its device reported it; null when not known. */
		hostname: string | null;
		/** Fingerprint of the runner's encryption key (what the vault key is wrapped for); null: the runner is too old to have one. */
		fingerprint: string | null;
		online: boolean;
		busy?: boolean;
		/** The card a link pointed at (`?approve=<runner>` from a chat): outlined, and it takes focus once scrolled to. */
		highlight?: boolean;
		onapprove: () => void;
	}

	let { runner, hostname, fingerprint, online, busy = false, highlight = false, onapprove }: Props = $props();

	/** Brings the highlighted card into view and focus, so a keyboard user lands on it too. */
	function reveal(node: HTMLElement, on: boolean) {
		const go = (yes: boolean) => {
			if (!yes) return;
			node.scrollIntoView({ block: "center", behavior: "smooth" });
			node.focus({ preventScroll: true });
		};
		go(on);
		return { update: go };
	}
</script>

<!-- A runner of the organization without access to its vault: it cannot open the org's secrets until an admin approves it. -->
<div
	class={cx("flex min-w-0 flex-col gap-[10px] rounded-(--r-3) border bg-(--panel) p-[14px] outline-none", highlight ? "border-accent shadow-selected" : "border-line")}
	data-runner-vault-approval={runner}
	data-highlighted={highlight ? "" : undefined}
	role="group"
	tabindex="-1"
	aria-label="{runner} has no vault access"
	use:reveal={highlight}
>
	<div class="flex flex-col gap-[3px]">
		<span class="text-(length:--text-md)/(--lh) font-semibold text-fg">{runner} has no vault access</span>
		<span class="text-(length:--text-md)/(--lh) text-(--text-2)">
			It cannot open this organization's secrets (agent sign-ins, app and monitor secrets) until you approve it. Compare the key fingerprint with the <span class="font-mono">encryptionKey</span> that <span class="font-mono">yard runner status</span> prints on that machine first.
		</span>
	</div>
	<dl class="m-0 grid grid-cols-[auto_1fr] gap-x-[14px] gap-y-[4px] rounded-(--r-3) bg-bg px-[12px] py-[10px] text-(length:--text-sm)/(--lh)">
		<dt class="text-(--text-2)">Machine</dt>
		<dd class="m-0 truncate font-mono text-(--text-2)">{hostname ?? "Unknown"}</dd>
		<dt class="text-(--text-2)">Key fingerprint</dt>
		<dd class="m-0 truncate font-mono text-fg" data-vault-fingerprint>{fingerprint ?? "None yet: update the computer"}</dd>
	</dl>
	<div class="flex flex-wrap items-center gap-[8px]">
		<Button variant="primary" size="sm" loading={busy} disabled={busy || !fingerprint} onclick={onapprove}>Approve vault access</Button>
		{#if !online}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Offline: it gets the key when it connects.</span>{/if}
	</div>
</div>
