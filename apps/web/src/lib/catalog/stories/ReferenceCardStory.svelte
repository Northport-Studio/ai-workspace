<script lang="ts">
	import { ReferenceCard } from "@yard/shared/ui";
	let { loading = false, missing = false }: { loading?: boolean; missing?: boolean } = $props();
</script>

<div class="flex max-w-[460px] flex-col gap-2">
	<ReferenceCard kind="pr" icon="git-pull-request" kindLabel="Pull request · atlas" title="#445 Right-click context menu" href="#pr" external state={{ label: "Open", tone: "ok" }} details={["alex", "+120 −30", "3 comments"]} action={{ label: "Review", href: "#review" }} {loading} {missing} />
	<ReferenceCard kind="task" icon="circle-check" kindLabel="Task" title="Export queue stalls when a file is over 2 GB" href="#task" state={{ label: "Doing", tone: "info" }} details={["T-42", "Mia Chen", "Due 16 Dec"]} {loading} {missing} />
	<ReferenceCard kind="doc-section" icon="file-text" kindLabel="Doc section · Launch plan" title="Pricing" href="#doc" lines={["The new prices go live on the 16th.", "Checkout shows them from the first visit."]} {loading} {missing} />
</div>
