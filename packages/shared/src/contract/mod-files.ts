/**
 * Mods whose config lives elsewhere, read and written as files (`apps/api/src/lib/mods/drafts.ts` → file sources):
 * the health-checks mod's `checks/<name>.yaml` are the workspace's flows. Changes go through mod drafts, and a
 * workspace says whether an agent's change waits for a person or applies at once.
 */
import { z } from "zod";
import { ModDraftDto, ModFiles } from "./mod.ts";

export const ModLiveFiles = z
	.object({
		modId: z.string(),
		/** Every file of the mod as it is now in this workspace: its own files and those its config is kept as. */
		files: ModFiles,
		/** The paths that are the workspace's config (`checks/…`), as opposed to the mod's own files. */
		live: z.array(z.string()),
	})
	.meta({ id: "ModLiveFiles" });
export type ModLiveFiles = z.infer<typeof ModLiveFiles>;

export const SaveModLiveFilesBody = z
	.object({
		summary: z.string().trim().min(1).max(500),
		/** Path → new text, or null to delete. */
		files: z.record(z.string().min(1).max(300), z.string().max(256_000).nullable()),
	})
	.meta({ id: "SaveModLiveFilesBody" });
export type SaveModLiveFilesBody = z.infer<typeof SaveModLiveFilesBody>;

/** A change made by hand: saved straight away, so it is an approved draft (in the mod's history). */
export const SavedModLiveFiles = z.object({ draft: ModDraftDto }).meta({ id: "SavedModLiveFiles" });

export const ModAiChanges = z.enum(["review", "apply"]).meta({ id: "ModAiChanges" });
export type ModAiChanges = z.infer<typeof ModAiChanges>;

export const ModSettings = z
	.object({
		/** `review`: an agent's change to a mod waits as a draft for a person. `apply`: it is approved at once, unless it asks for secrets or network access, or changes an org mod. */
		aiChanges: ModAiChanges,
		/** Whether the caller may change this setting (workspace owners). */
		canChange: z.boolean(),
	})
	.meta({ id: "ModSettings" });
export type ModSettings = z.infer<typeof ModSettings>;

export const PatchModSettingsBody = z.object({ aiChanges: ModAiChanges }).meta({ id: "PatchModSettingsBody" });
