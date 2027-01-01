/** Parts of working on an item: its plan and criteria, next step, commits, diff lines, terminal and merge queue. */
export { default as PaperPane } from "./work/PaperPane.svelte";
export { default as CriteriaProgress } from "./work/CriteriaProgress.svelte";
export { default as PlanBar, progressShares, progressText, type ProgressCount, type ProgressShares } from "./work/PlanBar.svelte";
export { default as NextStepBar, type NextStepAction } from "./work/NextStepBar.svelte";
export { default as ProjectContextBar, type ProjectContextChip } from "./work/ProjectContextBar.svelte";
export { default as CriterionNote } from "./work/CriterionNote.svelte";
export { default as DiffLines, type DiffLine } from "./work/DiffLines.svelte";
export { default as CommitPicker, type CommitPickerItem } from "./work/CommitPicker.svelte";

export { default as ZoomButtons } from "./work/ZoomButtons.svelte";
export { default as TerminalFrame } from "./work/TerminalFrame.svelte";
export { default as QueueMergeDialog, branchProblem, type QueueHeld, type QueueMergeMethod, type QueueMergeOptions } from "./work/QueueMergeDialog.svelte";
