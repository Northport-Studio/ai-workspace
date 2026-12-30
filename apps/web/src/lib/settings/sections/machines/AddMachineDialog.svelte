<script lang="ts">
	/* Add a machine (O20): a name and region, then the one-time code and the two commands, shown once. Stateless. */
	import { Alert, Button, DialogBody, DialogFooter, DialogHeader, Modal, TextField } from "@yard/shared/ui";
	import type { MachinesSystem } from "./machines.svelte.ts";

	interface Props {
		system: MachinesSystem;
	}

	let { system }: Props = $props();

	const minutesLeft = $derived(system.code ? Math.max(0, Math.round((Date.parse(system.code.expiresAt) - Date.now()) / 60_000)) : 0);
</script>

<Modal width={560} label="Add a machine" onclose={system.closeAdd}>
	{#if !system.code}
		<form
			class="contents"
			onsubmit={(event) => {
				event.preventDefault();
				void system.makeCode();
			}}
		>
			<DialogHeader title="Add a machine" description={system.canManage ? "It joins the organization: it can keep copies of every project and run work." : "It is yours: it keeps and runs only what you open on it."} />
			<DialogBody>
				<div class="p-vstack">
					<TextField label="Name" placeholder="render-01" hint="Lowercase letters, numbers and dashes. Empty: say it on the machine." autofocus value={system.addName} oninput={(v) => (system.addName = v)} />
					<TextField label="Region" placeholder="eu-west" hint="Optional: where it is" value={system.addRegion} oninput={(v) => (system.addRegion = v)} />
					{#if system.addError}<Alert tone="danger" title="No code was made">{system.addError}</Alert>{/if}
				</div>
			</DialogBody>
			<DialogFooter>
				<Button variant="ghost" size="sm" onclick={system.closeAdd}>Cancel</Button>
				<Button variant="primary" type="submit" size="sm" loading={system.busy === "code"}>Make a code</Button>
			</DialogFooter>
		</form>
	{:else}
		{@const code = system.code}
		<DialogHeader title="Run this on the machine" description={`The code works once, for the next ${minutesLeft} minutes. It is not shown again.`} />
		<DialogBody>
			<div class="p-vstack" data-machine-code>
				<div class="am-block">
					<span class="p-setting-label">On a computer that has Yard</span>
					<div class="am-cmd"><code>{code.command}</code><Button size="sm" icon="copy" onclick={() => void system.copy(code.command)}>Copy</Button></div>
				</div>
				<div class="am-block">
					<span class="p-setting-label">On a server without Yard yet</span>
					<div class="am-cmd"><code>{code.serverCommand}</code><Button size="sm" icon="copy" onclick={() => void system.copy(code.serverCommand)}>Copy</Button></div>
				</div>
				<span class="p-c3">Or <a href={code.downloadUrl} target="_blank" rel="noopener">download Yard for desktop</a> and paste the code when it asks.</span>
			</div>
		</DialogBody>
		<DialogFooter><Button variant="primary" size="sm" onclick={system.closeAdd}>Done</Button></DialogFooter>
	{/if}
</Modal>

<style>
	.am-block {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.am-cmd {
		display: flex;
		align-items: flex-start;
		gap: 8px;
	}
	.am-cmd code {
		flex: 1;
		min-width: 0;
		padding: 6px 8px;
		border-radius: var(--r-2);
		background: var(--sunken);
		font-family: var(--font-mono);
		font-size: var(--text-sm);
		word-break: break-all;
		user-select: all;
	}
</style>
