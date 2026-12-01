import { normalizeGtin } from "@dentax/domain";
import { useEffect, useRef, useState } from "react";
import { Dialog, Type } from "../ui";
import { readCameraFrame } from "./ean-decoder";

export function CameraScan({
  open,
  onClose,
  onCode,
}: {
  open: boolean;
  onClose: () => void;
  onCode: (value: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const onCodeRef = useRef(onCode);
  const [status, setStatus] = useState("The camera is starting.");
  onCodeRef.current = onCode;

  useEffect(() => {
    if (!open) return;
    setStatus("The camera is starting.");
    const video = videoRef.current;
    if (video === null) return;
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer = 0;
    const canvas = document.createElement("canvas");

    async function start(): Promise<void> {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus("This browser has no camera API.");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
          audio: false,
        });
      } catch {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        } catch {
          if (!stopped) setStatus("The camera did not start.");
          return;
        }
      }
      if (stopped || stream === null || video === null) {
        stream?.getTracks().forEach((track) => track.stop());
        return;
      }
      video.srcObject = stream;
      await video.play();
      if (!stopped) setStatus("Point the camera at a barcode.");
      timer = window.setInterval(() => {
        void scan();
      }, 400);
    }

    async function scan(): Promise<void> {
      if (stopped || video === null || video.videoWidth === 0) return;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (context === null) return;
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      try {
        const raw = await readCameraFrame(canvas);
        if (stopped || raw === null) return;
        const normalized = normalizeGtin(raw.trim());
        if (!normalized.ok) return;
        stopped = true;
        window.clearInterval(timer);
        stream?.getTracks().forEach((track) => track.stop());
        onCodeRef.current(normalized.value);
      } catch {
        if (!stopped) setStatus("The barcode decoder did not load.");
      }
    }

    void start();
    return () => {
      stopped = true;
      window.clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
      if (video.srcObject instanceof MediaStream) {
        video.srcObject.getTracks().forEach((track) => track.stop());
      }
      video.srcObject = null;
    };
  }, [open]);

  return (
    <Dialog open={open} title="Camera" onClose={onClose}>
      <div className="grid gap-4">
        <Type variant="body">{status}</Type>
        <video
          ref={videoRef}
          className="w-full rounded-field bg-ink"
          playsInline
          muted
          autoPlay
        />
      </div>
    </Dialog>
  );
}
