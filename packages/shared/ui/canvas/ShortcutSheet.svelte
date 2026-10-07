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
		<DialogHeader title="Keyboard shortcuts" description="They work while the canvas has focus, not while you type in a note or a field." />
		<DialogBody class="gap-[16px] pb-[20px] pt-[10px]">
			{#each groups as group (group.group)}
				<section class="flex flex-col gap-[2px]">
					<h3 class="m-0 pb-[4px] font-mono text-[9.5px] font-medium tracking-[.05em] text-fg-4">{group.group.toUpperCase()}</h3>
					{#each group.items as item (item.label + item.keys)}
						<div class="flex items-center justify-between gap-[16px] border-b border-line-soft py-[6px] last:border-b-0" data-shortcut={item.keys}>
							<span class="text-[12.5px] text-fg-2">{item.label}</span>
							<kbd class="flex-none rounded-[5px] border border-line-soft bg-surface-3 px-[6px] py-[2px] font-mono text-[11px] text-fg">{item.keys}</kbd>
						</div>
					{/each}
				</section>
			{/each}
		</DialogBody>
	</div>
</Modal>
