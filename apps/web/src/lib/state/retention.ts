import type { components } from "@yard/shared/client";

/** How long deleted projects and archived workspaces are kept, in days; 0 is forever. */
export type RetentionDays = NonNullable<components["schemas"]["UpdateOrgBody"]["retentionDays"]>;

/** The choices the storage settings and the setup wizard offer, shortest first. */
export const RETENTION_OPTIONS: { value: string; label: string }[] = [
	{ value: "3", label: "3 days" },
	{ value: "7", label: "7 days" },
	{ value: "14", label: "14 days" },
	{ value: "30", label: "30 days" },
	{ value: "90", label: "90 days" },
	{ value: "365", label: "1 year" },
	{ value: "0", label: "Forever" },
];

export const retentionDays = (value: string): RetentionDays => Number(value) as RetentionDays;
