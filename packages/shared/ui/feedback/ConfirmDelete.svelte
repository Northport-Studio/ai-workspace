<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One of the things that go, in the dialog's list (Pane's `.p-objlist`). */
	export interface DeleteObject {
		id: string;
		name: string;
		icon?: IconName;
		/** At the row's end: its size, its kind. */
		meta?: string;
	}
</script>

<script lang="ts">
	import ConfirmDialog from "../controls/ConfirmDialog.svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		/** Pane's delete confirmation: drawn only while open. */
		open: boolean;
		/** What goes: "report.pdf", "the Billing project". */
		name: string;
		/** Instead of the default line ("This removes … for everyone in the project. You can not undo this."). */
		detail?: string;
		/** The delete is in flight: the button spins and both buttons lock. */
		busy?: boolean;
		/** Several things go at once (three files): each is listed under the line, so nobody deletes blind. */
		objects?: DeleteObject[];
		onconfirm: () => void;
		oncancel: () => void;
		[key: `data-${string}`]: string | undefined;
	}

	let { open, name, detail, busy = false, objects = [], onconfirm, oncancel, ...data }: Props = $props();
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
	>
		{#if objects.length}
			<div class="p-objlist" role="list" aria-label="What is deleted">
				{#each objects as object (object.id)}
					<div class="p-row" role="listitem">
						<Icon name={object.icon ?? "file"} class="p-i" />
						<span class="p-row-title">{object.name}</span>
						{#if object.meta}<span class="p-row-meta">{object.meta}</span>{/if}
					</div>
				{/each}
			</div>
		{/if}
	</ConfirmDialog>
{/if}
