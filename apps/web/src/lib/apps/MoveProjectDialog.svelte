<!--
	Move a hosted app to another project of the organization: its bundle (app.yaml and its files) is copied into the
	picked project's home and the old one goes to the trash. It keeps its address, its runner and its saves.
	Stateless: the page passes `HostedAppsState`'s `movingProject` and `projectTo`, and the org's projects.
-->
<script lang="ts">
	import type { HostedApp } from "@yard/shared/contract";
	import { Alert, Button, DialogBody, DialogFooter, DialogHeader, Modal, Select } from "@yard/shared/ui";

	interface Props {
		app: HostedApp;
		/** The org's projects the caller can open; the app's own is left out here. */
		projects: readonly { id: string; name: string }[];
		value: string | null;
		busy?: boolean;
		onpick: (id: string) => void;
		onmove: () => void;
		onclose: () => void;
	}

	let { app, projects, value, busy = false, onpick, onmove, onclose }: Props = $props();

	const targets = $derived(projects.filter((p) => p.id !== app.projectId));
	const options = $derived(targets.map((p) => ({ value: p.id, label: p.name })));
	const picked = $derived(targets.find((p) => p.id === value) ?? null);
</script>

<Modal width={460} label="Move {app.title} to another project" {onclose}>
	<DialogHeader title="Move {app.title} to another project" description="It leaves {app.projectName}. Its address, runner and saves stay as they are." />
	<DialogBody>
		{#if targets.length}
			<Select label="Project" value={value ?? ""} {options} placeholder="Pick a project" onchange={onpick} full />
		{:else}
			<Alert tone="info" title="No other project">This organization has no other project you can open.</Alert>
		{/if}
		<p class="p-c3" data-move-project-note>Its files are copied into the project's home; the copy in {app.projectName} goes to the trash. Its build still reads the repositories app.yaml names.</p>
	</DialogBody>
	<DialogFooter>
		<Button variant="secondary" onclick={onclose}>Cancel</Button>
		<Button variant="primary" icon="arrow-right-left" disabled={!picked || busy} loading={busy} onclick={onmove} data-move-project-submit>{picked ? `Move to ${picked.name}` : "Move"}</Button>
	</DialogFooter>
</Modal>
