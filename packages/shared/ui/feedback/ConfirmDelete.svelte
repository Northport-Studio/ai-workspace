<script lang="ts">
	import ConfirmDialog from "../controls/ConfirmDialog.svelte";

	interface Props {
		/** Pane's delete confirmation: drawn only while open. */
		open: boolean;
		/** What goes: "report.pdf", "the Billing project". */
		name: string;
		/** Instead of the default line ("This removes … for everyone in the project. You can not undo this."). */
		detail?: string;
		/** The delete is in flight: the button spins and both buttons lock. */
		busy?: boolean;
		onconfirm: () => void;
		oncancel: () => void;
		[key: `data-${string}`]: string | undefined;
	}

	let { open, name, detail, busy = false, onconfirm, oncancel, ...data }: Props = $props();
</script>

{#if open}
	<ConfirmDialog
		{...data}
		title="Delete {name}?"
		body={detail ?? `This removes ${name} for everyone in the project. You can not undo this.`}
		confirmLabel="Delete {name}"
		tone="danger"
		{busy}
		{onconfirm}
		{oncancel}
	/>
{/if}
