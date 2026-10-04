<script lang="ts">
	import { Composer, ContextChips } from "@yard/shared/ui";
	import { BLOCKS, ContextChipsDemo } from "./context-chips.svelte.ts";
	import DemoFrame from "./DemoFrame.svelte";

	const demo = new ContextChipsDemo();
</script>

<DemoFrame title="Pointing the agent at blocks" said={demo.said} onreset={() => demo.reset()}>
	<div class="grid gap-[10px] min-[560px]:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
		<ul class="m-0 flex list-none flex-col gap-[6px] rounded-[10px] bg-bg p-[10px]" aria-label="Sample blocks">
			{#each BLOCKS as block (block.id)}
				{@const on = demo.selected.includes(block.id)}
				{@const pinned = demo.pinned.includes(block.id)}
				<li class="flex items-center gap-[6px]">
					<button
						type="button"
						aria-pressed={on}
						class="flex min-w-0 flex-1 items-center gap-[8px] rounded-[8px] border px-[10px] py-[7px] text-left text-[12.5px] {on ? 'border-accent bg-surface-2 text-fg' : 'border-line bg-surface text-fg-3 hover:text-fg'}"
						onclick={() => demo.toggle(block.id)}
					>
						<span class="flex-none font-mono text-[10px] tracking-[.05em] text-fg-5">{block.kind}</span>
						<span class="min-w-0 truncate">{block.label}</span>
					</button>
					<button
						type="button"
						aria-pressed={pinned}
						title={pinned ? "Unpin" : "Pin: always in the context"}
						class="flex-none rounded-[6px] px-[7px] py-[6px] font-mono text-[11px] {pinned ? 'text-accent' : 'text-fg-6 hover:text-fg-3'}"
						onclick={() => demo.togglePin(block.id)}>{pinned ? "PINNED" : "PIN"}</button
					>
				</li>
			{/each}
		</ul>
		<div class="flex min-w-0 flex-col justify-end gap-[8px] rounded-[10px] bg-bg p-[10px]">
			<ContextChips chips={demo.chips} emptyText={demo.pinned.length ? `${demo.pinned.length} pinned · select blocks to add` : "nothing selected · select blocks to give context"} pinned={demo.pinned.length} onremove={(id) => demo.toggle(id)} />
			<Composer
				value={demo.message}
				placeholder="Ask the agent…"
				working={false}
				modelLabel="Claude Opus · High"
				attachments={[]}
				oninput={(v) => (demo.message = v)}
				onsend={() => demo.send()}
				onstop={() => {}}
				onattach={() => {}}
				onremoveattachment={() => {}}
				onpickmodel={() => {}}
			/>
		</div>
	</div>
</DemoFrame>
