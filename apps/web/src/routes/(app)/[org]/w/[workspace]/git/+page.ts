import { redirect } from "@sveltejs/kit";

// The workspace-wide Git page is gone: each project has its own Git tab. Old links land on the board.
export const load = ({ params }: { params: Record<string, string | undefined> }) => {
	redirect(307, `/${params.org}/w/${params.workspace}`);
};
