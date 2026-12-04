/** What the card of an open tab says, by the kind of thing it shows. Plain logic, so it can be tested without a page. */
import type { IconName, StatusTone, TabCardView } from "@yard/shared/ui";
import type { OpenTab } from "./tabs.svelte.ts";

export interface TabCardFacts {
	project?: (slug: string) => { status: { label: string; tone: StatusTone }; repos: { name: string; branch?: string | null }[] } | null;
	doc?: (id: string) => { path?: string | null; created?: string } | null;
	goal?: (id: string) => { state: string } | null;
	/** Entries in the Feedback inbox nobody has looked at yet. */
	feedbackNew?: () => number | undefined;
}

/** What each page tab holds: its name alone ("Feedback") says little, and "Page" says less. */
const PAGE_SUMMARY: Record<string, string> = {
	repos: "The repositories this workspace mounts, and their checkouts.",
	monitors: "Flows, cron monitors and environments that check your services.",
	insights: "Charts and tables from the workspace's connected data.",
	apps: "The apps this workspace runs, with their state and addresses.",
	feedback: "Ideas, problems and questions people sent through the feedback form.",
	history: "What was saved in this workspace, with a revert to any entry.",
	conflicts: "Files two writers changed in ways that could not be merged by themselves.",
	projects: "Every project of this workspace, open and closed.",
	uploads: "Files people attached to this workspace.",
	prototypes: "Mock-ups of pages to review screen by screen.",
	canvases: "The workspace's canvases, with their notes and blocks.",
	files: "The files of this workspace.",
};

const KIND: Record<string, { label: string; icon: IconName }> = {
	project: { label: "Project", icon: "layers" },
	doc: { label: "Doc", icon: "file-text" },
	canvas: { label: "Sheet", icon: "grid" },
	goal: { label: "Goal", icon: "target" },
	prototype: { label: "Prototype", icon: "monitor" },
	file: { label: "File", icon: "file" },
	"repo-file": { label: "File", icon: "file" },
	page: { label: "Page", icon: "folder" },
};

export function tabCard(tab: OpenTab, facts: TabCardFacts = {}): TabCardView {
	const [kind = "", ...rest] = tab.key.split(":");
	const id = rest.join(":");
	const known = KIND[kind];
	const card: TabCardView = { title: tab.label, icon: tab.icon ?? known?.icon, kind: known?.label };
	if (kind === "project") {
		const project = facts.project?.(id);
		if (project) {
			card.status = project.status;
			const [only] = project.repos;
			if (project.repos.length === 1 && only) card.facts = [{ label: "Repository", value: only.name, mono: true }, ...(only.branch ? [{ label: "Branch", value: only.branch, mono: true }] : [])];
			else if (project.repos.length) card.facts = project.repos.map((repo) => ({ label: repo.name, value: repo.branch ?? "", mono: true }));
		}
	} else if (kind === "doc") {
		const doc = facts.doc?.(id);
		card.facts = [...(doc?.path ? [{ label: "Path", value: doc.path, mono: true }] : []), ...(doc?.created ? [{ label: "Created", value: doc.created }] : [])];
	} else if (kind === "repo-file") {
		const url = new URL(tab.href, "http://x");
		const [slug = "", ...parts] = id.split(":");
		card.facts = [
			{ label: "Path", value: parts.join(":"), mono: true },
			{ label: "Repository", value: slug, mono: true },
			{ label: "Branch", value: url.searchParams.get("ref") ?? "default", mono: true },
		];
	} else if (kind === "file") {
		card.facts = [{ label: "Path", value: id, mono: true }];
	} else if (kind === "page") {
		card.summary = PAGE_SUMMARY[id];
		if (id === "feedback") {
			const fresh = facts.feedbackNew?.();
			if (fresh !== undefined) card.facts = [{ label: "New", value: String(fresh) }];
		}
	} else if (kind === "goal") {
		const goal = facts.goal?.(id);
		if (goal) card.status = { label: goal.state };
	}
	return card;
}
