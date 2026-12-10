import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

type CliLoginRequest = components["schemas"]["CliLoginRequest"];

/** `/cli/login?code=…`: the person confirms (or refuses) a `yard server connect` started in a terminal. */
export class CliLoginState {
	request = $state.raw<CliLoginRequest | null>(null);
	loaded = $state(false);
	busy = $state<"approve" | "deny" | null>(null);
	error = $state<string | null>(null);

	constructor(private readonly code: string) {}

	async load(): Promise<void> {
		if (!this.code.trim()) {
			this.loaded = true;
			this.error = "This link has no code. Open the link the terminal printed, or run yard server connect again.";
			return;
		}
		try {
			this.request = await unwrap(api.GET("/v1/cli/login/{code}", { params: { path: { code: this.code } } }));
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	async answer(action: "approve" | "deny"): Promise<void> {
		if (this.busy || !this.request) return;
		this.busy = action;
		this.error = null;
		try {
			if (action === "approve") await unwrap(api.POST("/v1/cli/login/{code}/approve", { params: { path: { code: this.code } } }));
			else await unwrap(api.POST("/v1/cli/login/{code}/deny", { params: { path: { code: this.code } } }));
			this.request = { ...this.request, status: action === "approve" ? "approved" : "denied" };
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.busy = null;
		}
	}
}
