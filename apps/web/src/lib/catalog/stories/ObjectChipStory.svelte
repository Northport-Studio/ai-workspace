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
		size?: "md" | "lg";
		/** Pane's `.is-dragging` look, as the source chip has while its ghost moves. */
		dragging?: boolean;
	}

	let { type, id, title, state, project, hue, selected, removable, show, size = "md", dragging = false }: Props = $props();
</script>

<ObjectChip
	{type}
	id={id || undefined}
	title={title || undefined}
	{state}
	project={project ? { key: project, hue: hue as Hue } : undefined}
	{selected}
	{size}
	class={dragging ? "is-dragging" : undefined}
	show={show || undefined}
	onremove={removable ? () => {} : undefined}
/>
