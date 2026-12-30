<script lang="ts">
	import { ChannelHead, type Hue } from "@yard/shared/ui";

	interface Props {
		title: string;
		kind: "channel" | "dm" | "agent";
		description: string;
		hue: number;
		linked: boolean;
		here: number;
		pinned: number;
		client: boolean;
		phone: boolean;
	}

	let { title, kind, description, hue, linked, here, pinned, client, phone }: Props = $props();

	const PEOPLE = [
		{ id: "u1", name: "Alex Moreno" },
		{ id: "u2", name: "Hannah Lee" },
		{ id: "u3", name: "Sam Okafor" },
		{ id: "u4", name: "Ines Duarte" },
	];
	const noop = () => {};
</script>

<div style="width: 760px; border: 1px solid var(--line); border-radius: var(--r-3); background: var(--bg);">
	<ChannelHead
		{title}
		{kind}
		description={description || null}
		hue={hue || null}
		project={linked && hue ? { key: "SHED", name: "Shed", hue: hue as Hue } : null}
		links={linked ? [{ type: "issue", id: "SHED-41", title: "Fix the roof drain" }] : []}
		members={kind === "agent" ? [] : PEOPLE}
		here={PEOPLE.slice(0, here)}
		{pinned}
		client={client ? "Fjord Bikes" : null}
		onback={phone ? noop : undefined}
		onpinned={noop}
		onfiles={noop}
		onmembers={noop}
		onmenu={noop}
	/>
</div>
