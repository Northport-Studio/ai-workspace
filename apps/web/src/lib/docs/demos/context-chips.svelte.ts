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
 * How the chat's context works, on sample data: the selected blocks become chips, pinned blocks always go along,
 * and with nothing selected only the pinned ones are the context. The real chat is `apps/web/src/lib/chat`.
 */
export class ContextChipsDemo {
	selected = $state<string[]>(["ds"]);
	pinned = $state<string[]>(["spec"]);
	message = $state("Build the bulk-select bar using the components in the design system.");
	said = $state("Click blocks to select them: they become the chips the agent gets with your message.");

	chips = $derived<ContextChip[]>(this.selected.map((id) => ({ id, label: BLOCKS.find((b) => b.id === id)!.label })));

	toggle(id: string) {
		this.selected = this.selected.includes(id) ? this.selected.filter((s) => s !== id) : [...this.selected, id];
		this.said = this.selected.length ? `The agent will get ${this.selected.length} selected block${this.selected.length === 1 ? "" : "s"}${this.pinned.length ? " and what is pinned" : ""}.` : this.pinned.length ? "Nothing selected: the agent gets only what is pinned." : "Nothing selected and nothing pinned: the agent gets no blocks.";
	}

	togglePin(id: string) {
		this.pinned = this.pinned.includes(id) ? this.pinned.filter((p) => p !== id) : [...this.pinned, id];
		this.said = this.pinned.includes(id) ? "Pinned: it goes along with every message, selected or not." : "Unpinned.";
	}

	send() {
		const names = [...new Set([...this.selected, ...this.pinned])].map((id) => BLOCKS.find((b) => b.id === id)!.label);
		this.said = names.length ? `Sent with ${names.join(", ")}.` : "Sent with no blocks as context.";
	}

	reset() {
		this.selected = ["ds"];
		this.pinned = ["spec"];
		this.message = "Build the bulk-select bar using the components in the design system.";
		this.said = "Click blocks to select them: they become the chips the agent gets with your message.";
	}
}
