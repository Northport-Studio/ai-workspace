<script lang="ts">
	import { PlaceComposer, type ChatRoomKind, type PlaceRoom, type WorkRef } from "@yard/shared/ui";

	let { kind = "project", droppable = true, disabled = false }: { kind?: ChatRoomKind; droppable?: boolean; disabled?: boolean } = $props();

	const ROOMS: Record<ChatRoomKind, PlaceRoom> = {
		workspace: { kind: "workspace", tag: "Workspace", id: null, name: "Asset library", placeholder: "Ask about the workspace…", reads: { what: "the whole workspace", after: ". Not a project's or a block's chat." } },
		project: { kind: "project", tag: "Project", id: "ctr_1", name: "Undo for bulk delete", placeholder: "Message the Undo for bulk delete project…", reads: { what: "this project", after: ": 2 repositories." } },
		doc: { kind: "doc", tag: "Doc", id: "doc_1", name: "Pricing notes", placeholder: "Ask about Pricing notes…", reads: { what: "this doc", after: " and what it references." } },
		prototype: { kind: "prototype", tag: "Prototype", id: "blk_1", name: "Bulk select", placeholder: "Ask for the next round…", reads: { what: "this prototype", after: ": round 2." } },
		canvas: { kind: "canvas", tag: "Canvas", id: "sht_1", name: "Dev canvas", placeholder: "Ask about the Dev canvas…", reads: { what: "this canvas", after: "." } },
		goal: { kind: "goal", tag: "Goal", id: "goal_1", name: "Faster checkout", placeholder: "Ask the goal's agent…", reads: { what: "this goal", after: "." } },
	};
	let value = $state("");
	let chips = $state<WorkRef[]>([]);
</script>

<div class="w-[420px] max-w-full">
	<PlaceComposer
		room={ROOMS[kind]}
		chips={chips.map((ref) => ({ id: ref.id, label: ref.label, icon: "file-text" }))}
		{value}
		{droppable}
		{disabled}
		attach={{ items: [{ id: "doc_2", label: "Launch plan", icon: "file-text", badge: "Doc", inPlace: false }], refOf: (id) => (id === "doc_2" ? { kind: "doc", id, label: "Launch plan" } : null) }}
		onscreenshot={() => {}}
		onrepository={() => {}}
		onrefs={(refs) => (chips = [...chips, ...refs])}
		oninput={(next) => (value = next)}
		onsend={() => (value = "")}
		attachments={[]}
		onattach={() => {}}
		onremoveattachment={() => {}}
		onremovechip={(id) => (chips = chips.filter((ref) => ref.id !== id))}
	/>
</div>
