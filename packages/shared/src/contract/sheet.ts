import { z } from "zod";

/** Who may open a sheet: everyone with access to the workspace, or only the people on its list (and workspace owners). */
export const SheetAccess = z.enum(["workspace", "restricted"]);
export type SheetAccess = z.infer<typeof SheetAccess>;

/**
 * A sheet of a workspace canvas, as the person asking may see it. The first sheet is the workspace canvas itself:
 * its `id` is null and it cannot be renamed, moved, restricted or deleted.
 */
export const Sheet = z
	.object({
		id: z.string().nullable(),
		name: z.string(),
		/** Its collaborative document: `ws:<workspaceId>` for the first sheet, `sheet:<workspaceId>:<id>` for the others. */
		docId: z.string(),
		access: SheetAccess,
		/** What this person may do on it. */
		role: z.enum(["owner", "editor", "viewer"]),
		/** May rename it, move it, change who has access and delete it. */
		canManage: z.boolean(),
		createdBy: z.object({ id: z.string(), name: z.string() }).nullable(),
	})
	.meta({ id: "Sheet" });
export type Sheet = z.infer<typeof Sheet>;

export const SheetList = z.object({ sheets: z.array(Sheet) }).meta({ id: "SheetList" });

export const CreateSheetBody = z.object({ name: z.string().trim().min(1).max(60) }).meta({ id: "CreateSheetBody" });

export const UpdateSheetBody = z
	.object({
		name: z.string().trim().min(1).max(60).optional(),
		/** Its place among the sheets after the first, from 0. */
		position: z.number().int().min(0).max(1000).optional(),
		access: SheetAccess.optional(),
	})
	.meta({ id: "UpdateSheetBody" });

export const SheetMember = z.object({ userId: z.string(), name: z.string(), email: z.string(), role: z.enum(["editor", "viewer"]) }).meta({ id: "SheetMember" });
export const SheetMembers = z.object({ access: SheetAccess, members: z.array(SheetMember) }).meta({ id: "SheetMembers" });
export const SetSheetMemberBody = z.object({ role: z.enum(["editor", "viewer"]) }).meta({ id: "SetSheetMemberBody" });
