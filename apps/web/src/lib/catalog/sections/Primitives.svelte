<script lang="ts">
	import {
		Avatar,
		AvatarStack,
		Badge,
		Button,
		Checkbox,
		DialogHeader,
		Icon,
		IconButton,
		ICON_NAMES,
		Logo,
		Modal,
		Pill,
		Spinner,
		StatusDot,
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

<Demo name="Button" note="variants × sizes; loading and disabled">
	<Button variant="primary">Create workspace</Button>
	<Button variant="primary">Start a workspace →</Button>
	<Button variant="secondary">Open the demo</Button>
	<Button variant="secondary">Add</Button>
	<Button variant="ghost">Cancel</Button>
	<Button variant="danger">Delete project</Button>
	<Button variant="danger" size="sm">Stop</Button>
	<Button variant="primary" size="sm">Sync to workspace</Button>
	<Button variant="primary" size="lg">Large</Button>
	<Button variant="primary" size="sm">Small</Button>
	<Button size="sm" variant="secondary">Extract</Button>
	<Button variant="primary" loading>Saving</Button>
	<Button variant="primary" disabled>Disabled</Button>
</Demo>

<Demo name="IconButton" note="30×30 outline; bare for close buttons">
	<IconButton label="Hide sidebar"><Icon name="panel-left" size={16} /></IconButton>
	<IconButton label="Workspace settings"><Icon name="gear" size={15} /></IconButton>
	<IconButton label="Active" active><Icon name="panel-right" size={16} /></IconButton>
	<IconButton label="Close" variant="bare"><Icon name="close" size={14} /></IconButton>
</Demo>

<Demo name="Icon" note="inline set, no icon package">
	{#each ICON_NAMES as name (name)}
		<span class="flex w-[76px] flex-col items-center gap-[6px] text-fg-muted">
			<Icon {name} size={18} />
			<span class="font-mono text-small text-fg-muted">{name}</span>
		</span>
	{/each}
</Demo>

<Demo name="TextField" note="label, prefix, mono, hint, error" column>
	<div class="grid max-w-[720px] grid-cols-2 gap-[14px]">
		<TextField label="Organization name" value={text} oninput={(v) => (text = v)} />
		<TextField label="URL" prefix="useyard.app/" mono value={slug} oninput={(v) => (slug = v)} />
		<TextField label="Email" type="email" placeholder="you@company.com" value="" hint="We send a 6-digit code." />
		<TextField label="Password" type="password" value="short" error="Use at least 10 characters." />
		<TextField size="sm" placeholder="Note (optional)" value="" />
		<TextField label="Disabled" value="yard-standard" disabled />
	</div>
</Demo>

<Demo name="TextArea" column>
	<div class="max-w-[520px]">
		<TextArea label="Instructions" rows={3} placeholder="What should this project do?" value={area} oninput={(v) => (area = v)} />
	</div>
</Demo>

<Demo name="Checkbox">
	<Checkbox {checked} label="Mount repo" onchange={(v) => (checked = v)} />
	<Checkbox checked={false} label="Off" />
	<Checkbox checked size={15} label="Small" />
	<span class="rounded-panel bg-surface p-[10px]"><Checkbox checked tone="paper" size={14} label="Criterion met" /></span>
	<span class="rounded-panel bg-surface p-[10px]"><Checkbox checked={false} tone="paper" size={14} label="Criterion open" /></span>
</Demo>

<Demo name="Toggle">
	<Toggle checked={on} label="Delete worktrees when done" onchange={(v) => (on = v)} />
	<Toggle checked={false} label="Off" />
	<Toggle checked label="Disabled" disabled />
</Demo>

<Demo name="Badge" note="kind labels">
	<Badge>REPO</Badge>
	<Badge tone="accent-solid">PROJECT</Badge>
	<Badge tone="accent-light">CONTEXT</Badge>
	<Badge tone="muted" size="xs">FILE · RO</Badge>
	<Badge tone="amber" size="xs">LOCAL EDIT</Badge>
	<Badge tone="accent-light">IN 2 PROJECTS</Badge>
	<Badge tone="paper-green" size="xs">A</Badge>
	<Badge tone="paper-amber" size="xs">M</Badge>
</Demo>

<Demo name="Pill" note="status in mono">
	<Pill tone="green">online</Pill>
	<Pill tone="amber">read-only</Pill>
	<Pill tone="red">offline</Pill>
	<Pill tone="official">OFFICIAL</Pill>
	<Pill tone="muted">ORG</Pill>
	<Pill tone="accent" round>WRITING SPEC</Pill>
	<Pill tone="amber" round>DRAFT</Pill>
	<Pill tone="accent" round>WORKING</Pill>
	<Pill tone="green" round>DONE</Pill>
</Demo>

<Demo name="StatusDot">
	<StatusDot tone="green" label="online" />
	<StatusDot tone="red" label="offline" />
	<StatusDot tone="amber" />
	<StatusDot tone="accent" size={7} halo label="agent running" />
	<StatusDot tone="muted" />
</Demo>

<Demo name="Spinner">
	<Spinner />
	<Spinner size={16} />
</Demo>

<Demo name="Avatar" note="people are circles, orgs and workspaces are squares; a workspace's logo, and its initials when the picture does not load">
	<Avatar name="Alex Kim" />
	<Avatar name="Hannah Lee" />
	<Avatar name="Sam Ortiz" size={22} />
	<Avatar name="Northport" square accent letters={1} />
	<Avatar name="Halcyon Labs" square letters={1} size={20} />
	<Avatar name="Asset library" square src="/icon-192.png" size={28} />
	<Avatar name="Broken logo" square src="/missing-logo.png" size={28} />
</Demo>

<Demo name="AvatarStack" note="presence in the header" surface="deep">
	<AvatarStack people={people.slice(0, 3)} />
	<AvatarStack {people} max={3} />
</Demo>

<Demo name="Logo">
	<Logo />
	<Logo markOnly />
</Demo>

<Demo name="Modal" note="scrim, Escape, focus trap · as a window: modal={false} draggable resizable, several at once, a click raises one">
	<div class="flex gap-[8px]">
		<Button variant="secondary" onclick={() => (modal = true)}>Open dialog</Button>
		<Button variant="secondary" onclick={() => (windows = [...windows, (windows.at(-1) ?? 0) + 1])}>Open a window</Button>
	</div>
	{#each windows as n (n)}
		<Modal label="Window {n}" modal={false} draggable resizable width={420} height={260} onclose={() => (windows = windows.filter((other) => other !== n))}>
			<DialogHeader title="Window {n}" description="Drag me by this header, resize me from any edge. I never leave the screen by more than half." />
			<div class="flex-1 p-[20px] text-small text-fg-muted">Closing and opening again starts centred.</div>
		</Modal>
	{/each}
	{#if modal}
		<Modal label="Example dialog" width={460} onclose={() => (modal = false)}>
			<div class="flex flex-col gap-[8px] p-[20px]">
				<span class="text-body font-semibold">Delete project "Billing banner copy"?</span>
				<span class="text-small text-fg">Its worktrees and project shell are removed. Linked blocks stay on the workspace canvas.</span>
			</div>
			<div class="flex justify-end gap-[8px] border-t border-line px-[20px] py-[12px]">
				<Button variant="ghost" size="sm" onclick={() => (modal = false)}>Cancel</Button>
				<Button variant="danger" size="sm" onclick={() => (modal = false)}>Delete project</Button>
			</div>
		</Modal>
	{/if}
</Demo>
