<script lang="ts">
	import { ReferencePicker, nextPickerKind, pickerShown, type PickerEntry, type PickerKind } from "@yard/shared/ui";
	let { empty = false }: { empty?: boolean } = $props();

	const ENTRIES: PickerEntry[] = [
		{ id: "d1", kind: "docs", group: "Docs", icon: "file-text", label: "Launch plan", meta: "Doc · edited by Mara 2h ago", preview: { title: "Launch plan", meta: "Doc · 6 sections · edited by Mara 2h ago", blocks: [{ heading: "Pricing", text: "The new prices go live on the 16th. Checkout shows them from the first visit." }, { heading: "Rollout", text: "EU first, then everyone a day later." }], chipsLabel: "Sections", chips: ["Goals", "Pricing", "Rollout", "Risks"], access: "People in #launch can open it." } },
		{ id: "d2", kind: "docs", group: "Docs", icon: "file-text", label: "Launch plan › Pricing", meta: "Doc section", preview: { title: "Pricing", meta: "Section of Launch plan", blocks: [{ text: "The new prices go live on the 16th." }], access: "People in #launch can open it." } },
		{ id: "t1", kind: "tasks", group: "Tasks", icon: "circle-check", prefix: "T-51", label: "Launch checklist", meta: "Task · Jonas", status: { label: "In progress", tone: "info" }, preview: { title: "T-51 Launch checklist", meta: "Task · Jonas · due 16 Dec", blocks: [{ text: "Everything that has to be true before the switch." }] } },
		{ id: "t2", kind: "tasks", group: "Tasks", icon: "circle-check", prefix: "T-44", label: "Launch pricing copy", meta: "Task · Mara", status: { label: "Done", tone: "done" } },
		{ id: "p1", kind: "prs", group: "Pull requests · atlas", icon: "git-pull-request", prefix: "#445", label: "Launch banner", meta: "Pull request · alex", status: { label: "Open", tone: "ok" } },
		{ id: "m1", kind: "messages", group: "Messages", icon: "message-circle", label: "“Launch moves to the 16th”", meta: "Mara Lind in #launch · Tue" },
	];

	let kind = $state<PickerKind | "all">("all"); // ui-state: the story's tab
	let active = $state(0); // ui-state: the story's highlighted row
	const entries = $derived(empty ? [] : ENTRIES);

	function keydown(event: KeyboardEvent): void {
		const n = pickerShown(entries, kind).length;
		if (event.key === "ArrowDown") active = (active + 1) % Math.max(n, 1);
		else if (event.key === "ArrowUp") active = (active - 1 + n) % Math.max(n, 1);
		else if (event.key === "Tab") ((kind = nextPickerKind(entries, kind)), (active = 0));
		else return;
		event.preventDefault();
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div class="relative mt-[460px] w-full max-w-[760px]" tabindex="0" role="application" onkeydown={keydown}>
	<ReferencePicker query="launch" {entries} {kind} {active} id="story-picker" onkind={(k) => ((kind = k), (active = 0))} onpick={() => {}} onhover={(i) => (active = i)} />
	<div class="rounded-(--r-2) border border-accent bg-(--panel) px-3 py-2 text-(length:--text-md)/(--lh) text-fg">Let's ship it with @launch</div>
</div>
