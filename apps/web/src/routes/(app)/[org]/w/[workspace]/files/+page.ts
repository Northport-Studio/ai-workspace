import { redirect } from "@sveltejs/kit";
import { everythingFromFiles } from "#lib/everything/redirects.ts";
import type { PageLoad } from "./$types";

export const ssr = false;

/** The Files page went into Everything: a link to it (a file, a folder, the editor) opens the same thing there. */
export const load: PageLoad = ({ params, url }) => {
	redirect(308, `/${params.org}/w/${params.workspace}/everything${everythingFromFiles(url.searchParams)}`);
};
