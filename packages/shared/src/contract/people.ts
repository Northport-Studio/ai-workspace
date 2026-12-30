import { z } from "zod";
import { OrgRole, WorkspaceRole } from "../roles.ts";

/** One person on the People page: their org role, the projects they were granted by name, and when they were last seen. */
export const Person = z
	.object({
		userId: z.string(),
		name: z.string(),
		email: z.string(),
		role: OrgRole,
		joinedAt: z.string(),
		/** Their newest session's last request; null when never signed in since sessions were kept. */
		lastActiveAt: z.string().nullable(),
		/** Projects they belong to by name (guests: the only ones they see). */
		projects: z.array(z.object({ id: z.string(), name: z.string(), role: WorkspaceRole })),
	})
	.meta({ id: "Person" });
export type Person = z.infer<typeof Person>;

export const People = z
	.object({
		people: z.array(Person),
		/** Seats used: members, guests not counted. */
		seats: z.number().int(),
		guests: z.number().int(),
	})
	.meta({ id: "People" });
export type People = z.infer<typeof People>;
