<script lang="ts">
	/*
	 * Add to home screen (O54): a row between the phone's top bar and its body. On Chromium, Install opens the
	 * browser's dialog; on an iPhone it says where Safari keeps it. Not now hides it for 30 days. Stateless: the offer
	 * comes in (`install.svelte.ts`).
	 */
	import { Button, Icon, Logo } from "@yard/shared/ui";
	import type { InstallKind } from "./install.svelte.ts";

	interface Props {
		kind: Exclude<InstallKind, null>;
		busy?: boolean;
		oninstall: () => void;
		ondismiss: () => void;
	}

	let { kind, busy = false, oninstall, ondismiss }: Props = $props();
</script>

<section class="install" aria-label="Add Yard to your home screen" data-install-prompt={kind} data-tap-region="install">
	<Logo markOnly size={36} label="" />
	<div class="text">
		<strong>Add Yard to your home screen</strong>
		{#if kind === "ios"}
			<p class="hint">Tap <Icon name="share" class="p-i inline" /> Share, then Add to Home Screen.</p>
		{:else}
			<p class="hint">It opens full screen, like an app.</p>
		{/if}
	</div>
	<div class="actions">
		{#if kind === "ios"}
			<Button variant="secondary" onclick={ondismiss}>Got it</Button>
		{:else}
			<Button variant="ghost" onclick={ondismiss}>Not now</Button>
			<Button variant="primary" loading={busy} onclick={oninstall}>Install</Button>
		{/if}
	</div>
</section>

<style>
	.install {
		flex: none;
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-items: center;
		gap: var(--s2) var(--s3);
		padding: var(--s3) max(var(--s4), env(safe-area-inset-right, 0px)) var(--s3) max(var(--s4), env(safe-area-inset-left, 0px));
		background: var(--raised);
		border-bottom: 1px solid var(--line);
	}
	.text {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.text strong {
		font-weight: 600;
		font-size: var(--text-lg);
	}
	.hint {
		margin: 0;
		color: var(--text-2);
		font-size: var(--text-md);
	}
	.text :global(.inline) {
		width: 15px;
		height: 15px;
		display: inline-block;
		vertical-align: -2px;
	}
	.actions {
		grid-column: 1 / -1;
		display: flex;
		justify-content: flex-end;
		gap: var(--s2);
	}
	.actions :global(.p-btn) {
		min-height: 44px;
	}
</style>
