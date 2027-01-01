<!--
	Move a hosted app to another runner (A72): pick a runner with hosting; the app stops, its saves (kept
	persistence) are copied through the org's storage bucket, and it starts on the new runner at the same address.
	Stateless: the page passes `HostedAppsState`'s `moving`, `moveTo` and `moveTargets`.
-->
<script lang="ts">
	import type { HostedApp, RunnerTile } from "@yard/shared/contract";
	import { Alert, Button, DialogBody, DialogFooter, DialogHeader, Modal, Select } from "@yard/shared/ui";
	import { runnerWhere } from "./hosted.ts";

	interface Props {
		app: HostedApp;
		runners: readonly RunnerTile[];
		value: string | null;
		busy?: boolean;
		onpick: (id: string) => void;
		onmove: () => void;
		onclose: () => void;
	}

	let { app, runners, value, busy = false, onpick, onmove, onclose }: Props = $props();

	const options = $derived(runners.map((r) => ({ value: r.id, label: runnerWhere(r), hint: r.online ? `${r.apps} ${r.apps === 1 ? "app" : "apps"}` : "offline", disabled: !r.online })));
	const picked = $derived(runners.find((r) => r.id === value) ?? null);
	const saves = $derived(
		app.persistence === "keep" ? "Its saves are copied to the new runner through the org's storage bucket, then removed from the old one." : app.persistence === "reset_daily" ? "Its saves are reset every day, so they are not copied; it starts fresh there." : "It keeps no saves, so nothing is copied.",
	);
</script>

<Modal width={460} label="Move {app.title}" {onclose}>
	<DialogHeader title="Move {app.title}" description="It stops on {app.runsOn?.name ?? 'its runner'} and starts on the one you pick, at the same address." />
	<DialogBody>
		{#if runners.length}
			<Select label="Runner" value={value ?? ""} {options} placeholder="Pick a runner" onchange={onpick} full />
		{:else}
			<Alert tone="info" title="No other runner hosts apps">Turn on hosting on another runner in Settings first.</Alert>
		{/if}
		<p class="p-c3" data-move-saves>{saves}</p>
		{#if app.runsOn && !app.runsOn.online && app.persistence === "keep"}
			<Alert tone="warning" title="{app.runsOn.name} is offline">Its saves cannot be read until it is back.</Alert>
		{/if}
	</DialogBody>
	<DialogFooter>
		<Button variant="secondary" onclick={onclose}>Cancel</Button>
		<Button variant="primary" icon="arrow-right-left" disabled={!picked || busy} onclick={onmove} data-move-submit>{picked ? `Move to ${picked.name}` : "Move"}</Button>
	</DialogFooter>
</Modal>
