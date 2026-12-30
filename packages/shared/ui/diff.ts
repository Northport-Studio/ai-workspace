// F27: Pane's code section, diffs and conflicts. The Pane-skinned DiffLines (diff/DiffLines.svelte) keeps the
// container's API and its `DiffLines` name, so it is imported by path, not exported here.
export { default as DiffView, type DiffMode, type DiffSide, type DiffComment } from "./diff/DiffView.svelte";
export { default as ConflictEditor } from "./diff/ConflictEditor.svelte";
export { diffHunks, parseUnified, wordDiff, addWords, wordPieces, foldRows, splitRows, diffStat, nextChange, hunkHeader, type DiffHunk, type DiffViewLine, type DiffLineKind, type DiffRow, type SplitRow } from "./diff/hunks.ts";
export { conflictModel, acceptConflict, acceptedText, allResolved, resolvedCount, nextConflict, type ConflictRegion, type ConflictModel, type AcceptSide, type LineRange } from "./diff/conflicts.ts";
