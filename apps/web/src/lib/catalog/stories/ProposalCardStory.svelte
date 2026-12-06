<script lang="ts">
	import { ProposalCard, type ProposalCardData } from "@yard/shared/ui";

	let { kind = "project", state = "proposed", changed = false, owner = false, byRule = false, editing = false, approveOpen = false }: { kind?: "project" | "change"; state?: string; changed?: boolean; owner?: boolean; byRule?: boolean; editing?: boolean; approveOpen?: boolean } = $props();

	const project = { title: "History page", description: "A page listing past exports, with filters by date and person.", repos: [{ repo: "web", checkout: "worktree", branch: "history-page" }], context: ["T-44 Export history", "doc Roadmap › Exports", "the last 8 messages"], cycle: "Cycle 12", task: "T-44", reviewers: ["Sam Ruiz", "Mia Chen"], agent: "Claude · alex@northport.dev" };
	const before = { ...project, repos: [{ repo: "web", checkout: "worktree", branch: "history" }], reviewers: ["Sam Ruiz"] };
	const change = { containerId: "ctr_1", title: "Add an empty state", what: "spec", summary: "When nobody exported yet, the page says so and links to Export.", diff: "## History page\n- Shows past exports.\n+ Shows past exports; with none, an empty state links to Export." };

	const data: ProposalCardData = $derived({
		id: "prp_1",
		kind,
		state,
		payload: kind === "project" ? project : { ...change, ...(state === "cancelled" ? { undone: true } : {}) },
		previous: changed && kind === "project" ? before : null,
		askedBy: { id: "u_alex", name: "Alex Kim" },
		owner: kind === "change" ? { id: "u_mia", name: "Mia Chen" } : null,
		mayConfirm: kind === "project" && state === "proposed",
		mayDecide: kind === "change" && state === "proposed" && owner,
		mayUndo: kind === "change" && state === "applied" && owner,
		byRule: state === "applied" && byRule,
		project: state === "confirmed" || kind === "change" ? { id: "ctr_1", title: "History page", state: state === "confirmed" ? "working" : "ready", branch: "ctr/history-page", href: "#project" } : null,
	});
</script>

<ProposalCard proposal={data} {editing} {approveOpen} />
