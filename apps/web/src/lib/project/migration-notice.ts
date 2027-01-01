import type { TopicPayloads } from "@yard/shared/realtime";

/** What `project.migration` says, the part the notice needs. */
export type MigrationEvent = Pick<TopicPayloads["project.migration"], "state" | "step" | "error">;

export interface MigrationNoticeText {
	/** Spinner (a move under way), danger (the last move failed), or nothing to show. */
	tone: "busy" | "danger" | null;
	title: string;
	detail: string;
}

/**
 * The project's notice while its folder moves to the new layout (plan D, DM24): it moves by itself after an upgrade,
 * and the project is read-only until it is back. A failed move was rolled back; the folder is as it was.
 */
export function migrationNotice(event: MigrationEvent | null): MigrationNoticeText {
	if (!event || event.state === "live") return { tone: null, title: "", detail: "" };
	if (event.state === "failed") return { tone: "danger", title: "Moving this project to the new layout failed", detail: event.error ? `Its folder was put back as it was. ${event.error}` : "Its folder was put back as it was. It will be tried again." };
	const detail = "Nothing is lost: everything is copied first and put back if something goes wrong. The project can be read, not changed, until it is done.";
	switch (event.state) {
		case "pausing":
			return { tone: "busy", title: "Getting ready to move this project…", detail: "Waiting for running agents to reach a stopping point." };
		case "paused":
			return { tone: "busy", title: "Moving this project to the new layout…", detail };
		case "moving":
			return { tone: "busy", title: event.step === "meta" ? "Finishing the move…" : "Moving this project to the new layout…", detail };
	}
	return { tone: null, title: "", detail: "" };
}
