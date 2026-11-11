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















<!-- The states sheet: every state of the main controls, still, as docs/design/tokens.md (States) describes them. -->
{#snippet stateRow(name: string, variant: "primary" | "secondary")}
	<tr>
		<td class="pr-2 text-small text-fg-muted">{name}</td>
		<td class="px-1.5 py-2"><Button {variant}>Start</Button></td>
		<td class="px-1.5 py-2"><Button {variant} show="hover">Start</Button></td>
		<td class="px-1.5 py-2"><Button {variant} show="pressed">Start</Button></td>
		<td class="px-1.5 py-2"><Button {variant} show="focus">Start</Button></td>
		<td class="px-1.5 py-2"><Button {variant} disabled>Start</Button></td>
		<td class="px-1.5 py-2"><Button {variant} loading>Starting</Button></td>
	</tr>
{/snippet}

<Demo name="Button" note="All states: hover and press change colour only; disabled is half strength, a disabled main button a flat neutral fill" column>
	{#snippet children()}
		<table class="border-collapse text-left" data-states="button">
			<thead>
				<tr class="text-small text-fg-muted">
					<th></th>
					{#each ["Default", "Hover", "Pressed", "Focus", "Disabled", "Loading"] as head (head)}<th class="px-1.5 pb-1 font-medium">{head}</th>{/each}
				</tr>
			</thead>
			<tbody>
				{@render stateRow("Primary", "primary")}
				{@render stateRow("Secondary", "secondary")}
			</tbody>
		</table>
	{/snippet}
</Demo>

<Demo name="Checkbox" note="4px corners, never a radio; mixed for a partial selection" column>
	{#snippet children()}
		<table class="border-collapse text-left" data-states="checkbox">
			<thead>
				<tr class="text-small text-fg-muted">
					<th></th>
					{#each ["Off", "On", "Mixed", "Focus", "Disabled"] as head (head)}<th class="px-1.5 pb-1 font-medium">{head}</th>{/each}
				</tr>
			</thead>
			<tbody>
				<tr>
					<td class="pr-2 text-small text-fg-muted">Checkbox</td>
					<td class="px-1.5 py-2"><Checkbox checked={false} label="Off" /></td>
					<td class="px-1.5 py-2"><Checkbox {checked} label="On" onchange={(v) => (checked = v)} /></td>
					<td class="px-1.5 py-2"><Checkbox checked={false} mixed label="Mixed" /></td>
					<td class="px-1.5 py-2"><Checkbox checked label="Focus" show="focus" /></td>
					<td class="px-1.5 py-2"><Checkbox checked={false} disabled label="Disabled" /></td>
				</tr>
			</tbody>
		</table>
	{/snippet}
</Demo>

<Demo name="Status" note="icon and word, one token each; on the current (lichen) row they take its dark text">
	{#snippet children()}
		<Status variant="plain" tone="warn" label="Needs you" />
		<Status variant="plain" tone="ok" icon="loader" label="Working" />
		<Status variant="plain" tone="ok" label="Ready to review" />
		<Status variant="plain" tone="neutral" label="Draft" />
		<Status variant="plain" tone="danger" label="Failed" />
		<span class="flex h-8 items-center gap-2 rounded-control bg-accent px-2 text-small font-semibold text-accent-contrast">Current row <Status variant="plain" tone="ok" label="Ready" /></span>
	{/snippet}
</Demo>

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
