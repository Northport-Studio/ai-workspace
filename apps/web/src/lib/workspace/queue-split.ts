/** Which projects going to the merge queue can go, and which their open criteria hold back. Plain logic, tested on its own. */
import type { components } from "@yard/shared/client";
import { openCriteria, statusCriteria } from "#lib/container/progress.ts";
import { queueHolding } from "#lib/container/merge-queue.ts";
import { holdingWords } from "@yard/shared/ui/app/container-status.ts";
import { projectCriteriaHref } from "./view-tabs.ts";

type ContainerDto = components["schemas"]["Container"];

/** A project left out of the queue: what `QueueMergeDialog` lists. */
export interface QueueHeld {
	title: string;
	/** "9 must-haves open". */
	count: string;
	/** Its criteria. */
	href: string;
}

/**
 * Splits as the API would: it refuses a whole batch for one project with criteria that hold up the merge, so those are
 * taken out first, and each says how many and where they are. Keeps the order of `list`.
 */
export function splitForQueue(list: ContainerDto[], base: string): { ready: ContainerDto[]; held: QueueHeld[] } {
	const ready: ContainerDto[] = [];
	const held: QueueHeld[] = [];
	for (const container of list) {
		const open = queueHolding(container, openCriteria(container));
		if (open > 0) held.push({ title: container.title, count: `${holdingWords(open, statusCriteria(container))} open`, href: projectCriteriaHref(base, container.slug) });
		else ready.push(container);
	}
	return { ready, held };
}
