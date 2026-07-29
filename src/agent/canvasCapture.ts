/**
 * Canvas capture — screenshot the .react-flow container as PNG.
 *
 * Uses html-to-image for the capture. Returns base64 PNG data.
 */

import { toPng } from "html-to-image";

/**
 * Capture the .react-flow container as a base64 PNG string.
 * @returns Base64-encoded PNG data (without the data:image/png;base64, prefix)
 * @throws Error if capture fails or container is not found
 */
export async function captureCanvasScreenshot(): Promise<string> {
  const container = document.querySelector(".react-flow") as HTMLElement | null;
  if (!container) {
    throw new Error("Canvas container (.react-flow) not found");
  }

  const dataUrl = await toPng(container, {
    backgroundColor: getComputedStyle(container).backgroundColor || "#1e1e2e",
    pixelRatio: 2,
  });

  // Strip the data URL prefix to get raw base64
  const base64 = dataUrl.replace(/^data:image\/png;base64,/, "");
  return base64;
}
