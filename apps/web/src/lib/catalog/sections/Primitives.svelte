<script lang="ts">
	import {
		Avatar,
		AvatarStack,
		Button,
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

<Demo name="Button" note="primary, secondary, ghost and danger; sm 32px, md 36px, lg 44px; loading and disabled">
	<Button variant="primary" size="lg">Create workspace</Button>
	<Button variant="primary">Start work</Button>
	<Button variant="primary" size="sm">Write spec</Button>
	<Button variant="secondary">Open the demo</Button>
	<Button variant="secondary" size="sm">Add repository</Button>
	<Button variant="ghost">Cancel</Button>
	<Button variant="ghost" size="sm">Show more</Button>
	<Button variant="danger">Delete project</Button>
	<Button variant="danger" size="sm">Stop</Button>
	<Button variant="primary" loading>Saving</Button>
	<Button variant="secondary" disabled>Push branch</Button>
</Demo>

<Demo name="IconButton" note="32px, named by its label; the tooltip shows the label and shortcut">
	<IconButton label="Hide sidebar" shortcut="⌘B" variant="outline"><Icon name="panel-left" size={16} /></IconButton>
	<IconButton label="Workspace settings" variant="outline"><Icon name="gear" size={16} /></IconButton>
	<IconButton label="Show the panel" active variant="outline"><Icon name="panel-right" size={16} /></IconButton>
	<IconButton label="Close"><Icon name="close" size={16} /></IconButton>
</Demo>

<Demo name="Icon" note="inline set, no icon package; 16 inline, 20 default">
	{#each ICON_NAMES as name (name)}
		<span class="flex w-20 flex-col items-center gap-1.5 text-fg-muted">
			<Icon {name} size={20} />
			<span class="font-mono text-small text-fg-muted">{name}</span>
		</span>
	{/each}
</Demo>

<Demo name="TextField" note="label, prefix, mono, hint, error" column>
	<div class="grid max-w-[720px] grid-cols-1 gap-3.5 sm:grid-cols-2">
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
	<Checkbox {checked} label="Mount repository" onchange={(v) => (checked = v)} />
	<Checkbox checked={false} label="Off" />
	<span class="rounded-panel bg-surface p-2.5"><Checkbox checked tone="paper" label="Criterion met" /></span>
	<span class="rounded-panel bg-surface p-2.5"><Checkbox checked={false} tone="paper" label="Criterion open" /></span>
</Demo>

<Demo name="Toggle">
	<Toggle checked={on} label="Delete worktrees when done" onchange={(v) => (on = v)} />
	<Toggle checked={false} label="Off" />
	<Toggle checked label="Disabled" disabled />
</Demo>

<Demo name="Status" note="a word and an icon in a status colour: a chip, plain on a row, or the icon alone where there is no room">
	<Status label="Online" tone="ok" />
	<Status label="Needs input" tone="warn" />
	<Status label="Failed" tone="danger" />
	<Status label="Working" tone="info" />
	<Status label="Draft" tone="neutral" />
	<Status label="Done" tone="ok" variant="plain" />
	<Status label="Waiting" tone="warn" variant="plain" />
	<Status label="Offline" tone="danger" variant="plain" />
	<Status label="Writing spec" tone="info" variant="plain" />
	<Status label="Stopped" tone="neutral" variant="plain" />
	<Status label="Merged" tone="ok" variant="icon" />
	<Status label="Conflict" tone="danger" variant="icon" title="Two changes touch the same lines" />
</Demo>

<Demo name="Tag" note="a neutral kind label in sentence case">
	<Tag>Repository</Tag>
	<Tag>Project</Tag>
	<Tag>File, read-only</Tag>
	<Tag>In 2 projects</Tag>
	<Tag>Owner</Tag>
	<Tag>R2</Tag>
</Demo>

<Demo name="Spinner">
	<Spinner />
	<Spinner size={16} />
</Demo>

<Demo name="Avatar" note="people are circles, orgs and workspaces are squares; a workspace's logo, and its initials when the picture does not load">
	<Avatar name="Alex Kim" />
	<Avatar name="Hannah Lee" />
	<Avatar name="Sam Ortiz" size={24} />
	<Avatar name="Northport" square accent letters={1} />
	<Avatar name="Halcyon Labs" square letters={1} size={24} />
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

<Demo name="Modal" note="scrim, Escape, focus trap. As a window (modal={false} draggable resizable) several open at once and a click raises one">
	<div class="flex gap-2">
		<Button variant="secondary" onclick={() => (modal = true)}>Open dialog</Button>
		<Button variant="secondary" onclick={() => (windows = [...windows, (windows.at(-1) ?? 0) + 1])}>Open a window</Button>
	</div>
</Demo>

<!-- Overlays portal to the page: they open once, outside the two themed copies. -->
{#each windows as n (n)}
	<Modal label="Window {n}" modal={false} draggable resizable width={420} height={260} onclose={() => (windows = windows.filter((other) => other !== n))}>
		<DialogHeader title="Window {n}" description="Drag me by this header, resize me from any edge. I never leave the screen by more than half." />
		<div class="flex-1 p-5 text-body text-fg-muted">Closing and opening again starts centred.</div>
	</Modal>
{/each}
{#if modal}
	<Modal label="Example dialog" width={460} onclose={() => (modal = false)}>
		<div class="flex flex-col gap-2 p-5">
			<span class="text-h3 font-semibold">Delete project "Billing banner copy"?</span>
			<span class="text-body text-fg">Its worktrees and project shell are removed. Linked blocks stay on the workspace canvas.</span>
		</div>
		<div class="flex justify-end gap-2 border-t border-line px-5 py-3">
			<Button variant="ghost" onclick={() => (modal = false)}>Cancel</Button>
			<Button variant="danger" onclick={() => (modal = false)}>Delete project</Button>
		</div>
	</Modal>
{/if}
