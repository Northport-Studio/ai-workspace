<script lang="ts">
	/* Set a secret (O23): its name, value and who sees it. The value is sealed in the browser before it is sent. Stateless. */
	import { Alert, Button, DialogBody, DialogFooter, DialogHeader, Modal, Select, TextField } from "@yard/shared/ui";
	import { type ProjectAccessSystem, SECRET_NAME, VISIBILITY_OPTIONS } from "./project-access.svelte.ts";

	interface Props {
		system: ProjectAccessSystem;
	}

	let { system }: Props = $props();

	const ready = $derived(SECRET_NAME.test(system.draftName.trim()) && system.draftValue.length > 0);
</script>

<Modal width={460} label="Set a secret" onclose={system.closeSet}>
	<form
		class="contents"
		autocomplete="off"
		onsubmit={(event) => {
			event.preventDefault();
			void system.save();
		}}
	>
		<DialogHeader title={system.renaming ? `Replace ${system.draftName}` : "Set a secret"} description="Sealed here with the organization's vault key; Yard's server never sees the value." />
		<DialogBody>
			<div class="p-vstack" data-set-secret>
				<TextField label="Name" mono placeholder="STRIPE_KEY" readonly={system.renaming} autofocus={!system.renaming} error={system.nameError} value={system.draftName} oninput={(v) => (system.draftName = v.toUpperCase())} />
				<TextField label="Value" type="password" mono autocomplete="off" name="secret-value" autofocus={system.renaming} value={system.draftValue} oninput={(v) => (system.draftValue = v)} />
				<Select label="Who sees the name" value={system.draftVisibility} options={VISIBILITY_OPTIONS} full onchange={(v) => (system.draftVisibility = v as "owners" | "members")} />
				{#if system.setError}<Alert tone="danger" title="It was not set">{system.setError}</Alert>{/if}
			</div>
		</DialogBody>
		<DialogFooter>
			<Button variant="ghost" size="sm" onclick={system.closeSet}>Cancel</Button>
			<Button variant="primary" type="submit" size="sm" disabled={!ready} loading={system.busy}>Seal and save</Button>
		</DialogFooter>
	</form>
</Modal>
