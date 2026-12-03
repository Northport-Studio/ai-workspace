import { redirect } from "@sveltejs/kit";
import type { PageLoad } from "./$types";

/**
 * Runners are managed in the Runners panel, over any page (`?runners`): old links (and the chat's
 * `/<org>/runners?approve=<runner>`) open it over the organization's home. `?register=1` opens Connect a machine.
 */
export const load: PageLoad = ({ params, url }) => {
	const next = new URLSearchParams(url.searchParams);
	if (next.has("register")) {
		next.delete("register");
		next.set("connect", "");
	} else next.set("runners", "");
	if (next.has("settings")) {
		next.set("runner", next.get("settings")!);
		next.delete("settings");
	}
	redirect(307, `/${params.org}?${next.toString().replace(/(^|&)(runners|connect)=(?=&|$)/g, "$1$2")}`);
};
