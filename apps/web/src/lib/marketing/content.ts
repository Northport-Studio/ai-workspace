/** Copy for the home page. Plain data so the page stays markup. */
import type { NavLink } from "@horus/shared/ui";

export const NAV_LINKS: NavLink[] = [
	{ label: "Product", href: "#product" },
	{ label: "How it works", href: "#how" },
	{ label: "Docs", href: "https://horus.dev/docs" },
];

export const HERO = {
	pill: "AI WORKSPACES FOR SHIPPING SOFTWARE",
	headline: "Plan on a canvas. Agree on a spec. Agents ship it.",
	lead: "Collect notes, sketches, links and repos on a shared canvas. Select what matters and Horus starts an isolated container that writes a spec, works across your repos in fresh worktrees and ends with pull requests you review.",
};

export const HOW = {
	eyebrow: "HOW IT WORKS",
	heading: "One workspace, one spec, from idea to merged PR.",
	steps: [
		{
			eyebrow: "01 · CANVAS",
			title: "Collect context",
			body: "Notes, images, links and repos you can highlight down to the line, side by side on one shared canvas.",
		},
		{
			eyebrow: "02 · SPEC",
			title: "Agree on the work",
			body: "Select the blocks that matter and choose Create spec. Edit spec.md together until it says what you mean.",
		},
		{
			eyebrow: "03 · WORK",
			title: "A container per task",
			body: "Each task gets its own worktrees, agent, chat and terminal. Watch the plan as it runs and stop it any time.",
		},
		{
			eyebrow: "04 · REVIEW",
			title: "Pull requests",
			body: "Review the diffs, push the branches, open and merge the pull requests, then delete the container.",
		},
	],
};

export const FEATURES = [
	{
		title: "Everything is git",
		body: "Canvas, specs and uploads are files with history. Revert anything.",
	},
	{
		title: "Your runners, your storage",
		body: "Run on our machines or register your own server or GPU desktop. Files sync to your R2, S3 or GCS bucket.",
	},
	{
		title: "Your agents",
		body: "Sign in to Claude Code, Codex or Cursor once. They run only inside containers.",
	},
];

export const FOOTER_LINKS = ["Privacy", "Terms", "Status"];
