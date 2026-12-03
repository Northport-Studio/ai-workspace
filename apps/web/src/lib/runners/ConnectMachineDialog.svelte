<script lang="ts">
	/*
	 * Connect a machine: the one dialog that brings a machine into Yard, opened from the Runners panel, a Needs card and
	 * the setup wizard (`?connect`, or `?connect=<workspace id>` to allow the new runner there). It replaces registering
	 * a runner by name with a token in its install command.
	 */
	import { Button, DialogBody, DialogFooter, DialogHeader, Icon, Modal } from "@yard/shared/ui";
	import type { components } from "@yard/shared/client";
	import { ConnectMachineState } from "./connect-machine.svelte.ts";
	import ConnectMachineSteps from "./ConnectMachineSteps.svelte";

	interface Props {
		releases: components["schemas"]["RunnerReleases"] | null;
		workspaceId?: string | null;
		onclose: () => void;
	}

	let { releases, workspaceId = null, onclose }: Props = $props();

	// svelte-ignore state_referenced_locally
	const state = new ConnectMachineState(() => releases, workspaceId);
</script>

<Modal label="Connect a machine" width={640} {onclose}>
	<DialogHeader title="Connect a machine" description={state.step === 1 ? "A server, a cloud VM or your own PC. First install Yard on it, then connect it. Installing asks for nothing and shares nothing." : "Connecting is the one step that needs your sign-in. You choose what the machine may do when you confirm."} />
	<DialogBody>
		<div class="flex flex-col gap-4" data-connect-dialog>
			<ConnectMachineSteps {state} />
		</div>
	</DialogBody>
	<DialogFooter>
		{#if state.step === 1}
			<span class="mr-auto text-small text-fg-muted">Already installed? <button type="button" class="min-h-6 border-0 bg-transparent p-0 text-small font-medium text-accent-text hover:underline" onclick={() => (state.step = 2)}>Skip to Connect</button></span>
			<Button variant="ghost" size="sm" onclick={onclose}>Cancel</Button>
			<Button variant="primary" size="sm" onclick={() => (state.step = 2)}>Next: connect it</Button>
		{:else}
			<Button variant="ghost" size="sm" class="mr-auto" onclick={() => (state.step = 1)}><Icon name="chevron-left" size={16} />Back</Button>
			<Button variant="secondary" size="sm" onclick={onclose}>Done</Button>
		{/if}
	</DialogFooter>
</Modal>
