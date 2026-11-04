<script lang="ts">
	import {
		Avatar,
		AvatarStack,
		Button,
		ConfirmDialog,
		Checkbox,
		DialogHeader,
		Icon,
		IconButton,
		ICON_NAMES,
		Logo,
		Modal,
		Spinner,
		Status,
		Tag,
		TextArea,
		TextField,
		Toggle,
	} from "@yard/shared/ui";
	import Demo from "../Demo.svelte";

	let text = $state("Asset library");
	let slug = $state("northport");
	let area = $state("");
	let checked = $state(true);
	let on = $state(true);
	let modal = $state(false);
	let windows = $state<number[]>([]);

	const people = [
		{ id: "u1", name: "Hannah Lee" },
		{ id: "u2", name: "Sam Ortiz" },
		{ id: "u3", name: "Alex Kim" },
		{ id: "u4", name: "Priya Nair" },
		{ id: "u5", name: "Jo Park" },
	];
</script>















<!-- Overlays portal to the page: they open once, outside the two themed copies. -->
{#each windows as n (n)}
	<Modal label="Window {n}" modal={false} draggable resizable width={420} height={260} onclose={() => (windows = windows.filter((other) => other !== n))}>
		<DialogHeader title="Window {n}" description="Drag me by this header, resize me from any edge. I never leave the screen by more than half." />
		<div class="flex-1 p-5 text-body text-fg-muted">Closing and opening again starts centred.</div>
	</Modal>
{/each}
{#if modal}
	<ConfirmDialog title={'Delete project "Billing banner copy"?'} body="Its worktrees and project shell are removed. Linked blocks stay on the workspace canvas." confirmLabel="Delete project" tone="danger" onconfirm={() => (modal = false)} oncancel={() => (modal = false)} />
{/if}
