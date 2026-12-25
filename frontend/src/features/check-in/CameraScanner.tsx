import { VideoCameraSlashIcon } from "@phosphor-icons/react";
import type QrScanner from "qr-scanner";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Button } from "../../components/ui/Button";

/** Reading a code takes a moment on older phones, and more would only drain the battery. */
const SCANS_PER_SECOND = 10;

/** A code that was out of the picture for this long counts as a new scan. */
const OUT_OF_VIEW_MS = 2_000;

interface CameraScannerProps {
  /** While this is false, the camera stays on but codes are ignored. */
  isActive: boolean;
  onScan: (code: string) => void;
}

/** Reads QR codes with the camera. The pictures never leave the browser. */
export function CameraScanner({ isActive, onScan }: CameraScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hasRead = useRef(false);
  const lastSeen = useRef({ code: "", at: 0 });
  const [state, setState] = useState<"starting" | "on" | "failed">("starting");
  const [attempt, setAttempt] = useState(0);

  // The camera sees the same code many times a second, but it must count as one scan. That is
  // still so after the answer: the guest's phone is often in front of the camera a bit longer,
  // and reading it again would tell someone who was just let in that their ticket is used.
  const handleRead = useEffectEvent((code: string) => {
    const now = Date.now();
    const { code: lastCode, at } = lastSeen.current;
    const isStillThere = code === lastCode && now - at < OUT_OF_VIEW_MS;
    lastSeen.current = { code, at: now };
    if (!isActive || hasRead.current || isStillThere) return;
    hasRead.current = true;
    onScan(code);
  });

  useEffect(() => {
    if (isActive) hasRead.current = false;
  }, [isActive]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let scanner: QrScanner | undefined;
    let isGone = false;

    // Loaded only here, because nobody but the people at the door needs it
    const opening = import("qr-scanner").then(({ default: Scanner }) => {
      if (isGone) return;
      scanner = new Scanner(video, ({ data }) => handleRead(data), {
        preferredCamera: "environment",
        maxScansPerSecond: SCANS_PER_SECOND,
        highlightScanRegion: true,
        returnDetailedScanResult: true,
      });
      return scanner.start();
    });
    opening.then(
      () => !isGone && setState("on"),
      () => !isGone && setState("failed"),
    );

    return () => {
      isGone = true;
      // Also turns the camera off
      scanner?.destroy();
    };
  }, [attempt]);

  function tryAgain(): void {
    setState("starting");
    setAttempt((count) => count + 1);
  }

  return (
    <div className="relative isolate flex aspect-square w-full items-center justify-center overflow-hidden rounded-3xl bg-surface-inverted">
      {/* Never hide it, only cover it: qr-scanner would shrink a hidden video to nothing */}
      <video
        ref={videoRef}
        muted
        playsInline
        aria-label="The picture from your camera"
        className="size-full object-cover"
      />
      {state !== "on" && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 bg-surface-inverted p-6 text-center">
          {state === "starting" ? (
            <p role="status" className="body-5 text-ink-inverted-secondary">
              Starting the camera. Your browser may ask if this page can use it.
            </p>
          ) : (
            <>
              <VideoCameraSlashIcon size={32} className="text-ink-inverted" aria-hidden="true" />
              <p role="alert" className="body-5 max-w-xs text-ink-inverted-secondary">
                The camera could not be started. Allow this page to use it in your browser, or type
                the code of the ticket below.
              </p>
              <Button variant="secondary" onClick={tryAgain}>
                Try again
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
