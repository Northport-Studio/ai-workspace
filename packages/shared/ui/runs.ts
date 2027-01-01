// runs: the Runs app's pieces (W41, W45): KPI tiles, the runs-per-day chart, the runs table, run states, machine
// meters and the Pinned card. Catalogued under Data (stats.covers.ts). `RunStatus` and `PinnedCard` were taken (a run
// card's status type, the overview's pinned grid card), so those two export as `RunStatusLabel` and `PinsCard`.
export { default as KpiTile, type KpiDelta } from "./runs/KpiTile.svelte";
export { default as RunsChart, type RunsDay } from "./runs/RunsChart.svelte";
export { default as RunsTable, type RunsTableRow } from "./runs/RunsTable.svelte";
export { default as RunStatusLabel, type RunState } from "./runs/RunStatus.svelte";
export { default as MachineMeter, type MachineGauge } from "./runs/MachineMeter.svelte";
export { default as PinsCard, type PinnedRow } from "./runs/PinnedCard.svelte";
// W11, W42, W43, W44: an agent turn's run card and its tool calls and tests, a failure's diagnosis with its fixes, a
// run's step timeline, its moves between machines, its log, and a row of the Running view.
export { default as ToolCallRow, type ToolCallKind, type ToolCallStatus } from "./runs/ToolCallRow.svelte";
export { default as TestSummary, type TestSummaryFailure } from "./runs/TestSummary.svelte";
export { default as TurnRunCard, type TurnRunResearch, type TurnRunStatus, type TurnRunSubagent, type TurnRunTool } from "./runs/TurnRunCard.svelte";
export { default as RunMenu, type RunMenuActions } from "./runs/RunMenu.svelte";
export { default as DiagnosisAlert, DIAGNOSIS_CAUSE, type DiagnosisFix, type DiagnosisFixKind } from "./runs/DiagnosisAlert.svelte";
export { default as RunStepTimeline, type RunStepKind, type RunStepStatus, type RunTimelineStep } from "./runs/RunStepTimeline.svelte";
export { default as RunMoveLine } from "./runs/RunMoveLine.svelte";
export { default as RunLog } from "./runs/RunLog.svelte";
export { default as RunningRow } from "./runs/RunningRow.svelte";
// W13: an item's Outputs: the agent's report, its screenshots and the compare dialog, a recording with comments at
// times in it, and the capture popover (screenshot, display, Record).
export { default as OutputReport, type ReportFollowUpRow } from "./runs/OutputReport.svelte";
export { default as OutputScreenshots, type OutputShot, type OutputShotSet } from "./runs/OutputScreenshots.svelte";
export { default as OutputCompare } from "./runs/OutputCompare.svelte";
export { default as RecordingCard, timecode, type RecordingComment } from "./runs/RecordingCard.svelte";
export { default as CapturePopover, type CaptureBusy, type CaptureForm } from "./runs/CapturePopover.svelte";
