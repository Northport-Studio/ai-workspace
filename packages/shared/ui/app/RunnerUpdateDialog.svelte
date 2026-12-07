<script lang="ts">
	import Button from "../Button.svelte";
	import ConfirmDialog from "../controls/ConfirmDialog.svelte";
	import RunnerBusyList, { type RunnerBusyRow } from "./RunnerBusyList.svelte";

	interface Props {
		/** The runner's name. */
		runner: string;
		/** The build it runs, for the message of a runner too old to list its work. */
		version?: string | null;
		rows: RunnerBusyRow[];
		/** Running in workspaces the person cannot see: only counted. */
		hidden?: number;
		/** The runner could say what runs. An older one cannot: the dialog says so instead of showing an empty list. */
		listed?: boolean;
		/** The runner can wait for its work to end (0.30.0+): "Update when idle" is offered, and is the default. */
		whenIdle?: boolean;
		/** Agent turns are among what stops: they resume after the update. */
		turns?: boolean;
		/** Which choice is in flight. */
		busy?: "idle" | "force" | null;
		onidle: () => void;
		onforce: () => void;
		oncancel: () => void;
	}

	let { runner, version = null, rows, hidden = 0, listed = true, whenIdle = true, turns = false, busy = null, onidle, onforce, oncancel }: Props = $props();

	const title = $derived(`Update "${runner}"?`);
	const body = $derived(
		!listed
			? `This computer${version ? ` (v${version})` : ""} can't say what is running. Stopping it ends whatever is running.`
			: `Something is running on it. ${whenIdle ? "Update when idle waits for it to end, then updates. " : ""}Stop and update ends it now${turns ? "; agent turns resume after the update, terminals and background work do not" : "; terminals and background work do not start again by themselves"}.`,
	);
	const canWait = $derived(listed && whenIdle);
</script>

<!-- Before updating a busy runner: what runs, and whether to wait for it or stop it. -->
<ConfirmDialog {title} {body} confirmLabel={canWait ? "Update when idle" : "Stop and update"} busy={canWait ? busy === "idle" : busy === "force"} onconfirm={() => (canWait ? onidle() : onforce())} oncancel={() => !busy && oncancel()} data-runner-update-dialog="">
	{#if listed && (rows.length > 0 || hidden > 0)}
		<RunnerBusyList {rows} {hidden} />
	{/if}
	{#snippet extraActions()}
		{#if canWait}<Button variant="secondary" size="md" loading={busy === "force"} disabled={!!busy} onclick={() => onforce()}>Stop and update</Button>{/if}
	{/snippet}
</ConfirmDialog>
