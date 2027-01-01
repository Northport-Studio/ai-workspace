/*
 * "Open on a device": which app's device links are shown (a project's Apps tab, the workspace's Apps page), their QR
 * codes and the last link copied. The links come filled in from the API (`ResolvedApp.deviceLinks`), only while the
 * app and the apps they name run; until then the dialog says the code starts with the apps.
 */
import type { ResolvedApp } from "@yard/shared/contract";
import type { DeviceLinkCode } from "@yard/shared/ui";
import { encode } from "uqr";
import { copyText } from "@yard/shared/ui/dnd/clipboard.ts";

type AppRef = { repo: string; name: string };

export class DeviceLinks {
	/** The app whose links are shown, or null when the dialog is closed. */
	open = $state<AppRef | null>(null);
	selected = $state(0);
	copied = $state<string | null>(null);

	constructor(private readonly toast: (text: string, tone?: "default" | "error") => void) {}

	show(ref: AppRef): void {
		this.open = { repo: ref.repo, name: ref.name };
		this.selected = 0;
		this.copied = null;
	}

	close(): void {
		this.open = null;
	}

	select(index: number): void {
		this.selected = index;
	}

	/** The open app among `apps`, its links with their codes, and whether they wait for apps to run. */
	view(apps: ResolvedApp[]): { name: string; links: DeviceLinkCode[]; pending: boolean } | null {
		const ref = this.open;
		const app = ref ? apps.find((a) => a.repo === ref.repo && a.name === ref.name) : undefined;
		if (!app) return null;
		const links = (app.deviceLinks ?? []).map((link) => ({ ...link, modules: encode(link.url, { ecc: "M", border: 0 }).data }));
		return { name: app.name, links, pending: !!app.deviceLinksPending || links.length === 0 };
	}

	async copy(url: string): Promise<void> {
		if (await copyText(url)) this.copied = url;
		else this.toast("Could not copy the link: select it and copy it instead.", "error");
	}
}

/** Whether an app has device links to offer on its row (filled in or not yet). */
export const hasDeviceLinks = (app: Pick<ResolvedApp, "spec">) => app.spec.deviceLinks.length > 0;
