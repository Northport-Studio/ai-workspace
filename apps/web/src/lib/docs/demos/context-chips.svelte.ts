import type { ContextChip } from "@yard/shared/ui";

export interface SampleBlock {
	id: string;
	label: string;
	kind: string;
}

/** Sample blocks to point the agent at; nothing is sent anywhere. */
export const BLOCKS: SampleBlock[] = [
	{ id: "ds", label: "Design system", kind: "Group" },
	{ id: "spec", label: "Bulk select spec", kind: "Note" },
	{ id: "repo", label: "northport/atlas", kind: "Repository" },
	{ id: "grid", label: "src/assets/Grid.tsx", kind: "File" },
	{ id: "sketch", label: "selection-sketch.png", kind: "Image" },
];

/**
 * How the chat's context works, on sample data: the selected blocks become chips, and with nothing selected the
 * message goes alone. The real chat is `apps/web/src/lib/chat`.
 */
export class ContextChipsDemo {
	selected = $state<string[]>(["ds"]);
	message = $state("Build the bulk-select bar using the components in the design system.");
	said = $state("Click blocks to select them: they become the chips the agent gets with your message.");

	chips = $derived<ContextChip[]>(this.selected.map((id) => ({ id, label: BLOCKS.find((b) => b.id === id)!.label })));

	toggle(id: string) {
		this.selected = this.selected.includes(id) ? this.selected.filter((s) => s !== id) : [...this.selected, id];
		this.said = this.selected.length ? `The agent will get ${this.selected.length} selected block${this.selected.length === 1 ? "" : "s"}.` : "Nothing selected: the agent gets no blocks.";
	}

	send() {
		const names = this.selected.map((id) => BLOCKS.find((b) => b.id === id)!.label);
		this.said = names.length ? `Sent with ${names.join(", ")}.` : "Sent with no blocks as context.";
	}

	reset() {
		this.selected = ["ds"];
		this.message = "Build the bulk-select bar using the components in the design system.";
		this.said = "Click blocks to select them: they become the chips the agent gets with your message.";
	}
}
