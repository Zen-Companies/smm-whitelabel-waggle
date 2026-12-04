"use client";

import { Camera, Film } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn } from "cn";
import { EmptyCell } from "@/components/app/empty-spot";
import { StateLabel } from "@/components/app/state-mark";

/**
 * The composer's "Add photos or videos" drop area (Posts media, approved 16 Nov), shared with
 * setup's first post (quiet accounts, 4 Dec feedback): drop files here, or pick Photos or Video.
 * The file inputs live with the caller (`imageFor`, `videoFor` are their ids); `extra` holds other
 * pickers (the composer's OneDrive). `max` above 1 says a post takes several (a carousel).
 */
export function MediaDropZone({
  imageFor,
  videoFor,
  onFiles,
  imageMb,
  max,
  extra,
  soon = false,
  title = "Add photos or videos",
  hint = "Drop them here, or pick. Several make a carousel.",
  videoOnly = false,
}: {
  imageFor: string;
  videoFor: string;
  onFiles: (files: File[]) => void;
  imageMb: number;
  max: number;
  extra?: ReactNode;
  /** "Google Drive, coming soon" under the limits (the composer). */
  soon?: boolean;
  title?: string;
  hint?: string;
  /** Only a video is taken (setup's first post on TikTok): no Photos button. */
  videoOnly?: boolean;
}) {
  const [dragging, setDragging] = useState(false);
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        onFiles([...(e.dataTransfer.files ?? [])]);
      }}
      className={cn(
        "flex flex-col items-center gap-2.5 rounded-2xl border-[1.5px] border-dashed px-3.5 py-5 text-center transition-colors",
        dragging ? "border-honey bg-honey-tint" : "border-line-strong bg-honey-tint/40",
      )}
    >
      <EmptyCell size={34} />
      <b className="text-[15px] font-semibold">{title}</b>
      <span className="text-ink-2 text-[13px]">{hint}</span>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {!videoOnly && (
          <label
            htmlFor={imageFor}
            className="border-line-strong bg-surface hover:bg-subtle inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border px-3.5 text-sm font-semibold"
          >
            <Camera className="size-[18px]" strokeWidth={1.8} aria-hidden />
            Photos
          </label>
        )}
        <label
          htmlFor={videoFor}
          className="border-line-strong bg-surface hover:bg-subtle inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border px-3.5 text-sm font-semibold"
        >
          <Film className="size-[18px]" strokeWidth={1.8} aria-hidden />
          {videoOnly ? "Upload a video" : "Video"}
        </label>
        {extra}
      </div>
      <span className="text-ink-3 text-xs">
        {videoOnly ? "" : `Photos: JPG, PNG or WebP, up to ${imageMb} MB · `}Videos: MP4, MOV or
        WebM
        {max > 1 ? ` · Up to ${max} in one post` : ""}
      </span>
      {soon && (
        <StateLabel state="soon" className="text-[13px]">
          Google Drive, coming soon
        </StateLabel>
      )}
    </div>
  );
}
