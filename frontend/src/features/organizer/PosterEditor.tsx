import { ImageIcon } from "@phosphor-icons/react";
import { useRef, useState } from "react";
import { Button } from "../../components/ui/Button";
import { FormMessage } from "../../components/ui/FormMessage";
import { errorMessage } from "../../lib/api-errors";
import { useRemovePoster, useUploadPoster } from "./organizer.hooks";
import type { OwnEventDetail } from "./organizer.types";

// The same rules as the API, checked here first so a wrong file is refused before it is sent.
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 5 * 1024 * 1024;

function problemWith(file: File): string | undefined {
  if (!ACCEPTED_TYPES.includes(file.type)) return "Choose a JPEG, PNG or WebP picture.";
  if (file.size > MAX_BYTES) return "This picture is over 5 MB. Choose a smaller one.";
}

/** Shows the event's poster, and lets the organizer upload, replace or remove it. */
export function PosterEditor({ event }: { event: OwnEventDetail }) {
  const upload = useUploadPoster(event.id);
  const remove = useRemovePoster(event.id);
  const fileInput = useRef<HTMLInputElement>(null);
  const [fileProblem, setFileProblem] = useState<string>();
  const isBusy = upload.isPending || remove.isPending;

  function send(file: File | undefined): void {
    if (!file) return;
    const problem = problemWith(file);
    setFileProblem(problem);
    remove.reset();
    if (problem) upload.reset();
    else upload.mutate(file);
  }

  const failure = upload.error ?? remove.error;
  const message = fileProblem ?? (failure ? errorMessage(failure) : undefined);

  return (
    <section aria-labelledby="poster-title" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="poster-title" className="heading-6">
          Poster
        </h2>
        <p className="caption-2 text-ink-tertiary">
          JPEG, PNG or WebP, up to 5 MB. A wide picture works best. You can change it at any time.
        </p>
      </div>

      {event.posterUrl ? (
        <img
          src={event.posterUrl}
          alt={`Poster of ${event.title}`}
          className="aspect-video w-full rounded-2xl border border-line object-cover"
        />
      ) : (
        <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line-strong bg-surface-subtle text-ink-tertiary">
          <ImageIcon size={32} aria-hidden="true" />
          <p className="caption-1">No poster yet</p>
        </div>
      )}

      {message && <FormMessage tone="error">{message}</FormMessage>}

      <div className="flex flex-wrap gap-2">
        {/* The real file input stays hidden, and the button opens it */}
        <input
          ref={fileInput}
          type="file"
          accept={ACCEPTED_TYPES.join(",")}
          aria-label="Choose a poster picture"
          className="sr-only"
          tabIndex={-1}
          onChange={(change) => {
            send(change.target.files?.[0]);
            // Lets the same file be chosen again after a failed attempt
            if (fileInput.current) fileInput.current.value = "";
          }}
        />
        <Button variant="secondary" disabled={isBusy} onClick={() => fileInput.current?.click()}>
          {upload.isPending
            ? "Uploading the poster"
            : event.posterUrl
              ? "Replace the poster"
              : "Upload a poster"}
        </Button>
        {event.posterUrl && (
          <Button
            variant="secondary"
            disabled={isBusy}
            onClick={() => {
              setFileProblem(undefined);
              upload.reset();
              remove.mutate();
            }}
          >
            {remove.isPending ? "Removing the poster" : "Remove the poster"}
          </Button>
        )}
      </div>
    </section>
  );
}
