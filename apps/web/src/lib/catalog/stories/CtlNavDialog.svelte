<script lang="ts">
	import { Button, DialogBody, DialogFooter, DialogHeader, Select, TextField, Toggle } from "@yard/shared/ui";

	let {
		kind = "DialogHeader",
		title = "Write spec",
		description = "",
		justify = "end",
		name = "Asset library",
		autoDelete = true,
	}: { kind?: string; title?: string; description?: string; justify?: string; name?: string; autoDelete?: boolean } = $props();

	let runner = $state("yard-standard");
	let on = $state(true);
	$effect(() => {
		on = autoDelete;
	});
	const RUNNERS = [
		{ value: "northport-gpu-01", label: "northport-gpu-01, organization, RTX 4090", hint: "Online" },
		{ value: "yard-standard", label: "yard-standard, official", hint: "Online" },
		{ value: "yard-server-01", label: "yard-server-01, organization", hint: "Offline", disabled: true },
	];
</script>

<div class="flex max-w-[520px] flex-col overflow-hidden rounded-(--r-3) border border-line-strong bg-(--panel)">
	{#if kind === "DialogHeader"}
		<DialogHeader {title} description={description || undefined} />
	{:else if kind === "DialogFooter"}
		<DialogFooter justify={justify as "end"}>
			{#if justify === "between"}
				<Button variant="secondary" size="sm">Copy link</Button>
				<Button variant="primary" size="sm">Done</Button>
			{:else}
				<Button variant="ghost" size="sm">Cancel</Button>
				<Button variant="primary" size="sm">Create project</Button>
			{/if}
		</DialogFooter>
	{:else}
		<DialogHeader {title} />
		<DialogBody>
			<TextField label="Name" size="sm" value={name} />
			<Select label="Computer" full value={runner} options={RUNNERS} onchange={(v) => (runner = v)} />
			<div class="flex items-center gap-[12px] rounded-(--r-3) bg-bg px-[12px] py-[10px]">
				<div class="flex flex-1 flex-col gap-[2px]">
					<span class="text-(length:--text-sm)/(--lh)">Delete project worktrees when done</span>
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Branches stay on the remote; files stay in storage for the org retention period</span>
				</div>
				<Toggle checked={on} label="Delete project worktrees when done" onchange={(v) => (on = v)} />
			</div>
		</DialogBody>
		<DialogFooter><Button variant="primary" size="sm">Save</Button></DialogFooter>
	{/if}
</div>
