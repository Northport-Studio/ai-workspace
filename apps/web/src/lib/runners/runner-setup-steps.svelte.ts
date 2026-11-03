/** What the setup steps of a runner do beyond drawing them: which organization the commands are for, and copying them. */
import { copyText } from "#lib/format/nav.ts";
import { findOrgState } from "#lib/state/orgs.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import type { RegisterStep } from "./register-steps.ts";

/** Call while the component starts: the organization is read from its context. */
export function runnerSetupSteps() {
	const orgId = findOrgState()?.org?.id;

	async function copyStep(code: NonNullable<RegisterStep["code"]>) {
		if (await copyText(code.text)) toasts.show(code.copied);
		else toasts.show("Copy failed. Select it and copy it by hand.", "error");
	}

	async function copyLine(text: string) {
		if (await copyText(text)) toasts.show("Command copied");
		else toasts.show("Copy failed. Select the command and copy it by hand.", "error");
	}

	return { orgId, copyStep, copyLine };
}
