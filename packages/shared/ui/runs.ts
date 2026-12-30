// runs: the Runs app's pieces (W41, W45): KPI tiles, the runs-per-day chart, the runs table, run states, machine
// meters and the Pinned card. Catalogued under Data (stats.covers.ts). `RunStatus` and `PinnedCard` were taken (a run
// card's status type, the overview's pinned grid card), so those two export as `RunStatusLabel` and `PinsCard`.
export { default as KpiTile, type KpiDelta } from "./runs/KpiTile.svelte";
export { default as RunsChart, type RunsDay } from "./runs/RunsChart.svelte";
export { default as RunsTable, type RunsTableRow } from "./runs/RunsTable.svelte";
export { default as RunStatusLabel, type RunState } from "./runs/RunStatus.svelte";
export { default as MachineMeter, type MachineGauge } from "./runs/MachineMeter.svelte";
export { default as PinsCard, type PinnedRow } from "./runs/PinnedCard.svelte";
