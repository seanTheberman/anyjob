"use client";

import { Camera } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type Props = {
  label: string;
  video?: boolean;
  onCapture: (file: File) => void;
};

const button = "rounded-lg bg-red-600 px-4 py-2 font-semibold text-white disabled:opacity-50";
const fallback = "Use Browse files or continue on your phone.";

export function VerificationCamera({ label, video = false, onCapture }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="inline-flex items-center justify-center gap-2 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm font-semibold text-red-700"
        onClick={() => setOpen(true)}
      >
        <Camera className="h-4 w-4" />
        {label}
      </button>
      {open && (
        <CaptureDialog
          key={label}
          label={label}
          video={video}
          close={() => setOpen(false)}
          onCapture={(file) => {
            setOpen(false);
            onCapture(file);
          }}
        />
      )}
    </>
  );
}

function CaptureDialog({ label, video, onCapture, close }: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const [ready, setReady] = useState(false);
  const [recording, setRecording] = useState(false);
  const [preview, setPreview] = useState<{ file: File; url: string } | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const active = useRef(false);

  function stopTracks() {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  }
  function stopRecording() {
    if (recorder.current?.state === "recording") recorder.current.stop();
  }
  function fail(reason: string) {
    stopRecording();
    stopTracks();
    setReady(false);
    setRecording(false);
    setError(reason + " " + fallback);
  }

  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    const release = () => {
      active.current = false;
      stopRecording();
      stopTracks();
    };
    window.addEventListener("pagehide", release);
    return () => {
      window.removeEventListener("pagehide", release);
      release();
      modal.close();
    };
  }, []);
  useEffect(() => {
    if (preview) return () => URL.revokeObjectURL(preview.url);
    active.current = true;
    let cancelled = false;
    async function start() {
      if (!navigator.mediaDevices?.getUserMedia || (video && typeof MediaRecorder === "undefined")) {
        fail("This browser cannot capture here. Use a supported browser over HTTPS.");
        return;
      }
      try {
        const feed = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: video ? "user" : "environment" },
            width: { ideal: video ? 960 : 1920 },
            height: { ideal: video ? 540 : 1080 },
          },
        });
        if (cancelled || !active.current) {
          feed.getTracks().forEach((track) => track.stop());
          return;
        }
        stream.current = feed;
        const view = player.current!;
        view.srcObject = feed;
        await view.play();
        if (!cancelled) setReady(true);
      } catch (e) {
        if (!cancelled)
          fail(
            e instanceof DOMException && e.name === "NotAllowedError"
              ? "Camera access denied. Allow it in your browser settings and retry."
              : "Could not start the camera.",
          );
      }
    }
    void start();
    return () => {
      cancelled = true;
      stopTracks();
    };
  }, [attempt, video, preview]);
  useEffect(() => {
    if (!recording) return;
    const timer = window.setTimeout(stopRecording, 30000);
    return () => window.clearTimeout(timer);
  }, [recording]);

  function review(blob: Blob | null, name: string) {
    if (!active.current) return;
    stopTracks();
    setReady(false);
    setRecording(false);
    if (!blob?.size) {
      fail("Capture was empty. Please retry.");
      return;
    }
    const file = new File([blob], name, { type: blob.type.split(";")[0] });
    setPreview({ file, url: URL.createObjectURL(file) });
  }
  function capture() {
    const view = player.current;
    if (!view || !stream.current || !view.videoWidth || !view.videoHeight) {
      fail("No video signal. Check your camera.");
      return;
    }
    try {
      if (!video) {
        const canvas = document.createElement("canvas");
        canvas.width = view.videoWidth;
        canvas.height = view.videoHeight;
        const context = canvas.getContext("2d");
        if (!context) {
          fail("Photo capture is unavailable.");
          return;
        }
        setReady(false);
        context.drawImage(view, 0, 0);
        canvas.toBlob((blob) => review(blob, "identity.jpg"), "image/jpeg", 0.95);
        return;
      }
      const mimeType = ["video/webm", "video/mp4"].find((type) => MediaRecorder.isTypeSupported(type));
      if (!mimeType) {
        fail("This browser cannot record a supported video.");
        return;
      }
      const rec = new MediaRecorder(stream.current, { mimeType, videoBitsPerSecond: 1500000 });
      recorder.current = rec;
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      rec.onerror = () => {
        rec.onstop = null;
        fail("Recording was interrupted.");
      };
      rec.onstop = () => review(new Blob(chunks, { type: mimeType }), "selfie." + mimeType.split("/")[1]);
      rec.start();
      setRecording(true);
    } catch {
      fail("Could not capture. Please retry.");
    }
  }
  return (
    <dialog
      ref={dialog}
      aria-label={label}
      onCancel={close}
      className="m-auto w-[min(92vw,36rem)] rounded-2xl bg-white p-5 text-left text-slate-900 shadow-xl backdrop:bg-black/60"
    >
      <h3 className="text-xl font-bold">{label}</h3>
      <p className="my-3 text-sm">
        {video
          ? "Hold your ID next to your face. Look ahead, then slowly turn your head left and right. Recording stops after 30 seconds. No audio."
          : "Keep all four corners in view. Check that the text is sharp and there is no glare."}
      </p>
      {error ? (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      ) : preview ? (
        video ? (
          <video src={preview.url} controls playsInline className="max-h-[50vh] w-full" />
        ) : (
          <img src={preview.url} alt="Document preview" className="max-h-[50vh] w-full object-contain" />
        )
      ) : (
        <video ref={player} playsInline muted className="max-h-[50vh] w-full rounded-lg bg-black" />
      )}
      <div className="mt-4 flex flex-wrap justify-end gap-4 text-sm">
        <button type="button" onClick={close}>
          Cancel
        </button>
        {(error || preview) && (
          <button
            type="button"
            onClick={() => {
              setError("");
              setPreview(null);
              setAttempt((n) => n + 1);
            }}
          >
            {error ? "Retry" : "Retake"}
          </button>
        )}
        {preview ? (
          <button type="button" className={button} onClick={() => onCapture(preview.file)}>
            Use {video ? "video" : "photo"}
          </button>
        ) : (
          !error && (
            <button
              type="button"
              disabled={!ready}
              className={button}
              onClick={recording ? stopRecording : capture}
            >
              {recording ? "Stop recording" : video ? "Start recording" : "Take photo"}
            </button>
          )
        )}
      </div>
    </dialog>
  );
}
