<script lang="ts">
	import { ObjectChip, type Hue, type ObjectState, type ObjectType } from "@yard/shared/ui";

	interface Props {
		type: ObjectType;
		id: string;
		title: string;
		state: ObjectState;
		project: string;
		hue: number;
		selected: boolean;
		removable: boolean;
		show: "" | "hover" | "pressed" | "focus";
	}

	let { type, id, title, state, project, hue, selected, removable, show }: Props = $props();
</script>

<ObjectChip
	{type}
	id={id || undefined}
	title={title || undefined}
	{state}
	project={project ? { key: project, hue: hue as Hue } : undefined}
	{selected}
	show={show || undefined}
	onremove={removable ? () => {} : undefined}
/>
