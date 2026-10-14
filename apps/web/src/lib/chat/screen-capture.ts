/** One picture of a screen, window or tab the person shares: null when they share nothing. */
export async function captureScreen(): Promise<File | null> {
	const stream = await navigator.mediaDevices.getDisplayMedia({ video: true }).catch(() => null);
	if (!stream) return null;
	try {
		const video = document.createElement("video");
		video.srcObject = stream;
		await video.play();
		const canvas = document.createElement("canvas");
		canvas.width = video.videoWidth;
		canvas.height = video.videoHeight;
		canvas.getContext("2d")?.drawImage(video, 0, 0);
		const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
		return blob ? new File([blob], `Screenshot ${new Date().toLocaleTimeString().replace(/:/g, ".")}.png`, { type: "image/png" }) : null;
	} finally {
		for (const track of stream.getTracks()) track.stop();
	}
}

/** Whether this browser can share a screen at all (phones mostly cannot). */
export const canCaptureScreen = (): boolean => typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getDisplayMedia === "function";
