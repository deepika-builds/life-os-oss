"use client";

import { useEffect, useRef, useState } from "react";
import { Sheet } from "@/components/ui/sheet";
import { haptic } from "@/lib/motion";
import type { AnalyzedFood } from "@/lib/types";

type CamState = "starting" | "scanning" | "denied" | "unavailable" | "failed";

interface ScanSheetProps {
  open: boolean;
  onClose: () => void;
  /** A barcode resolved to a product — caller opens the review sheet. */
  onBarcode: (item: AnalyzedFood) => void;
  /** User chose to photograph the label — caller runs the label-analyze flow. */
  onLabelPhoto: (file: File) => void;
}

/** Barcode formats worth decoding for food packaging. */
const FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128"];

/**
 * Live packaged-food scanner: camera preview + barcode decode loop
 * (native BarcodeDetector when available, @zxing/browser otherwise) with a
 * persistent "snap the label" escape hatch. Owns camera + decoding ONLY —
 * lookups, review, and logging live with the caller.
 */
export function ScanSheet({ open, onClose, onBarcode, onLabelPhoto }: ScanSheetProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [cam, setCam] = useState<CamState>("starting");
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusyState] = useState(false);
  // The native-detector poll interval is created once per effect run and
  // closes over `busy` from that render — it would otherwise never see
  // later setBusy(true/false) calls. Mirror the state into a ref so the
  // interval always reads the current value.
  const busyRef = useRef(false);
  const setBusy = (v: boolean) => {
    busyRef.current = v;
    setBusyState(v);
  };
  const [attempt, setAttempt] = useState(0);
  // One lookup per decoded code per session — decoders fire repeatedly.
  const seenRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!open) return;
    setCam("starting");
    setStatus(null);
    // Reset busy too: a close mid-lookup skips the finally's setBusy(false)
    // (cancelled), and the component stays mounted across open/close — a
    // stale busyRef would leave the decoder muted and the snap button
    // disabled on every later open.
    setBusy(false);
    seenRef.current = new Set();
    let cancelled = false;
    let stream: MediaStream | null = null;
    let stopDecode: (() => void) | null = null;

    const lookup = async (code: string) => {
      if (seenRef.current.has(code)) return;
      seenRef.current.add(code);
      haptic();
      setBusy(true);
      setStatus("Looking it up…");
      try {
        const res = await fetch(`/api/nutrition/barcode/${code}`);
        if (res.ok) {
          const { item } = (await res.json()) as { item: AnalyzedFood };
          if (!cancelled) onBarcode(item);
          return;
        }
        // Transient failure (5xx, rate limit…): forget the code so
        // re-pointing at the SAME product actually retries — the status
        // copy promises "try again". 404 stays remembered: OFF won't grow
        // the product mid-session, and the copy already redirects to the
        // label path.
        if (res.status !== 404) seenRef.current.delete(code);
        if (!cancelled) {
          setStatus(
            res.status === 404
              ? "Not in the database — snap the label instead"
              : "Lookup failed — try again or snap the label"
          );
        }
      } catch {
        // Network hiccup — same deal: let the same barcode retry.
        seenRef.current.delete(code);
        if (!cancelled) setStatus("Lookup failed — try again or snap the label");
      } finally {
        if (!cancelled) setBusy(false);
      }
    };

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) setCam("unavailable");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
        });
      } catch {
        if (!cancelled) setCam("denied");
        return;
      }
      const video = videoRef.current;
      if (cancelled || !video) {
        stream?.getTracks().forEach((t) => t.stop());
        return;
      }
      video.srcObject = stream;
      await video.play().catch(() => undefined);
      if (cancelled) return;
      // NOTE: cam flips to "scanning" only AFTER a decoder is registered
      // (below, per branch) — "scanning" is what enables the snap button and
      // shows "Point at the barcode", and neither must appear if decoder
      // setup is still pending or about to fail.

      type DetectorCtor = new (opts: { formats: string[] }) => {
        detect(source: HTMLVideoElement): Promise<Array<{ rawValue: string }>>;
      };
      const Detector = (window as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
      if (Detector) {
        const detector = new Detector({ formats: FORMATS });
        const timer = setInterval(async () => {
          if (cancelled || busyRef.current) return;
          try {
            const found = await detector.detect(video);
            if (found[0]?.rawValue) void lookup(found[0].rawValue);
          } catch {
            /* per-frame decode errors are expected noise */
          }
        }, 350);
        stopDecode = () => clearInterval(timer);
        setCam("scanning");
      } else {
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        if (cancelled) return;
        // ZXing acquires its OWN stream (same environment-facing constraints,
        // via decodeFromConstraints → getUserMedia) and re-attaches the video
        // element itself. Release the permission-probe stream first, or ZXing
        // browsers hold two live camera streams for the whole session.
        stream?.getTracks().forEach((t) => t.stop());
        stream = null;
        const reader = new BrowserMultiFormatReader();
        const controls = await reader.decodeFromVideoDevice(
          undefined,
          video,
          (result) => {
            if (result) void lookup(result.getText());
          }
        );
        if (cancelled) {
          // Sheet closed during ZXing's camera negotiation: cleanup already
          // ran with stopDecode unset — stop the stream + decode loop ZXing
          // just created, or they run (camera light on) until page unload.
          controls.stop();
          return;
        }
        stopDecode = () => controls.stop();
        setCam("scanning");
      }
    };

    // start() can reject: NotReadableError (hardware lock), Overconstrained-
    // Error, or a ZXing chunk-load failure. Without the catch the rejection
    // is unhandled and the UI stays a live-looking dead end.
    void Promise.resolve()
      .then(start)
      .catch(() => {
        // Release any half-acquired probe stream — the failed card must not
        // sit there with the camera light still on. (If cancelled, the
        // effect cleanup already did this; the ?. keeps it idempotent.)
        stream?.getTracks().forEach((t) => t.stop());
        stream = null;
        if (!cancelled) setCam("failed");
      });
    return () => {
      cancelled = true;
      stopDecode?.();
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, attempt]);

  const snapLabel = () => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) return;
    haptic();
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0);
    canvas.toBlob(
      (blob) => {
        if (blob) onLabelPhoto(new File([blob], "label.jpg", { type: "image/jpeg" }));
      },
      "image/jpeg",
      0.85
    );
  };

  return (
    <Sheet open={open} onClose={onClose} label="Scan a product">
      <div className="px-6 pb-8 pt-2">
        <div aria-live="polite">
          {cam === "denied" && (
            <div className="py-4 text-center">
              <p className="font-display text-[16px] font-bold">Camera access is off</p>
              <p className="mx-auto mt-2 max-w-[260px] text-[13px] leading-[1.55] text-text-subtle">
                Allow camera access for this site in your browser settings, then
                try again.
              </p>
              <button
                type="button"
                onClick={() => setAttempt((n) => n + 1)}
                className="mt-4 rounded-full border border-border px-5 py-2.5 text-[13px] font-semibold"
              >
                Try again
              </button>
            </div>
          )}
          {cam === "failed" && (
            <div className="py-4 text-center">
              <p className="font-display text-[16px] font-bold">Couldn&apos;t start the camera</p>
              <p className="mx-auto mt-2 max-w-[260px] text-[13px] leading-[1.55] text-text-subtle">
                Something else may be using it — close other camera apps, then
                try again.
              </p>
              <button
                type="button"
                onClick={() => setAttempt((n) => n + 1)}
                className="mt-4 rounded-full border border-border px-5 py-2.5 text-[13px] font-semibold"
              >
                Try again
              </button>
            </div>
          )}
          {cam === "unavailable" && (
            <div className="py-4 text-center">
              <p className="font-display text-[16px] font-bold">Camera unavailable</p>
              <p className="mx-auto mt-2 max-w-[260px] text-[13px] leading-[1.55] text-text-subtle">
                This browser can&apos;t use the camera here — scanning needs
                HTTPS (or localhost).
              </p>
            </div>
          )}
        </div>

        {(cam === "starting" || cam === "scanning") && (
          <>
            <div className="relative overflow-hidden rounded-2xl border border-border bg-surface">
              <video ref={videoRef} playsInline muted className="h-56 w-full object-cover" />
              <div className="pointer-events-none absolute inset-x-10 top-1/2 h-px -translate-y-1/2 bg-status-red/60" />
            </div>
            <p className="mt-2.5 text-center text-[12.5px] text-text-subtle" aria-live="polite">
              {status ?? (cam === "starting" ? "Starting camera…" : "Point at the barcode")}
            </p>
            <button
              type="button"
              disabled={cam !== "scanning" || busy}
              onClick={snapLabel}
              className="mt-3 w-full rounded-2xl border border-border px-4 py-3 text-center text-[12.5px] font-semibold disabled:opacity-50"
            >
              Snap the label instead
            </button>
          </>
        )}
      </div>
    </Sheet>
  );
}
