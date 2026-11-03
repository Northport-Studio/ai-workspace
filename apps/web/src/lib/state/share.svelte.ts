import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

export type Share = components["schemas"]["Share"];
export type ShareMember = components["schemas"]["ShareMember"];
export type OrgAccess = Share["orgAccess"];
/** A role select's value: `none` clears the person's own grant. */
export type GrantChoice = "editor" | "viewer" | "none";

/** Who can open one workspace. Created when the Share dialog opens. */
export class ShareState {
	share = $state.raw<Share | null>(null);
	loading = $state(true);
	error = $state<string | null>(null);
	inviting = $state(false);
	/** Set after inviting someone who is not in the org yet: the link is shown once. */
	inviteUrl = $state<string | null>(null);

	constructor(private readonly workspaceId: string) {}

	async load(): Promise<void> {
		try {
			this.share = await unwrap(api.GET("/v1/workspaces/{ws}/share", { params: { path: { ws: this.workspaceId } } }));
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loading = false;
		}
	}

	/** Grants, changes or clears one person's own role. Resolves to them as they are afterwards. */
	async setRole(userId: string, choice: GrantChoice): Promise<ShareMember | null> {
		try {
			this.share = await unwrap(api.PUT("/v1/workspaces/{ws}/share/members/{userId}", { params: { path: { ws: this.workspaceId, userId } }, body: { role: choice === "none" ? null : choice } }));
			this.error = null;
			return this.share.members.find((member) => member.userId === userId) ?? null;
		} catch (err) {
			this.error = errorText(err);
			return null;
		}
	}

	/** Shares with an email address. `granted`: they were in the org already; `invited`: a link was made. */
	async invite(email: string, role: "editor" | "viewer" = "editor"): Promise<"granted" | "invited" | null> {
		this.inviting = true;
		this.inviteUrl = null;
		try {
			const result = await unwrap(api.POST("/v1/workspaces/{ws}/share/invite", { params: { path: { ws: this.workspaceId } }, body: { email, role } }));
			this.error = null;
			if (result.outcome === "invited") this.inviteUrl = result.url;
			else await this.load();
			return result.outcome;
		} catch (err) {
			this.error = errorText(err);
			return null;
		} finally {
			this.inviting = false;
		}
	}
}
