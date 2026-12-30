<script lang="ts">
	import { TabCard, type TabCardView } from "@yard/shared/ui";

	let { scenario = "project" }: { scenario?: string } = $props();
	const CARDS: Record<string, TabCardView> = {
		project: { title: "Resumable uploads for the big asset library", kind: "Project", icon: "layers", status: { label: "Working", tone: "info" }, facts: [{ label: "Repository", value: "northport/atlas · ctr/resumable-uploads", mono: true }] },
		file: { title: "uploader.ts", kind: "File", icon: "file", facts: [{ label: "Path", value: "src/upload/uploader.ts", mono: true }, { label: "Repository", value: "atlas", mono: true }, { label: "Branch", value: "main", mono: true }] },
		doc: { title: "Notes from the review", kind: "Doc", icon: "file-text", facts: [{ label: "Path", value: "docs/notes-from-the-review.md", mono: true }] },
		page: { title: "Feedback", kind: "Page", icon: "message-square-text", summary: "Ideas, problems and questions people sent through the feedback form.", facts: [{ label: "New", value: "3" }] },
	};
</script>

<div class="w-fit rounded-(--r-3) border border-line bg-(--panel) shadow-overlay"><TabCard {...CARDS[scenario] ?? CARDS.project!} /></div>
