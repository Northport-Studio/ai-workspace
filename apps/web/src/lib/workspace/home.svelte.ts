/** "Invite" from a page of the workspace (a row of the guide): the layout owns the share dialog and opens it when this is set. */
class ShareRequest {
	open = $state(false);
}

export const shareRequest = new ShareRequest();
