<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** Something that can be attached: its entity key (`doc:<id>`, `task:<id>`), what it is called, and its kind. */
	export interface AttachItem {
		key: string;
		title: string;
		/** The kind in a word: "Doc", "Task", "Repo". */
		label: string;
		icon: IconName;
		/** A heading it is listed under: "Docs", "Tasks". */
		group?: string;
	}
</script>

<script lang="ts">
	/*
	 * Attach something to a doc, task, cycle, project or calendar entry: a dialog with a searchable list of what the
	 * workspace has. Props in, callbacks out; what is attached already is shown but cannot be picked again.
	 */
	import Modal from "../Modal.svelte";
	import DialogHeader from "../controls/DialogHeader.svelte";
	import Picker, { type PickerItem } from "../resource/Picker.svelte";

	interface Props {
		items: AttachItem[];
		/** What it is attached to, for the title: "Attach to Ship the checkout page". */
		target?: string;
		/** Keys attached already. */
		attached?: readonly string[];
		/** The key being attached: it spins, and nothing else can be picked meanwhile. */
		busyKey?: string | null;
		error?: string | null;
		loading?: boolean;
		onpick: (item: AttachItem) => void;
		onclose: () => void;
	}

	let { items, target, attached = [], busyKey = null, error = null, loading = false, onpick, onclose }: Props = $props();

	const rows = $derived(
		items.map((item): PickerItem => {
			const done = attached.includes(item.key);
			return { value: item.key, label: item.title, meta: done ? "Attached" : item.label, icon: item.icon, group: item.group, disabled: done, mark: true, data: { "data-attach-key": item.key } };
		}),
	);
</script>

<Modal label="Attach" width={460} sheet align="top" {onclose} data-attach-picker="">
	<DialogHeader title={target ? `Attach to ${target}` : "Attach"} description="Docs, files, repositories, tasks and more." />
	<div class="px-2 pb-3">
		<Picker
			inline
			search
			focusSearch
			label="What to attach"
			placeholder="Search to attach"
			items={rows}
			busyId={busyKey}
			{error}
			{loading}
			empty="Nothing matches"
			{onclose}
			onchange={(key) => {
				const item = items.find((one) => one.key === key);
				if (item) onpick(item);
			}}
		/>
	</div>
</Modal>
