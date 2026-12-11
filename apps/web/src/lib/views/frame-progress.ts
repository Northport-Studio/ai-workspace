/** A project's progress file as a frame reads it (`yard.project`): plain logic, tested on its own. */
import { tallySteps, type ProjectProgress } from "@yard/shared";
import type { FrameProject } from "@yard/shared/view";

/** The steps by phase (phases without steps left out), and how many of them are done. */
export function frameProgress(progress: ProjectProgress | null): FrameProject["progress"] {
	if (!progress) return null;
	const steps = progress.phases.flatMap((phase) => phase.steps);
	const tally = tallySteps(steps);
	return {
		state: progress.state,
		lastAction: progress.lastAction,
		updated: progress.updated,
		done: tally.done,
		total: tally.total,
		phases: progress.phases.filter((phase) => phase.steps.length).map((phase) => ({ title: phase.title, steps: phase.steps.map((step) => ({ text: step.text, status: step.status })) })),
	};
}
