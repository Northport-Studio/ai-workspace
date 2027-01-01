/**
 * Admin › System › Instance settings (wave 21): the settings that were only environment variables
 * (apps/api/src/lib/instance-settings.ts), each with its value and where it comes from. A variable set in the API's
 * environment wins and is shown read-only; a text or list setting is edited in a draft and saved with Save.
 */
import type { InstanceSetting } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

/** Where the value in force comes from, in words. */
export function sourceText(s: InstanceSetting): string {
	if (s.source === "env") return "Set by the API's environment, which wins over this panel";
	if (s.source === "panel") return s.restart ? "Set here; takes effect when the API restarts" : "Set here";
	return "The default";
}

export class InstanceSettingsSystem {
	settings = $state.raw<InstanceSetting[]>([]);
	/** Unsaved text, by key. */
	drafts = $state<Record<string, string>>({});
	busy = $state<string | null>(null);
	loaded = $state(false);

	load = async () => {
		try {
			this.settings = (await unwrap(api.GET("/v1/admin/instance-settings"))).settings;
		} catch (err) {
			toasts.show(errorText(err), "error");
		}
		this.loaded = true;
	};

	draftOf = (s: InstanceSetting) => this.drafts[s.key] ?? s.value;
	edit = (key: string, value: string) => {
		this.drafts = { ...this.drafts, [key]: value };
	};
	dirty = (s: InstanceSetting) => this.drafts[s.key] !== undefined && this.drafts[s.key] !== s.value;

	save = async (key: string, value: string) => {
		this.busy = key;
		try {
			const next = await unwrap(api.PUT("/v1/admin/instance-settings/{key}", { params: { path: { key } }, body: { value } }));
			this.settings = this.settings.map((s) => (s.key === key ? next : s));
			const { [key]: _, ...rest } = this.drafts;
			this.drafts = rest;
			toasts.show(next.restart ? `${next.label}: saved, takes effect when the API restarts` : `${next.label}: saved`);
		} catch (err) {
			toasts.show(errorText(err), "error");
		}
		this.busy = null;
	};
}
