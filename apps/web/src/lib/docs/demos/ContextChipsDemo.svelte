<script lang="ts">
	import { Composer, ResourceChip } from "@yard/shared/ui";
	import { BLOCKS, ContextChipsDemo } from "./context-chips.svelte.ts";
	import DemoFrame from "./DemoFrame.svelte";

	const demo = new ContextChipsDemo();
</script>

<DemoFrame title="Pointing the agent at blocks" said={demo.said} onreset={() => demo.reset()}>
	<div class="grid gap-[10px] min-[560px]:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
		<ul class="m-0 flex list-none flex-col gap-[6px] rounded-(--r-3) bg-bg p-[10px]" aria-label="Sample blocks">
			{#each BLOCKS as block (block.id)}
				{@const on = demo.selected.includes(block.id)}
				<li class="flex items-center gap-[6px]">
					<button
						type="button"
						aria-pressed={on}
						class="flex min-w-0 flex-1 items-center gap-[8px] rounded-(--r-3) border px-[10px] py-[7px] text-left text-(length:--text-sm)/(--lh) {on ? 'border-accent-text bg-(--panel) text-fg' : 'border-line bg-(--panel) text-(--text-2) hover:text-fg'}"
						onclick={() => demo.toggle(block.id)}
					>
						<span class="flex-none font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{block.kind}</span>
						<span class="min-w-0 truncate">{block.label}</span>
					</button>
				</li>
			{/each}
		</ul>
		<div class="flex min-w-0 flex-col justify-end gap-[8px] rounded-(--r-3) bg-bg p-[10px]">
			<div class="flex flex-wrap items-center gap-[5px]">
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Context:</span>
					{#each demo.chips as chip (chip.id)}
						<ResourceChip label={chip.label} removable removeLabel="Remove {chip.label} from context" onremove={() => demo.toggle(chip.id)} />
					{:else}
						<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">nothing selected · select blocks to give context</span>
					{/each}
				</div>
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
