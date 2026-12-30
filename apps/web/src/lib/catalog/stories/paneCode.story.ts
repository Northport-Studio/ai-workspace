import { defineStory, type Story } from "../story.ts";
import PaneCodeStory from "./PaneCodeStory.svelte";

// F27: Pane's code components (component-api.md, Code).
const section = "code";

const stories: Story[] = [
	defineStory({
		component: "DiffView",
		title: "DiffView",
		section,
		note: "one file's hunks, unified or split (Mod+Shift+M); unchanged lines fold, Enter opens a fold; changed words marked; n / p move between changes, c or the gutter + comments",
		render: PaneCodeStory,
		argTypes: { split: { control: "boolean", label: "Split" }, fold: { control: "boolean", label: "Fold unchanged" } },
		args: { kind: "DiffView", split: false, fold: true },
		presets: { Unified: {}, Split: { split: true }, "Every line": { fold: false } },
	}),
	defineStory({
		component: "ConflictEditor",
		title: "ConflictEditor",
		section,
		note: "ours and theirs above, the result below; accept a side or both per conflict (Alt+1 / 2 / 3), Alt+Up / Down move, Done (Mod+S) once all are resolved",
		render: PaneCodeStory,
		argTypes: { resolved: { control: "boolean", label: "All resolved" }, editable: { control: "boolean", label: "Editable result" } },
		args: { kind: "ConflictEditor", resolved: false, editable: true },
		presets: { Default: {}, Resolved: { resolved: true }, "Accept only": { editable: false } },
	}),
	defineStory({
		component: "BranchPicker",
		title: "BranchPicker",
		section,
		note: "the current branch with ahead / behind; opens a list to filter, Up / Down and Enter to switch, Mod+Enter makes the typed name",
		render: PaneCodeStory,
		argTypes: { canCreate: { control: "boolean", label: "Can create" }, open: { control: "boolean", label: "Open" } },
		args: { kind: "BranchPicker", canCreate: true, open: false },
		presets: { Closed: {}, Open: { open: true }, "No create": { canCreate: false, open: true } },
	}),
	defineStory({
		component: "CommitRow",
		title: "CommitRow",
		section,
		note: "a commit in a log: graph row, refs, subject, author and time, the short sha (copies on click); Enter opens",
		render: PaneCodeStory,
		argTypes: { graph: { control: "boolean", label: "Graph" }, stat: { control: "boolean", label: "Line counts" }, signed: { control: "boolean", label: "Signed" } },
		args: { kind: "CommitRow", graph: true, stat: false, signed: false },
		presets: { Default: {}, "No graph": { graph: false }, Detailed: { stat: true, signed: true } },
	}),
	defineStory({
		component: "ChangeList",
		title: "ChangeList",
		section,
		note: "staged then unstaged files with their status letter and counts; Up / Down move, Space stages or unstages, Enter opens, Mod+Enter commits",
		render: PaneCodeStory,
		argTypes: { empty: { control: "boolean", label: "No changes" } },
		args: { kind: "ChangeList", empty: false },
		presets: { Default: {}, Empty: { empty: true } },
	}),
	defineStory({
		component: "GraphLane",
		title: "GraphLane",
		section,
		note: "one row of the commit graph: lanes passing, a commit's node (filled at HEAD), a merge curving off, a lane starting or ending",
		render: PaneCodeStory,
		argTypes: {},
		args: { kind: "GraphLane" },
		presets: { Default: {} },
	}),
];

export default stories;
