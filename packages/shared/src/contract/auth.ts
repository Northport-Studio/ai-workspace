import { z } from "zod";
import { OrgRole } from "../roles.ts";

export const Email = z
	.string()
	.trim()
	.toLowerCase()
	.pipe(z.email().max(254));

export const Password = z.string().min(10, "Use at least 10 characters").max(200);

export const User = z
	.object({
		id: z.string(),
		email: z.string(),
		name: z.string(),
		emailVerified: z.boolean(),
		isAdmin: z.boolean(),
		createdAt: z.string(),
	})
	.meta({ id: "User" });
export type User = z.infer<typeof User>;

export const OrgSummary = z
	.object({
		id: z.string(),
		slug: z.string(),
		name: z.string(),
		role: OrgRole,
	})
	.meta({ id: "OrgSummary" });
export type OrgSummary = z.infer<typeof OrgSummary>;

export const SignUpBody = z.object({ email: Email, password: Password, name: z.string().trim().min(1).max(80) }).meta({ id: "SignUpBody" });
export const SignInBody = z.object({ email: Email, password: z.string().min(1).max(200) }).meta({ id: "SignInBody" });
export const VerifyBody = z.object({ code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code") }).meta({ id: "VerifyBody" });
export const ChangePasswordBody = z.object({ current: z.string().min(1).max(200), next: Password }).meta({ id: "ChangePasswordBody" });
export const UpdateProfileBody = z.object({ name: z.string().trim().min(1).max(80) }).meta({ id: "UpdateProfileBody" });

export const Me = z
	.object({
		user: User,
		orgs: z.array(OrgSummary),
		/** True when the instance refuses unverified accounts. */
		verificationRequired: z.boolean(),
	})
	.meta({ id: "Me" });
export type Me = z.infer<typeof Me>;

export const UserResponse = z.object({ user: User }).meta({ id: "UserResponse" });
