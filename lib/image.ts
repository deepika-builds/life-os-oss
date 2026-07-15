// Client-side image preprocessing for the photo-logging flow.
// Browser-only (FileReader/Image/canvas) — import from "use client" components.

/**
 * Downsamples to <=maxDim px on the long edge and re-encodes as JPEG.
 * Modern phone photos are ~4 MB; raw base64 of that is ~5.4 MB and exceeds
 * Vercel's default body size limit. Claude vision downsamples to 1568px
 * internally, so anything larger is bandwidth + cost waste.
 */
export async function resizeImage(
  file: File,
  maxDim = 1280,
  quality = 0.85
): Promise<{ dataUrl: string; base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("File read failed"));
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => reject(new Error("Image decode failed"));
      img.onload = () => {
        const longEdge = Math.max(img.width, img.height);
        const scale = longEdge > maxDim ? maxDim / longEdge : 1;
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas 2D context unavailable"));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        resolve({ dataUrl, base64: dataUrl.split(",")[1], mimeType: "image/jpeg" });
      };
      img.src = e.target?.result as string;
    };
    reader.readAsDataURL(file);
  });
}
