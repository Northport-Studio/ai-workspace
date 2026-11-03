<script lang="ts">
	import { AttachmentTable, KEPT_AS_WORDS, type AttachmentTableRow } from "@yard/shared/ui";

	let { changed = true }: { changed?: boolean } = $props();
	const options = (["live", "copy", "link"] as const).map((value) => ({ value, label: KEPT_AS_WORDS[value] }));
	const rows = $derived<AttachmentTableRow[]>([
		{ key: "doc", ref: { kind: "doc", id: "doc_1" }, label: "Upload limits", keptAs: "Live", keptValue: "live", keptOptions: options, since: "Same" },
		{ key: "png", ref: { kind: "file", id: "uploads/failed.png" }, label: "failed-uploads-by-size.png", depth: 1, keptAs: "Copy", since: "Same" },
		{ key: "ts", ref: { kind: "file", id: "src/uploads.ts" }, label: "src/routes/uploads.ts", depth: 1, keptAs: "At 914eb38", since: changed ? "Changed" : "Same", sinceTone: changed ? "warn" : "muted", update: changed },
		{ key: "project", ref: { kind: "project", id: "c1" }, label: "Chunked uploads spike", depth: 1, keptAs: "Link", since: "Closed" },
		{ key: "link:doc:doc_2", ref: { kind: "doc", id: "doc_2" }, label: "Navigation guidelines", group: "Docs", keptAs: "Link", since: "" },
		{ key: "link:doc:doc_3", ref: { kind: "doc", id: "doc_3" }, label: "Accessibility checklist", group: "Docs", keptAs: "Link", since: "" },
	]);
</script>

<div class="w-[640px] max-w-full"><AttachmentTable {rows} onupdate={() => {}} onkept={() => {}} /></div>
