<script lang="ts">
	/*
	 * A machine's new token, the one time it is on screen (after Rotate token… was confirmed): what to do on the machine
	 * (nothing when it was online and took it), the token, and the command that connects it again. Stateless.
	 */
	import { Alert, ApiKeySecret, Button, DialogBody, DialogHeader, Modal } from "@yard/shared/ui";
	import type { RotatedRunnerToken } from "#lib/state/runners.svelte.ts";
	import { rotatedNote } from "./machine-run.svelte.ts";

	interface Props {
		rotated: Pick<RotatedRunnerToken, "token" | "command" | "delivered" | "fromEnv"> & { runner: { name: string } };
		oncopy: (text: string) => void;
		ondone: () => void;
	}

	let { rotated, oncopy, ondone }: Props = $props();
</script>

<Modal width={560} label="New token" sheet data-rotated-token="">
	<DialogHeader title={`New token for ${rotated.runner.name}`} description="The old token stopped working. This one is not shown again." />
	<DialogBody>
		<div class="p-vstack">
			<Alert tone={rotated.delivered ? "success" : "warning"} title={rotated.delivered ? "Nothing to do on the machine" : "Connect the machine again"}>{rotatedNote(rotated)}</Alert>
			<ApiKeySecret name={rotated.runner.name} secret={rotated.token} oncopy={() => oncopy(rotated.token)} {ondone} />
			{#if !rotated.delivered}
				<span class="p-setting-label">On the machine</span>
				<div class="rt-cmd"><code>{rotated.command}</code></div>
				<span><Button size="sm" icon="copy" onclick={() => oncopy(rotated.command)} data-copy-command>Copy the command</Button></span>
			{/if}
		</div>
	</DialogBody>
</Modal>

<style>
	.rt-cmd code {
		display: block;
		padding: 6px 8px;
		border-radius: var(--r-2);
		background: var(--sunken);
		font-family: var(--font-mono);
		font-size: var(--text-sm);
		word-break: break-all;
		user-select: all;
	}
</style>
