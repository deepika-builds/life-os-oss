"use client";

import { useState, useRef } from "react";
import type { AnalyzedFood } from "@/lib/types";

// Downsamples to <=maxDim px on the long edge and re-encodes as JPEG.
// Modern phone photos are ~4 MB; raw base64 of that is ~5.4 MB and exceeds
// Vercel's default body size limit. Claude vision downsamples to 1568px
// internally, so anything larger is bandwidth + cost waste.
async function resizeImage(
  file: File,
  maxDim: number,
  quality: number
): Promise<{ dataUrl: string; base64: string }> {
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
        resolve({ dataUrl, base64: dataUrl.split(",")[1] });
      };
      img.src = e.target?.result as string;
    };
    reader.readAsDataURL(file);
  });
}

interface ImageInputProps {
  onResult: (items: AnalyzedFood[]) => void;
  disabled?: boolean;
}

export function ImageInput({ onResult, disabled }: ImageInputProps) {
  const [preview, setPreview] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  const handleFile = async (file: File) => {
    setError(null);
    setIsAnalyzing(true);
    try {
      const { dataUrl, base64 } = await resizeImage(file, 1280, 0.85);
      setPreview(dataUrl);

      const res = await fetch("/api/nutrition/analyze-image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: base64, mimeType: "image/jpeg" }),
      });

      if (!res.ok) {
        throw new Error("Analysis failed");
      }

      const data = await res.json();
      onResult(data.items);
    } catch (err) {
      console.error("Image analysis error:", err);
      setError("Failed to analyze image. Please try again.");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleFile(file);
    }
    // Reset so the same file can be selected again
    e.target.value = "";
  };

  const reset = () => {
    setPreview(null);
    setError(null);
  };

  return (
    <div className="flex flex-col items-center gap-4">
      {/* Hidden file inputs */}
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleInputChange}
        className="hidden"
      />
      <input
        ref={galleryRef}
        type="file"
        accept="image/*"
        onChange={handleInputChange}
        className="hidden"
      />

      {preview ? (
        <div className="w-full space-y-4">
          {/* Image preview */}
          <div className="relative w-full aspect-square rounded-2xl overflow-hidden bg-surface">
            <img
              src={preview}
              alt="Food to analyze"
              className="w-full h-full object-cover"
            />
            {isAnalyzing && (
              <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
                <div className="flex flex-col items-center gap-2">
                  <div className="w-8 h-8 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <p className="text-white text-sm font-medium">
                    Analyzing...
                  </p>
                </div>
              </div>
            )}
          </div>

          {error && (
            <p className="text-sm text-status-red text-center">{error}</p>
          )}

          {!isAnalyzing && (
            <button
              onClick={reset}
              className="w-full py-3 bg-surface text-text-primary rounded-2xl text-sm font-medium"
            >
              Try another photo
            </button>
          )}
        </div>
      ) : (
        <div className="w-full space-y-3">
          <p className="text-sm text-text-subtle text-center mb-2">
            Take a photo of food, a nutrition label, or a menu
          </p>

          <button
            onClick={() => cameraRef.current?.click()}
            disabled={disabled}
            className="w-full py-4 bg-text-primary text-white rounded-2xl text-sm font-medium disabled:opacity-50 flex items-center justify-center gap-2"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
              <circle cx="12" cy="13" r="4" />
            </svg>
            Take Photo
          </button>

          <button
            onClick={() => galleryRef.current?.click()}
            disabled={disabled}
            className="w-full py-4 bg-surface text-text-primary rounded-2xl text-sm font-medium disabled:opacity-50 flex items-center justify-center gap-2"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
              <circle cx="8.5" cy="8.5" r="1.5" />
              <polyline points="21 15 16 10 5 21" />
            </svg>
            Choose from Gallery
          </button>
        </div>
      )}
    </div>
  );
}
