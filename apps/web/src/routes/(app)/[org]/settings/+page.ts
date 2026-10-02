import { redirect } from "@sveltejs/kit";
import { SETTINGS_SECTIONS } from "#lib/state/settings-sections.ts";
import type { PageLoad } from "./$types";

export const load: PageLoad = ({ params }) => {
	redirect(302, `/${params.org}/settings/${SETTINGS_SECTIONS[0]!.id}`);
};
