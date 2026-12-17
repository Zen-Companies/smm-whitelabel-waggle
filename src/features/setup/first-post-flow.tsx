"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "cn";
import { PlatformMark } from "@/components/app/platform-mark";
import {
  imageMaxBytesFor,
  MediaDropZone,
  MediaStrip,
  POST_IMAGE_MAX_BYTES,
  POST_IMAGE_TYPES,
  POST_VIDEO_TYPES,
  uploadVideoFile,
  type StripItem,
} from "@/features/publishing/client";
import {
  firstPostIdeasAction,
  firstPostStatus,
  copyPagePhotoAction,
  loadPagePhotos,
  postFirstPost,
  uploadFirstPostPhoto,
  writeFirstPostAction,
} from "./first-post-actions";
import {
  addOthersLine,
  CONSENT_LINE,
  destinationNames,
  EVERYWHERE_PLATFORMS,
  firstStep,
  IDEA_MAX,
  mediaGate,
  mediaNeed,
  mediaNeedLine,
  mediaTypesFor,
  needsConsentFor,
  pagePhotosShown,
  pickOneFile,
  postButtonLabel,
  stepBefore,
  type FirstPostStep,
  type MediaState,
  type PagePhoto,
} from "./first-post";
import type { FirstPostScreen, LivePost } from "./first-post-data";
import { MORE_IDEAS_MAX, type IdeaDraft } from "./first-post-ideas";
import { copyDayPhoto } from "./day/post-actions";
import { postSavedPost, savedPostStatus } from "./next-posts-actions";
import { SAVED_POST_USED } from "./next-posts";
import type { WriteMode } from "./first-post-prompt";
import {
  FlowFooter,
  OUTLINE,
  PostPreview,
  ProblemBox,
  WhereItGoes,
  type PreviewMedia,
  TOP_BACK,
} from "./first-post-parts";
import { IdeaCards, PagePhotos } from "./first-post-write-parts";
import { PRIMARY, QUIET } from "./setup-frame";
import { Confetti, Lane3Top } from "./onboarding-steps";
import { dmRowLine } from "./engagement-path";
import { ENGAGEMENT_ANSWER_HREF } from "./quiet-view";

// Quiet accounts, part 2 (board "Quiet accounts: the whole flow", approved 4 Dec; owner's staging
// feedback 4 Dec), at /setup/first-post: 2 "What's new at <business> this week?" (the line, Need an
// idea? with 3 ready posts, and the photo or video, one page) → Write it for me (or Use this) →
// 3 "Here's your post" → Post now → 4 "Your first post is live". Computer and phone. Nothing goes
// out until Post now; feedback in place, never a toast.

/** The photo or video uploaded here, as the composer's strip shows it. */
interface Upload extends StripItem {
  url: string | null;
  width: number | null;
  height: number | null;
}

interface Media {
  url: string;
  type: "image" | "video";
  seconds: number | null;
  width: number | null;
  height: number | null;
}

const SETTLED = ["published", "partial", "failed", "cancelled"];
const POLL_MS = 4_000;
const POLL_TRIES = 30;

/** The page's idea drafts, kept for the session so a click never asks Worker Bee again. */
interface IdeasCache {
  drafts: IdeaDraft[];
  more: number;
}
const ideasKey = (businessId: string) => `waggle.first-post-ideas.${businessId}`;

function readIdeas(businessId: string): IdeasCache | null {
  try {
    const raw = sessionStorage.getItem(ideasKey(businessId));
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<IdeasCache>;
    if (!Array.isArray(v.drafts) || typeof v.more !== "number") return null;
    const drafts = v.drafts.filter(
      (d): d is IdeaDraft => typeof d?.title === "string" && typeof d?.text === "string",
    );
    return drafts.length ? { drafts, more: v.more } : null;
  } catch {
    return null;
  }
}

function saveIdeas(businessId: string, cache: IdeasCache) {
  try {
    sessionStorage.setItem(ideasKey(businessId), JSON.stringify(cache));
  } catch {
    // Private mode or full: the page still has them.
  }
}

/**
 * The post on its preview, kept for the session (owner's feedback 4 Dec): "+ Add" opens the plan
 * page, and its Back lands on the same preview with the same text and photo, not a blank page.
 */
interface KeptPost {
  idea: string;
  text: string;
  media: Media | null;
  preview: PreviewMedia | null;
  /** Started from this post of Your day with Waggle (17 Dec). */
  day?: string;
}
const keptKey = (businessId: string) => `waggle.first-post-kept.${businessId}`;

function readKept(businessId: string): KeptPost | null {
  try {
    const raw = sessionStorage.getItem(keptKey(businessId));
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<KeptPost>;
    if (typeof v.text !== "string" || !v.text.trim()) return null;
    return {
      idea: typeof v.idea === "string" ? v.idea : "",
      text: v.text,
      media: v.media && typeof v.media.url === "string" ? v.media : null,
      preview: v.preview && typeof v.preview.src === "string" ? v.preview : null,
      ...(typeof v.day === "string" ? { day: v.day } : {}),
    };
  } catch {
    return null;
  }
}

function writeKept(businessId: string, kept: KeptPost | null) {
  try {
    if (kept) sessionStorage.setItem(keptKey(businessId), JSON.stringify(kept));
    else sessionStorage.removeItem(keptKey(businessId));
  } catch {
    // Private mode or full: nothing kept.
  }
}

/**
 * A saved post from step 5, posted by hand (6b, Option A, approved 4 Dec): the same writing page
 * with Worker Bee's text in the box and the photo area, then the preview and Post now.
 */
export interface SavedPostStart {
  id: string;
  title: string;
  text: string;
  /** It went out or is scheduled already: Post now is refused. */
  used: boolean;
}

/** The post approved in Your day with Waggle (17 Dec), opened filled in with ?day=1. */
export interface DayPostStart {
  text: string;
  idea: string;
  /** Its photo, to show; it's copied to where posts are sent from when this opens. */
  photo: string | null;
}

/** The day's photo as an upload already on its way. */
const dayUpload = (src: string): Upload => ({
  key: "day",
  kind: "image",
  src,
  name: "photo",
  status: "uploading",
  progress: 0,
  error: null,
  seconds: null,
  url: null,
  width: null,
  height: null,
});

export function FirstPostFlow({
  screen,
  saved = null,
  fresh = false,
  day: dayGiven = null,
  connectAction,
}: {
  screen: FirstPostScreen;
  /** "+ Add" with a card: connect the platform and come back to the post (owner, 7 Dec). */
  connectAction?: (formData: FormData) => Promise<void>;
  saved?: SavedPostStart | null;
  /**
   * A new post after the first (decision 6, 5 Dec: Free owners keep posting by hand to their 1
   * account): opens on the write step even when the first post is live.
   */
  fresh?: boolean;
  day?: DayPostStart | null;
}) {
  const day = saved || fresh || screen.posted ? null : dayGiven;
  const dayNeed = mediaNeed(screen.destinations.map((d) => d.platform));
  // A photo can't go where a video is needed (TikTok).
  const dayPhoto = dayNeed.rule === "video" ? null : (day?.photo ?? null);
  const [step, setStep] = useState<FirstPostStep>(() => {
    if (!day) return firstStep({ saved: !!saved, posted: !fresh && !!screen.posted });
    // Straight to "Here's your post", unless this platform still needs a photo or video.
    const media = dayPhoto ? ("ready" as const) : ("none" as const);
    return mediaGate({ rule: dayNeed.rule, media, kind: "image", who: dayNeed.who }).ok
      ? "post"
      : "write";
  });
  // Walter's lane 3 look (part 3): the step bar and dots, for the first post in setup only.
  const lane3 = screen.combined && !saved && !fresh;
  const brandName = screen.brandName;
  const [idea, setIdea] = useState(saved?.title ?? day?.idea.slice(0, IDEA_MAX) ?? "");

  const dayDraft = day ? { title: day.idea.slice(0, 80), text: day.text } : null;
  const [drafts, setDrafts] = useState<IdeaDraft[] | null>(dayDraft && [dayDraft]);
  const [moreAsked, setMoreAsked] = useState(0);
  const [ideasBusy, setIdeasBusy] = useState(false);
  const [ideasError, setIdeasError] = useState<string | null>(null);
  const [picked, setPicked] = useState<IdeaDraft | null>(dayDraft);

  const [photos, setPhotos] = useState<PagePhoto[] | null>(null);
  const [upload, setUpload] = useState<Upload | null>(dayPhoto ? dayUpload(dayPhoto) : null);
  const [pagePick, setPagePick] = useState<PagePhoto | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [gateLine, setGateLine] = useState<string | null>(null);
  const [media, setMedia] = useState<Media | null>(null);
  const [preview, setPreview] = useState<PreviewMedia | null>(
    dayPhoto ? { src: dayPhoto, type: "image" } : null,
  );
  const uploadKey = useRef<string | null>(dayPhoto ? "day" : null);
  const uploadSeq = useRef(0);

  const [text, setText] = useState(saved?.text ?? day?.text ?? "");
  const [editing, setEditing] = useState(false);
  const [writeError, setWriteError] = useState<string | null>(null);
  // Without a card and the free post used: said before Post now, with the plan page.
  const [postError, setPostError] = useState<{ text: string; plan: boolean } | null>(
    saved?.used ? { text: SAVED_POST_USED, plan: true } : null,
  );
  const [live, setLive] = useState<LivePost | null>(saved || fresh ? null : screen.posted);
  // TikTok: the owner's consent on every post (the composer's tick).
  const [consent, setConsent] = useState(false);
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<"write" | "photo" | "post" | null>(null);
  const ideaRef = useRef<HTMLTextAreaElement>(null);

  const platforms = screen.destinations.map((d) => d.platform);
  const first = screen.destinations[0];
  const platformName = first?.label ?? "Facebook";
  // Onboarding fix 2: the rule of the platform(s) they connected (TikTok: a video; Instagram: a
  // photo or video; Facebook, LinkedIn: words alone or with a photo).
  const need = mediaNeed(platforms);
  const rule = need.rule;
  const placeNames = destinationNames(platforms);
  const showPagePhotos = pagePhotosShown(first?.platform, rule);
  const consentNeeded = needsConsentFor(platforms);
  const postLabel = postButtonLabel(platforms);
  const title = `What’s new at ${brandName.trim() || "your business"} this week?`;
  const imageMax = imageMaxBytesFor(platforms, POST_IMAGE_MAX_BYTES);
  const imageMb = Math.round(imageMax / 100_000) / 10;
  const mediaKind: "image" | "video" | null = upload ? upload.kind : pagePick ? "image" : null;
  const mediaState: MediaState = upload
    ? upload.status === "ready"
      ? "ready"
      : upload.status === "uploading"
        ? "uploading"
        : "failed"
    : pagePick
      ? "ready"
      : "none";

  // The day's photo, copied to where posts are sent from (once; taking it off stops waiting for it).
  const dayCopied = useRef(false);
  useEffect(() => {
    if (!dayPhoto || dayCopied.current) return;
    dayCopied.current = true;
    void (async () => {
      const r = await copyDayPhoto().catch(() => ({
        error: "That photo couldn’t be copied. Pick another, or upload one.",
      }));
      if (uploadKey.current !== "day") return;
      if ("url" in r) {
        setUpload((u) =>
          u?.key === "day" ? { ...u, status: "ready", url: r.url, progress: 100 } : u,
        );
        setMedia({ url: r.url, type: "image", seconds: null, width: null, height: null });
        return;
      }
      setUpload((u) => (u?.key === "day" ? { ...u, status: "error", error: r.error } : u));
      setPreview(null);
      setPhotoError(r.error);
      setStep("write");
    })();
  }, [dayPhoto]);
  const photoComing = upload?.key === "day" && upload.status === "uploading";

  // 2: the page's photos, listed once when the writing page opens.
  useEffect(() => {
    if (step !== "write" || photos !== null || !showPagePhotos) return;
    let on = true;
    loadPagePhotos()
      .then((r) => on && setPhotos(r.photos))
      .catch(() => on && setPhotos([]));
    return () => {
      on = false;
    };
  }, [step, photos, showPagePhotos]);

  // 4: the post's link and status, asked now and then until it's settled (never blocks).
  useEffect(() => {
    if (step !== "live" || !live) return;
    if (SETTLED.includes(live.status) && (live.url || live.status !== "published")) return;
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      if (tries > POLL_TRIES) {
        clearInterval(timer);
        return;
      }
      (saved ? savedPostStatus({ id: saved.id }) : firstPostStatus({ postId: live.id }))
        .then((r) => {
          if (r.post) setLive(r.post);
        })
        .catch(() => undefined);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [step, live, saved]);

  // --- Step 2: Need an idea? ----------------------------------------------------------------------

  const askIdeas = async (more: boolean) => {
    setIdeasError(null);
    if (!more) {
      const cached = readIdeas(screen.businessId);
      if (cached) {
        setDrafts(cached.drafts);
        setMoreAsked(cached.more);
        return;
      }
    }
    setIdeasBusy(true);
    const r = await firstPostIdeasAction({
      more,
      avoid: more && drafts ? drafts.map((d) => d.title.slice(0, 80)) : [],
    }).catch(() => ({
      ok: false as const,
      error: "Worker Bee couldn’t come up with ideas just now. Try again, or type your own line.",
    }));
    setIdeasBusy(false);
    if (!r.ok) {
      setIdeasError(r.error);
      if ("own" in r && r.own) ideaRef.current?.focus();
      return;
    }
    // Show 3 more adds them under the first ones.
    const nextMore = more ? moreAsked + 1 : moreAsked;
    const all = more && drafts ? [...drafts, ...r.drafts] : r.drafts;
    setDrafts(all);
    setMoreAsked(nextMore);
    saveIdeas(screen.businessId, { drafts: all, more: nextMore });
  };

  // --- Step 2: the photo or video (the composer's uploader, one file) ------------------------------

  const dropUpload = () => {
    if (upload?.src?.startsWith("blob:")) URL.revokeObjectURL(upload.src);
    uploadKey.current = null;
    setUpload(null);
  };

  const addFiles = (files: File[]) => {
    setPhotoError(null);
    setGateLine(null);
    const one = pickOneFile(
      files,
      mediaTypesFor(rule, { image: POST_IMAGE_TYPES, video: POST_VIDEO_TYPES }),
    );
    if ("error" in one) {
      setPhotoError(one.error);
      return;
    }
    if (one.note) setPhotoError(one.note);
    dropUpload();
    setPagePick(null);
    const { file, kind: fileKind } = one;
    uploadSeq.current += 1;
    const key = `u${uploadSeq.current}`;
    uploadKey.current = key;
    const src = fileKind === "image" ? URL.createObjectURL(file) : null;
    setUpload({
      key,
      kind: fileKind,
      src,
      name: file.name,
      status: "uploading",
      progress: 0,
      error: null,
      seconds: null,
      url: null,
      width: null,
      height: null,
    });
    const patch = (p: Partial<Upload>) =>
      setUpload((u) => (u && u.key === key ? { ...u, ...p } : u));
    if (fileKind === "image" && src) {
      const img = new Image();
      img.onload = () =>
        patch({ width: img.naturalWidth || null, height: img.naturalHeight || null });
      img.src = src;
      void (async () => {
        const fd = new FormData();
        fd.set("file", file);
        for (const p of platforms) fd.append("platforms", p);
        const r = await uploadFirstPostPhoto(fd).catch(() => ({
          error: "The image couldn't be uploaded. Try again.",
        }));
        if (uploadKey.current !== key) return;
        patch(
          "error" in r
            ? { status: "error", error: r.error }
            : { status: "ready", url: r.url, progress: 100 },
        );
      })();
      return;
    }
    void (async () => {
      const r = await uploadVideoFile(
        file,
        (progress) => patch({ progress }),
        () => uploadKey.current === key,
      );
      if (uploadKey.current !== key) return;
      patch(
        "error" in r
          ? { status: "error", error: r.error || "The video couldn't be uploaded. Try again." }
          : {
              status: "ready",
              url: r.url,
              progress: 100,
              seconds: r.seconds,
              width: r.width,
              height: r.height,
            },
      );
    })();
  };

  /** The photo or video going with the post, ready to send (a page photo is copied first). */
  const resolveMedia = async (): Promise<{ media: Media | null } | { error: string }> => {
    if (upload?.status === "ready" && upload.url) {
      setPreview({
        src: upload.kind === "video" ? upload.url : (upload.src ?? upload.url),
        type: upload.kind,
      });
      return {
        media: {
          url: upload.url,
          type: upload.kind,
          seconds: upload.seconds,
          width: upload.width,
          height: upload.height,
        },
      };
    }
    if (pagePick) {
      setBusy("photo");
      const r = await copyPagePhotoAction({ postId: pagePick.id });
      setBusy(null);
      if ("error" in r) return { error: r.error };
      setPreview({ src: pagePick.picture, type: "image" });
      return { media: { url: r.url, type: "image", seconds: null, width: null, height: null } };
    }
    setPreview(null);
    return { media: null };
  };

  const write = (mode: WriteMode, withMedia: Media | null, current: string) =>
    start(async () => {
      setBusy("write");
      setWriteError(null);
      const r = await writeFirstPostAction({ mode, idea, current, hasPhoto: !!withMedia });
      setBusy(null);
      if (r.ok) {
        setText(r.text);
        setEditing(false);
        return;
      }
      setWriteError(r.error);
      // At the AI cap: they write it themselves, starting from their line.
      if (r.own) {
        setText((t) => t || idea);
        setEditing(true);
      }
    });

  /**
   * Write it for me (the owner's line), Use this (an idea, as it is) or, for a saved post, Next:
   * the fact, then the photo rule, then on to Here's your post.
   */
  const goOn = (draft: IdeaDraft | null, noMedia = false) =>
    start(async () => {
      setPhotoError(null);
      const gate = noMedia
        ? ({ ok: true } as const)
        : mediaGate({ rule, media: mediaState, kind: mediaKind, who: need.who });
      if (!gate.ok) {
        setGateLine(gate.line);
        return;
      }
      setGateLine(null);
      if (noMedia) {
        dropUpload();
        setPagePick(null);
        setPreview(null);
      }
      const r = noMedia ? { media: null } : await resolveMedia();
      if ("error" in r) {
        setPhotoError(r.error);
        return;
      }
      setMedia(r.media);
      setPostError((e) => (e?.plan ? e : null));
      setEditing(false);
      setWriteError(null);
      setStep("post");
      if (saved) return;
      if (draft) {
        if (!idea.trim()) setIdea(draft.title);
        setText(draft.text);
        return;
      }
      setText("");
      write("write", r.media, "");
    });

  // Owner, 7 Dec: "Use this" on an idea only picks it (tap again to unpick), so the photo below
  // can still be added; the footer's "Use this" goes on, as it does for a written line.
  const pickDraft = (d: IdeaDraft) => {
    setPicked((p) => (p && p.title === d.title && p.text === d.text ? null : d));
  };

  // --- Step 3 ---------------------------------------------------------------------------------

  const postNow = () =>
    start(async () => {
      setBusy("post");
      setPostError(null);
      const r = saved
        ? await postSavedPost({ id: saved.id, text, media, consent })
        : await postFirstPost({ text, media, consent });
      setBusy(null);
      if (!r.ok) {
        setPostError({ text: r.error, plan: !!r.plan });
        return;
      }
      writeKept(screen.businessId, null);
      setLive(r.post);
      setStep("live");
    });

  // Back from the plan page: the same preview (a new first post only; saved posts have their own).
  // Read after the first paint: the server render has no session storage.
  useEffect(() => {
    if (saved || fresh || screen.posted) return;
    const id = setTimeout(() => {
      const kept = readKept(screen.businessId);
      // Opened from the day: its own post, unless it was already being changed here.
      if (!kept || (day && kept.day !== day.text)) return;
      setIdea(kept.idea);
      setText(kept.text);
      // The day's photo is being copied again: that one stays.
      if (!day || (kept.media && kept.media.type === "video")) {
        uploadKey.current = null;
        setUpload(null);
        setMedia(kept.media);
        setPreview(kept.preview);
      }
      setStep("post");
    }, 0);
    return () => clearTimeout(id);
  }, [saved, fresh, day, screen.posted, screen.businessId]);
  useEffect(() => {
    if (saved || step !== "post" || !text.trim()) return;
    writeKept(screen.businessId, {
      idea,
      text,
      media,
      preview,
      ...(day ? { day: day.text } : {}),
    });
  }, [saved, step, idea, text, media, preview, day, screen.businessId]);

  if (!first) {
    return (
      <Shell>
        <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
          Your first post
        </h1>
        <p className="text-ink-2 text-[14px]">
          Connect an account first, and Waggle helps you write your first post.
        </p>
        <div>
          <Link href="/connect" className={`${PRIMARY} no-underline`}>
            Connect
          </Link>
        </div>
      </Shell>
    );
  }

  if (step === "write") {
    const required = rule === "required";
    const videoOnly = rule === "video";
    const noPagePhotos = !showPagePhotos || (photos !== null && photos.length === 0);
    const working = pending || ideasBusy;
    const action = saved ? "Next" : picked ? "Use this" : "Write it for me";
    return (
      <Shell>
        {lane3 && <Lane3Top />}
        <Link href={saved ? "/setup/waiting" : "/setup"} className={TOP_BACK}>
          ← Back
        </Link>
        <div className="flex flex-col gap-1">
          {!saved && !lane3 && (
            <span className="text-ink-3 text-[13px] font-semibold">
              Your first post on {placeNames}
            </span>
          )}
          <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
            {saved ? saved.title : title}
          </h1>
          <p className="text-ink-2 text-[14px]">
            {saved
              ? "Worker Bee wrote it. Change anything, add a photo or video, then see how it looks."
              : "One line is enough. Waggle turns it into a post."}
          </p>
        </div>
        {saved ? (
          <>
            <label htmlFor="first-post-text" className="sr-only">
              Your post
            </label>
            <textarea
              id="first-post-text"
              value={text}
              maxLength={2200}
              rows={5}
              onChange={(e) => setText(e.target.value)}
              className="border-line bg-surface rounded-xl border px-3 py-2.5 text-[15px]"
            />
          </>
        ) : (
          <>
            <label
              htmlFor="first-post-idea"
              className={lane3 ? "text-ink-2 -mb-2 text-[13px] font-semibold" : "sr-only"}
            >
              {lane3 ? "Your line" : title}
            </label>
            <textarea
              id="first-post-idea"
              ref={ideaRef}
              value={idea}
              maxLength={IDEA_MAX}
              rows={2}
              onChange={(e) => {
                setIdea(e.target.value);
                setPicked(null);
              }}
              placeholder="Lemon loaf is back Friday, 7 AM"
              className="border-line bg-surface min-h-[76px] rounded-xl border px-3 py-2.5 text-[15px]"
            />
            {drafts === null && !ideasBusy ? (
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  className={cn(OUTLINE, "self-start")}
                  disabled={working}
                  onClick={() => void askIdeas(false)}
                >
                  <span aria-hidden>🐝</span> Need an idea?
                </button>
                {ideasError && (
                  <p role="alert" className="text-danger text-[13.5px]">
                    {ideasError}
                  </p>
                )}
              </div>
            ) : (
              <IdeaCards
                drafts={drafts}
                loading={ideasBusy}
                error={ideasError}
                picked={picked}
                canMore={moreAsked < MORE_IDEAS_MAX}
                disabled={working}
                onUse={pickDraft}
                onMore={() => void askIdeas(true)}
              />
            )}
          </>
        )}

        <section className="flex flex-col gap-2" aria-labelledby="first-post-media">
          <div className="flex flex-col">
            <h2 id="first-post-media" className="text-[15px] font-semibold">
              {videoOnly ? `${need.who} needs a video` : "Add a photo or video"}
            </h2>
            <p className="text-ink-3 text-[13px]">
              {videoOnly
                ? "Upload one from your phone or computer."
                : required
                  ? `${mediaNeedLine(need)} Posts with a picture get seen more.`
                  : "Posts with a picture get seen more. You can post without one too."}
            </p>
          </div>
          {/* The composer's inputs (Posts): one file here, photos and videos as Posts takes them. */}
          <input
            id="first-post-files"
            type="file"
            accept={(videoOnly
              ? [...POST_VIDEO_TYPES]
              : [...POST_IMAGE_TYPES, ...POST_VIDEO_TYPES]
            ).join(",")}
            onChange={(e) => {
              addFiles([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
            className="sr-only"
            tabIndex={-1}
          />
          <input
            id="first-post-image"
            type="file"
            accept={POST_IMAGE_TYPES.join(",")}
            onChange={(e) => {
              addFiles([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
            className="sr-only"
          />
          <input
            id="first-post-video"
            type="file"
            accept={POST_VIDEO_TYPES.join(",")}
            onChange={(e) => {
              addFiles([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
            className="sr-only"
          />
          <div className={cn("grid gap-3", !noPagePhotos && "sm:grid-cols-2")}>
            {upload ? (
              <div className="card p-4">
                <MediaStrip
                  items={[upload]}
                  addFor="first-post-files"
                  max={1}
                  help="Tap × to take it off and add another."
                  disabled={busy === "photo"}
                  onRemove={dropUpload}
                  onMove={() => undefined}
                  onTap={() => undefined}
                  onDropFiles={addFiles}
                />
              </div>
            ) : (
              <MediaDropZone
                imageFor="first-post-image"
                videoFor="first-post-video"
                onFiles={addFiles}
                imageMb={imageMb}
                max={1}
                title={videoOnly ? "Add a video" : "Add a photo or video"}
                hint="Drop it here, or pick one."
                videoOnly={videoOnly}
              />
            )}
            {!noPagePhotos && (
              <PagePhotos
                photos={photos}
                chosenId={pagePick?.id ?? null}
                platformName={platformName}
                onPick={(p) => {
                  setPhotoError(null);
                  setGateLine(null);
                  if (p) dropUpload();
                  setPagePick(p);
                }}
              />
            )}
          </div>
          {mediaState === "uploading" && (
            <span className="text-ink-3 text-[12.5px]">
              Keep this page open; a large video can take a minute.
            </span>
          )}
          {/* Text alone is fine here (Facebook, LinkedIn): board "Fix 2", 1b. Never for TikTok. */}
          {rule === "optional" && mediaState === "none" && (
            <button
              type="button"
              className={cn(OUTLINE, "self-start")}
              disabled={working || (saved ? !text.trim() : !picked && !idea.trim())}
              onClick={() => goOn(picked, true)}
            >
              Skip, no photo
            </button>
          )}
        </section>
        {gateLine && <ProblemBox>{gateLine}</ProblemBox>}
        {photoError && <ProblemBox>{photoError}</ProblemBox>}
        <FlowFooter>
          <button
            type="button"
            className={PRIMARY}
            disabled={
              working ||
              mediaState === "uploading" ||
              (saved ? !text.trim() : !picked && !idea.trim())
            }
            onClick={() => goOn(picked)}
          >
            {busy === "photo" ? "Getting your photo…" : pending ? "Saving…" : action}
          </button>
        </FlowFooter>
      </Shell>
    );
  }

  if (step === "post") {
    const writing = busy === "write";
    return (
      <Shell wide>
        {lane3 && <Lane3Top />}
        <button
          type="button"
          className={TOP_BACK}
          onClick={() => setStep(stepBefore("post") ?? "write")}
        >
          ← Back
        </button>
        <div className="grid gap-5 md:grid-cols-[1.1fr_0.9fr]">
          <div className="flex min-w-0 flex-col gap-3">
            <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
              Here’s your post
            </h1>
            {lane3 && (
              <p className="text-ink-2 -mt-2 text-[14px]">
                Change anything you like. Nothing goes out until you tap {postLabel}.
              </p>
            )}
            <span className="text-ink-3 text-[13px] font-semibold">
              How it looks on {placeNames}
            </span>
            {writing && !text ? (
              <div className="card flex items-center gap-2 p-4 text-[14px]" role="status">
                <span aria-hidden>🐝</span> Worker Bee is writing your post…
              </div>
            ) : (
              <PostPreview
                name={brandName}
                platform={platformName}
                when="Just now"
                text={text}
                media={preview}
                editor={
                  editing ? (
                    <textarea
                      aria-label="Your post"
                      value={text}
                      maxLength={2200}
                      rows={6}
                      onChange={(e) => setText(e.target.value)}
                      className="border-line bg-surface rounded-xl border px-3 py-2.5 text-[14px]"
                    />
                  ) : undefined
                }
              />
            )}
            {writeError && <ProblemBox>{writeError}</ProblemBox>}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={OUTLINE}
                disabled={pending}
                onClick={() => write("again", media, text)}
              >
                ↻ Write again
              </button>
              <button
                type="button"
                className={OUTLINE}
                disabled={pending || !text.trim()}
                onClick={() => write("shorter", media, text)}
              >
                Shorter
              </button>
              <button
                type="button"
                className={OUTLINE}
                aria-pressed={editing}
                disabled={writing}
                onClick={() => setEditing((e) => !e)}
              >
                {editing ? "✓ Done" : "✎ Edit"}
              </button>
            </div>
          </div>
          <div className="flex min-w-0 flex-col gap-3 md:pt-10">
            <WhereItGoes
              destinations={screen.destinations}
              connected={screen.connected}
              noCard={screen.noCard}
              connectAction={connectAction}
            />
            {consentNeeded && (
              <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1 text-sm">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  className="accent-ink mt-0.5 size-5 shrink-0"
                />
                <span>{CONSENT_LINE}</span>
              </label>
            )}
            <p className="text-ink-3 text-[13px]">Nothing goes out until you tap {postLabel}.</p>
          </div>
        </div>
        {postError && (
          <ProblemBox>
            <span className="min-w-[200px] flex-1">{postError.text}</span>
            {postError.plan ? (
              <Link
                // In onboarding, the onboarding's own plan page (HIG pass, 7 Dec), not Your plan.
                href={screen.combined ? "/connect-more?from=next-posts" : "/plan"}
                className={`${PRIMARY} no-underline`}
              >
                See plans
              </Link>
            ) : (
              <button type="button" className={OUTLINE} disabled={pending} onClick={postNow}>
                Try again
              </button>
            )}
          </ProblemBox>
        )}
        <FlowFooter>
          <button
            type="button"
            className={PRIMARY}
            disabled={
              pending ||
              photoComing ||
              !text.trim() ||
              (postError?.plan ?? false) ||
              (consentNeeded && !consent)
            }
            onClick={postNow}
          >
            {busy === "post" ? "Posting…" : postLabel}
          </button>
        </FlowFooter>
      </Shell>
    );
  }

  // Step 4: live (or on its way), with its link once the platform has it.
  const post = live;
  const livePlatform = post
    ? (screen.destinations.find((d) => d.platform === post.platform)?.label ?? platformName)
    : platformName;
  const failed = post?.status === "failed" || post?.status === "cancelled";
  const isLive = post?.status === "published" || post?.status === "partial";
  return (
    <Shell wide>
      {lane3 && <Lane3Top />}
      <div className="grid gap-5 md:grid-cols-[1fr_0.95fr]">
        <div className="relative flex min-w-0 flex-col gap-3">
          {lane3 && !failed && <Confetti />}
          {failed ? (
            <>
              <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
                Your post didn’t go out
              </h1>
              <ProblemBox>
                <span className="min-w-[200px] flex-1">
                  {post?.error ?? "The post couldn’t be published."}
                </span>
                <button
                  type="button"
                  className={OUTLINE}
                  onClick={() => {
                    if (post) {
                      setText(post.text);
                      if (post.media) {
                        setMedia({ ...post.media, seconds: null, width: null, height: null });
                        setPreview(preview ?? { src: post.media.url, type: post.media.type });
                      }
                    }
                    setPostError(null);
                    setStep("post");
                  }}
                >
                  Try again
                </button>
              </ProblemBox>
            </>
          ) : (
            <>
              <span
                aria-hidden
                className="bg-success text-surface inline-flex size-11 items-center justify-center rounded-full"
              >
                <Check className="size-6" strokeWidth={3} />
              </span>
              <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
                {saved ? "Your post is live" : "Your first post is live"}
              </h1>
              <p className="text-ink-2 text-[14px]" role="status">
                {isLive
                  ? `It’s on your ${livePlatform} page now.`
                  : `It’s going up on your ${livePlatform} page now.`}
              </p>
              {post?.url && (
                <a
                  href={post.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-ink self-start font-semibold underline"
                >
                  See it on {livePlatform} ↗
                </a>
              )}
            </>
          )}
          {lane3 && post && !failed && (
            <p className="border-line bg-subtle m-0 flex items-start gap-2 rounded-2xl border p-3 text-[13.5px] md:hidden">
              <PlatformMark platform={post.platform} size={18} />
              <span className="line-clamp-3">{post.text}</span>
            </p>
          )}
          {lane3 && screen.waiting && (
            <Link
              href={ENGAGEMENT_ANSWER_HREF}
              className="border-line bg-surface hover:border-honey text-ink flex items-center gap-3 rounded-2xl border px-3.5 py-3 no-underline"
            >
              <span aria-hidden className="text-[18px]">
                💬
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <b className="text-[14px] font-semibold">Next fix: your DMs</b>
                <span className="text-ink-2 text-[12.5px]">{dmRowLine(screen.waiting)}</span>
              </span>
              <span className="text-honey-text shrink-0 text-[13px] font-semibold underline">
                Answer it
              </span>
            </Link>
          )}
          <section className="border-honey-border bg-honey-tint flex flex-col gap-2 rounded-[18px] border p-4">
            <h2 className="text-[15px] font-semibold">One post. Every account.</h2>
            <span className="flex items-center gap-1" aria-hidden>
              {EVERYWHERE_PLATFORMS.map((p) => (
                <PlatformMark key={p} platform={p} size={22} />
              ))}
              <span className="text-ink-3 text-xs font-semibold">+</span>
            </span>
            <p className="text-[13.5px]">{addOthersLine(screen.connected)}</p>
          </section>
        </div>
        {post && (
          <div className={cn("min-w-0 self-start", lane3 && "hidden md:block")}>
            <PostPreview
              name={brandName}
              platform={livePlatform}
              when="Just now"
              text={post.text}
              media={
                preview ?? (post.media ? { src: post.media.url, type: post.media.type } : null)
              }
            />
          </div>
        )}
      </div>
      {saved ? (
        <FlowFooter>
          <Link href="/setup/waiting" className={`${PRIMARY} no-underline`}>
            Back to what’s waiting
          </Link>
        </FlowFooter>
      ) : (
        <FlowFooter
          back={
            <Link href="/setup/waiting" className={`${QUIET} no-underline`}>
              Done for now
            </Link>
          }
        >
          <Link href="/setup/next-posts" className={`${PRIMARY} no-underline`}>
            Plan my next posts
          </Link>
        </FlowFooter>
      )}
    </Shell>
  );
}

function Shell({
  children,
  narrow,
  wide,
}: {
  children: ReactNode;
  narrow?: boolean;
  wide?: boolean;
}) {
  return (
    <main
      className={cn(
        "mx-auto flex w-full flex-col gap-4 px-4 pt-6 pb-4 sm:pb-16 md:pt-8",
        narrow ? "max-w-[520px]" : wide ? "max-w-[860px]" : "max-w-[720px]",
      )}
    >
      {children}
    </main>
  );
}
