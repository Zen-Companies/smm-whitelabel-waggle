"use client";

import { useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { removeMenuPhoto, saveMenuPhoto } from "./menu-photo-actions";

// The menu photo (Teach redesign part 3, decision 6b): in Business info, and in the automations
// chat's "missing menu" question. A phone photo is made smaller here (the long side 1600 px, a
// JPEG) so it fits the 2 MB picture limit. Errors show in place; no toasts.

/** Bigger originals are fine: the browser makes them smaller first. */
const ORIGINAL_MAX = 15 * 1024 * 1024;
const LONG_SIDE = 1600;

/** A photo made smaller in the browser: the long side at most 1600 px, JPEG. */
async function smaller(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("unreadable"));
      i.src = url;
    });
    const scale = Math.min(1, LONG_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("no blob"))), "image/jpeg", 0.85),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Picks a photo, makes it smaller and saves it; the saved photo's URL, or an error line. */
export function useMenuPhotoUpload(onSaved: (url: string) => void) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const pick = (file: File | undefined) => {
    setError(null);
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setError("Only PNG or JPG pictures.");
      return;
    }
    if (file.size > ORIGINAL_MAX) {
      setError(`That file is ${Math.round(file.size / 1024 / 1024)} MB. Pick one under 15 MB.`);
      return;
    }
    start(async () => {
      let blob: Blob;
      try {
        blob = await smaller(file);
      } catch {
        setError("Couldn't read that picture. Try another one.");
        return;
      }
      const data = new FormData();
      data.set("photo", new File([blob], "menu.jpg", { type: "image/jpeg" }));
      const res = await saveMenuPhoto(data).catch(() => ({
        error: "Couldn't upload. Try again.",
        url: undefined,
      }));
      if (res.url) onSaved(res.url);
      else setError(res.error ?? "Couldn't upload. Try again.");
    });
  };
  return { pick, pending, error };
}

/** "Add a menu photo": a button opening the photo picker (the chat's missing-menu question). */
export function AddMenuPhotoButton({
  onSaved,
  disabled,
}: {
  onSaved: (url: string) => void;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const { pick, pending, error } = useMenuPhotoUpload(onSaved);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <Button
        type="button"
        variant="secondary"
        disabled={disabled || pending}
        onClick={() => input.current?.click()}
      >
        {pending ? "Adding…" : "Add a menu photo"}
      </Button>
      {error && (
        <p role="alert" className="text-danger w-full text-sm">
          {error}
        </p>
      )}
    </>
  );
}

/**
 * Business info → Menu photo: the photo (or none), with Add a menu photo / Replace photo and
 * Remove. Automations that send it follow at once (decision 13).
 */
export function MenuPhotoCard({ url, canEdit }: { url: string | null; canEdit: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [shown, setShown] = useState(url);
  const { pick, pending, error } = useMenuPhotoUpload((next) => setShown(next));
  const [removing, startRemove] = useTransition();
  const [removeError, setRemoveError] = useState<string | null>(null);
  const busy = pending || removing;
  return (
    <section aria-labelledby="menu-photo" className="flex flex-col gap-2 border-t pt-3">
      <h3 id="menu-photo" className="font-semibold">
        Menu photo
      </h3>
      {shown ? (
        // eslint-disable-next-line @next/next/no-img-element -- a public storage URL
        <img
          src={shown}
          alt="Your menu"
          className="border-line max-h-48 w-full rounded-lg border object-contain"
        />
      ) : (
        <p className="meta">
          A photo of your menu. Automations can send it when someone asks for the menu.
        </p>
      )}
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => {
              pick(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            {pending ? "Adding…" : shown ? "Replace photo" : "Add a menu photo"}
          </Button>
          {shown && (
            <button
              type="button"
              disabled={busy}
              className="hover:text-ink text-ink-2 flex min-h-11 items-center px-3 text-sm"
              onClick={() =>
                startRemove(async () => {
                  setRemoveError(null);
                  const res = await removeMenuPhoto().catch(() => ({
                    error: "Couldn't remove it. Try again.",
                    url: undefined,
                  }));
                  if (res.error) setRemoveError(res.error);
                  else setShown(null);
                })
              }
            >
              {removing ? "Removing…" : "Remove"}
            </button>
          )}
        </div>
      )}
      {(error || removeError) && (
        <p role="alert" className="text-danger text-sm">
          {error ?? removeError}
        </p>
      )}
    </section>
  );
}
