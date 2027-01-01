/** The Hosting dialog's form in the catalog (`stories/MachineRunStory.svelte`), read from the demo hosting. */
import { HostingForm, type RunnerHosting } from "#lib/state/runner-hosting.svelte.ts";
import { DEMO_RUNNER_HOSTING } from "./hosting-demo.ts";

export const DEMO_HOSTING = DEMO_RUNNER_HOSTING as unknown as RunnerHosting;

export const demoHostingForm = (): HostingForm => new HostingForm(DEMO_HOSTING);
