/** A closed project's archive as `ClosedProject` shows it: read by the page, again when the runner comes back. */
import type { ContainerArchive } from "@yard/shared/contract";
import { errorText } from "#lib/format/nav.ts";
import { readArchive } from "./archive.ts";

export class ClosedArchive {
	archive = $state.raw<ContainerArchive | null>(null);
	loading = $state(true);
	error = $state<string | null>(null);

	constructor(readonly containerId: string) {}

	async load(): Promise<void> {
		this.loading = true;
		this.error = null;
		try {
			this.archive = await readArchive(this.containerId);
		} catch (err) {
			const code = (err as { code?: string }).code;
			this.error = code === "runner_offline" ? "The archive is on the computer, which is offline. It can be read again when the computer is back." : code === "archive_not_found" ? "This project's files are no longer in the archive." : errorText(err);
		} finally {
			this.loading = false;
		}
	}
}
