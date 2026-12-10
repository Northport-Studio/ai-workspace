import { redirect } from "@sveltejs/kit";
import type { PageLoad } from "./$types";

/** Older `yard server connect` and Yard for desktop builds print this address: the one connect page is `/connect`. */
export const load: PageLoad = ({ url }) => {
	redirect(301, `/connect${url.search}`);
};
