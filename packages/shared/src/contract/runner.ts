import { z } from "zod";
import { RunnerCapabilities } from "../protocol/link.ts";

export const RunnerKind = z.enum(["official", "official-pro", "org"]);
export type RunnerKind = z.infer<typeof RunnerKind>;

export const Runner = z
	.object({
		id: z.string(),
		name: z.string(),
		kind: RunnerKind,
		online: z.boolean(),
		capabilities: RunnerCapabilities.nullable(),
		version: z.string().nullable(),
		lastSeenAt: z.string().nullable(),
		workspaceCount: z.number().int(),
		createdAt: z.string(),
	})
	.meta({ id: "Runner" });
export type Runner = z.infer<typeof Runner>;

export const CreateRunnerBody = z
	.object({
		name: z
			.string()
			.trim()
			.toLowerCase()
			.regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/, "Use lowercase letters, numbers and dashes"),
	})
	.meta({ id: "CreateRunnerBody" });

export const CreatedRunner = z
	.object({
		runner: Runner,
		/** Shown once; only its hash is stored. */
		token: z.string(),
		/** Ready-to-paste enrolment command. */
		command: z.string(),
	})
	.meta({ id: "CreatedRunner" });

export const StorageKind = z.enum(["managed", "r2", "s3", "gcs"]);
export type StorageKind = z.infer<typeof StorageKind>;

export const OrgStorage = z
	.object({
		kind: StorageKind,
		endpoint: z.string().nullable(),
		region: z.string().nullable(),
		bucket: z.string().nullable(),
		accessKeyId: z.string().nullable(),
		/** Never returned; only whether one is stored. */
		hasSecret: z.boolean(),
		/** Whether uploads can work right now (own bucket configured, or a platform bucket exists). */
		usable: z.boolean(),
	})
	.meta({ id: "OrgStorage" });
export type OrgStorage = z.infer<typeof OrgStorage>;

export const UpdateOrgStorageBody = z
	.object({
		kind: StorageKind,
		endpoint: z.string().trim().url().max(300).optional(),
		region: z.string().trim().max(60).optional(),
		bucket: z.string().trim().min(3).max(63).optional(),
		accessKeyId: z.string().trim().max(200).optional(),
		/** Omit to keep the stored secret. */
		secretAccessKey: z.string().max(400).optional(),
	})
	.meta({ id: "UpdateOrgStorageBody" });

export const StorageTestResult = z.object({ ok: z.boolean(), step: z.string().nullable(), detail: z.string().nullable() }).meta({ id: "StorageTestResult" });
