<script lang="ts" module>
	/** One heading of the sheet and its shortcuts, `keys` as this machine writes them (`⇧A`, `Ctrl Z`). */
	export interface ShortcutGroup {
		group: string;
		items: { label: string; keys: string }[];
	}
</script>

<script lang="ts">
	import Modal from "../Modal.svelte";
	import DialogBody from "../controls/DialogBody.svelte";
	import DialogHeader from "../controls/DialogHeader.svelte";

	interface Props {
		groups: ShortcutGroup[];
		onclose: () => void;
	}

	let { groups, onclose }: Props = $props();
</script>

<Modal width={520} label="Keyboard shortcuts" sheet {onclose}>
	<div class="contents" data-dialog="shortcuts">
		<DialogHeader title="Keyboard shortcuts" description="They work while the board has focus, not while you type in a note or a field." />
		<DialogBody class="gap-4 pb-5 pt-2.5">
			{#each groups as group (group.group)}
				<section class="flex flex-col gap-0.5">
					<h3 class="m-0 pb-1 text-small font-medium text-fg-muted">{group.group}</h3>
					{#each group.items as item (item.label + item.keys)}
						<div class="flex items-center justify-between gap-4 border-b border-line py-1.5 last:border-b-0" data-shortcut={item.keys}>
							<span class="text-body text-fg">{item.label}</span>
							<kbd class="flex-none rounded-control border border-line bg-surface px-1.5 py-0.5 font-mono text-small text-fg">{item.keys}</kbd>
						</div>
					{/each}
				</section>
			{/each}
		</DialogBody>
	</div>
</Modal>
