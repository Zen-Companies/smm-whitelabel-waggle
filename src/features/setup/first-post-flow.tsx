"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "cn";
import { PlatformMark } from "@/components/app/platform-mark";
import {
  firstPostStatus,
  copyPagePhotoAction,
  loadPagePhotos,
  postFirstPost,
  prepareFirstPostVideo,
  saveFirstPostFact,
  skipFirstPostFact,
  uploadFirstPostPhoto,
  writeFirstPostAction,
} from "./first-post-actions";
import {
  ACCEPT,
  addOthersLine,
  EVERYWHERE_PLATFORMS,
  FREE_POST_USED,
  factToAsk,
  ideaChips,
  IDEA_MAX,
  MEDIA_REQUIRED_LINE,
  mediaProblem,
  mediaRule,
  type FactAsk,
  type PagePhoto,
} from "./first-post";
import type { FirstPostScreen, LivePost } from "./first-post-data";
import { postSavedPost, savedPostStatus } from "./next-posts-actions";
import { SAVED_POST_USED } from "./next-posts";
import type { WriteMode } from "./first-post-prompt";
import {
  CHIP,
  FactCard,
  FlowFooter,
  OUTLINE,
  PostPreview,
  ProblemBox,
  WhereItGoes,
  type PreviewMedia,
} from "./first-post-parts";
import { PRIMARY, QUIET } from "./setup-frame";

// Quiet accounts, part 2 (board "Quiet accounts: the whole flow", approved 4 Dec), at
// /setup/first-post: 2 "What's new at <business> this week?" → Next → 2b "Add a photo or video" →
// Write it for me → 3 "Here's your post" → Post now → 4 "Your first post is live". One screen at a
// time, computer and phone. Nothing goes out until Post now; feedback in place, never a toast.

type Step = "idea" | "photo" | "post" | "live";

/** The photo or video going with the post: uploaded (ours already) or picked from the page. */
type Chosen =
  | {
      from: "upload";
      url: string;
      type: "image" | "video";
      preview: string;
      seconds: number | null;
      width: number | null;
      height: number | null;
    }
  | { from: "page"; id: string; picture: string };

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

function readVideo(
  file: File,
): Promise<{ seconds: number | null; width: number | null; height: number | null }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const el = document.createElement("video");
    el.preload = "metadata";
    el.muted = true;
    const done = (v: { seconds: number | null; width: number | null; height: number | null }) => {
      URL.revokeObjectURL(url);
      resolve(v);
    };
    el.onloadedmetadata = () =>
      done({
        seconds: Number.isFinite(el.duration) ? el.duration : null,
        width: el.videoWidth || null,
        height: el.videoHeight || null,
      });
    el.onerror = () => done({ seconds: null, width: null, height: null });
    el.src = url;
  });
}

function readPhoto(src: string): Promise<{ width: number | null; height: number | null }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () =>
      resolve({ width: img.naturalWidth || null, height: img.naturalHeight || null });
    img.onerror = () => resolve({ width: null, height: null });
    img.src = src;
  });
}

/** PUT to the upload link with progress (fetch can't report upload progress). */
function put(url: string, file: File, onProgress: (pct: number) => void): Promise<boolean> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", file.type);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300);
    xhr.onerror = () => resolve(false);
    xhr.send(file);
  });
}

/**
 * A saved post from step 5, posted by hand (6b, Option A, approved 4 Dec): the same photo step
 * (2b), preview and Post now, starting at the photo with Worker Bee's text.
 */
export interface SavedPostStart {
  id: string;
  title: string;
  text: string;
  /** It went out or is scheduled already: Post now is refused. */
  used: boolean;
}

export function FirstPostFlow({
  screen,
  saved = null,
}: {
  screen: FirstPostScreen;
  saved?: SavedPostStart | null;
}) {
  const [step, setStep] = useState<Step>(saved ? "photo" : screen.posted ? "live" : "idea");
  const [brandName, setBrandName] = useState(screen.brandName);
  const [facts, setFacts] = useState({
    namePending: screen.namePending,
    kindKnown: screen.kindKnown,
    hasPlace: screen.hasPlace,
  });
  const [done, setDone] = useState<FactAsk[]>([]);
  const [idea, setIdea] = useState(saved?.title ?? "");
  const [factValue, setFactValue] = useState("");
  const [kind, setKind] = useState<string | null>(null);
  const [kindWords, setKindWords] = useState("");
  const [factError, setFactError] = useState<string | null>(null);

  const [photos, setPhotos] = useState<PagePhoto[] | null>(null);
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [uploading, setUploading] = useState<number | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [media, setMedia] = useState<Media | null>(null);
  const [preview, setPreview] = useState<PreviewMedia | null>(null);

  const [text, setText] = useState(saved?.text ?? "");
  const [editing, setEditing] = useState(false);
  const [writeError, setWriteError] = useState<string | null>(null);
  // Without a card and the free post used: said before Post now, with the plan page.
  const [postError, setPostError] = useState<{ text: string; plan: boolean } | null>(
    saved
      ? saved.used
        ? { text: SAVED_POST_USED, plan: true }
        : null
      : screen.freeUsed
        ? { text: FREE_POST_USED, plan: true }
        : null,
  );
  const [live, setLive] = useState<LivePost | null>(saved ? null : screen.posted);
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<"write" | "post" | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const ideaRef = useRef<HTMLTextAreaElement>(null);

  const platforms = screen.destinations.map((d) => d.platform);
  const first = screen.destinations[0];
  const platformName = first?.label ?? "Facebook";
  const rule = mediaRule(platforms);
  const ask = factToAsk({ idea, tag: screen.tag, ...facts, done });
  const title = `What’s new at ${brandName.trim() || "your business"} this week?`;

  // 2b: the page's photos, listed once when the step opens.
  useEffect(() => {
    if (step !== "photo" || photos !== null) return;
    let on = true;
    loadPagePhotos()
      .then((r) => on && setPhotos(r.photos))
      .catch(() => on && setPhotos([]));
    return () => {
      on = false;
    };
  }, [step, photos]);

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
      (saved ? savedPostStatus({ id: saved.id }) : firstPostStatus())
        .then((r) => {
          if (r.post) setLive(r.post);
        })
        .catch(() => undefined);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [step, live, saved]);

  // --- Step 2 ---------------------------------------------------------------------------------

  const settleFact = async (): Promise<boolean> => {
    if (!ask) return true;
    if (ask === "kind") {
      if (!kind || (kind === "other" && !kindWords.trim())) {
        await skipFirstPostFact({ ask });
        setDone((d) => [...d, ask]);
        return true;
      }
      const r = await saveFirstPostFact({ ask, kind, words: kindWords });
      if (r.error) {
        setFactError(r.error);
        return false;
      }
      setFacts((f) => ({ ...f, kindKnown: true }));
      return true;
    }
    const value = factValue.trim();
    if (!value) {
      await skipFirstPostFact({ ask });
      setDone((d) => [...d, ask]);
      return true;
    }
    const r =
      ask === "name"
        ? await saveFirstPostFact({ ask, name: value })
        : await saveFirstPostFact({ ask, value });
    if (r.error) {
      setFactError(r.error);
      return false;
    }
    if (ask === "name") {
      setBrandName(value);
      setFacts((f) => ({ ...f, namePending: false }));
    } else setFacts((f) => ({ ...f, hasPlace: true }));
    setFactValue("");
    return true;
  };

  const next = () =>
    start(async () => {
      setFactError(null);
      if (!(await settleFact())) return;
      // Another fact still needed (the kind after the name): asked before moving on.
      const still = factToAsk({
        idea,
        tag: screen.tag,
        namePending: ask === "name" ? false : facts.namePending,
        kindKnown: ask === "kind" ? true : facts.kindKnown,
        hasPlace: ask === "place" ? true : facts.hasPlace,
        done: ask ? [...done, ask] : done,
      });
      if (still && still !== ask) return;
      setStep("photo");
    });

  const skipFact = () => {
    if (!ask) return;
    setFactError(null);
    setFactValue("");
    setDone((d) => [...d, ask]);
    void skipFirstPostFact({ ask });
  };

  const pickChip = (s: string) => {
    setIdea((v) => (v.trim() ? v : s));
    requestAnimationFrame(() => {
      const el = ideaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  };

  // --- Step 2b ---------------------------------------------------------------------------------

  const onFile = async (file: File) => {
    setPhotoError(null);
    const isVideo = file.type.startsWith("video/");
    const meta = isVideo ? await readVideo(file) : null;
    const problem = mediaProblem({ type: file.type, size: file.size, seconds: meta?.seconds });
    if (problem) {
      setPhotoError(problem);
      return;
    }
    const local = URL.createObjectURL(file);
    setUploading(0);
    if (isVideo) {
      const link = await prepareFirstPostVideo({
        type: file.type,
        size: file.size,
        seconds: meta?.seconds ?? null,
      });
      if ("error" in link) {
        setUploading(null);
        setPhotoError(link.error);
        return;
      }
      const ok = await put(link.uploadUrl, file, setUploading);
      setUploading(null);
      if (!ok) {
        setPhotoError("The video couldn’t be uploaded. Try again.");
        return;
      }
      setChosen({
        from: "upload",
        url: link.publicUrl,
        type: "video",
        preview: local,
        seconds: meta?.seconds ?? null,
        width: meta?.width ?? null,
        height: meta?.height ?? null,
      });
      return;
    }
    const size = await readPhoto(local);
    const fd = new FormData();
    fd.set("file", file);
    for (const p of platforms) fd.append("platforms", p);
    const r = await uploadFirstPostPhoto(fd);
    setUploading(null);
    if ("error" in r) {
      setPhotoError(r.error);
      return;
    }
    setChosen({
      from: "upload",
      url: r.url,
      type: "image",
      preview: local,
      seconds: null,
      ...size,
    });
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

  const writeItForMe = (skipPhoto: boolean) =>
    start(async () => {
      setPhotoError(null);
      let m: Media | null = null;
      if (!skipPhoto && chosen?.from === "upload") {
        m = {
          url: chosen.url,
          type: chosen.type,
          seconds: chosen.seconds,
          width: chosen.width,
          height: chosen.height,
        };
        setPreview({ src: chosen.preview, type: chosen.type });
      } else if (!skipPhoto && chosen?.from === "page") {
        setBusy("write");
        const r = await copyPagePhotoAction({ postId: chosen.id });
        setBusy(null);
        if ("error" in r) {
          setPhotoError(r.error);
          return;
        }
        m = { url: r.url, type: "image", seconds: null, width: null, height: null };
        setPreview({ src: chosen.picture, type: "image" });
      } else {
        setPreview(null);
      }
      setMedia(m);
      // A saved post keeps Worker Bee's text (step 5 wrote it); Write again is there.
      if (saved) {
        setStep("post");
        return;
      }
      setText("");
      setPostError(null);
      setStep("post");
      write("write", m, "");
    });

  // --- Step 3 ---------------------------------------------------------------------------------

  const postNow = () =>
    start(async () => {
      setBusy("post");
      setPostError(null);
      const r = saved
        ? await postSavedPost({ id: saved.id, text, media })
        : await postFirstPost({ text, media });
      setBusy(null);
      if (!r.ok) {
        setPostError({ text: r.error, plan: !!r.plan });
        return;
      }
      setLive(r.post);
      setStep("live");
    });

  if (!first) {
    return (
      <Shell>
        <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
          Your first post
        </h1>
        <p className="text-ink-2 text-[14px]">
          Connect your Facebook or Instagram page first, and Waggle helps you write your first post.
        </p>
        <div>
          <Link href="/connect" className={`${PRIMARY} no-underline`}>
            Connect
          </Link>
        </div>
      </Shell>
    );
  }

  if (step === "idea") {
    return (
      <Shell narrow>
        <div className="flex flex-col gap-1">
          <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
            {title}
          </h1>
          <p className="text-ink-2 text-[14px]">One line is enough. Waggle turns it into a post.</p>
        </div>
        <label htmlFor="first-post-idea" className="sr-only">
          {title}
        </label>
        <textarea
          id="first-post-idea"
          ref={ideaRef}
          value={idea}
          maxLength={IDEA_MAX}
          rows={2}
          onChange={(e) => setIdea(e.target.value)}
          placeholder="Lemon loaf is back Friday, 7 AM"
          className="border-line bg-surface min-h-[76px] rounded-xl border px-3 py-2.5 text-[15px]"
        />
        <div className="flex flex-col gap-2">
          <span className="text-ink-3 text-[13px]">Need an idea?</span>
          <div className="flex flex-wrap gap-2">
            {ideaChips(screen.tag).map((c) => (
              <button
                key={c.label}
                type="button"
                className={CHIP}
                onClick={() => pickChip(c.start)}
              >
                <span aria-hidden>{c.emoji}</span>
                {c.label}
              </button>
            ))}
          </div>
        </div>
        {ask && (
          <FactCard
            key={ask}
            ask={ask}
            value={factValue}
            onValue={setFactValue}
            kind={kind}
            kindWords={kindWords}
            onKind={setKind}
            onKindWords={setKindWords}
            onSkip={skipFact}
            saving={pending}
            error={factError}
          />
        )}
        <FlowFooter
          back={
            <Link href="/setup" className={`${QUIET} no-underline`}>
              ← Back
            </Link>
          }
        >
          <button
            type="button"
            className={PRIMARY}
            disabled={pending || !idea.trim()}
            onClick={next}
          >
            {pending ? "Saving…" : "Next"}
          </button>
        </FlowFooter>
      </Shell>
    );
  }

  if (step === "photo") {
    const required = rule === "required";
    const noPagePhotos = photos !== null && photos.length === 0;
    return (
      <Shell>
        <div className="flex flex-col gap-1">
          <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
            Add a photo or video
          </h1>
          <p className="text-ink-2 text-[14px]">
            Posts with a picture get seen more.
            <span className="hidden sm:inline"> One is enough.</span>
          </p>
        </div>
        <div className={cn("grid gap-3", !noPagePhotos && "sm:grid-cols-2")}>
          <div
            className={cn(
              "card flex flex-col items-center justify-center gap-2 border-dashed p-4 text-center sm:min-h-[220px]",
              chosen?.from === "upload" && "border-honey border-solid",
            )}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f) void onFile(f);
            }}
          >
            {chosen?.from === "upload" ? (
              <>
                {chosen.type === "video" ? (
                  <video
                    src={chosen.preview}
                    className="max-h-[160px] rounded-xl"
                    muted
                    playsInline
                    controls
                  />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element -- the owner's own photo
                  <img src={chosen.preview} alt="" className="max-h-[160px] rounded-xl" />
                )}
                <span className="text-success inline-flex items-center gap-1 text-[13px] font-semibold">
                  <Check className="size-4" aria-hidden /> Added
                </span>
                <button type="button" className={OUTLINE} onClick={() => fileRef.current?.click()}>
                  Choose another
                </button>
              </>
            ) : (
              <>
                <span aria-hidden className="hidden text-[26px] sm:block">
                  📷
                </span>
                <b className="hidden text-[14px] font-semibold sm:block">Upload a photo or video</b>
                <span className="text-ink-3 hidden text-[13px] sm:block">Drag it here, or</span>
                <button
                  type="button"
                  className={cn(OUTLINE, "w-full justify-start sm:w-auto sm:justify-center")}
                  disabled={uploading !== null}
                  onClick={() => fileRef.current?.click()}
                >
                  {uploading !== null ? (
                    `Uploading… ${uploading}%`
                  ) : (
                    <>
                      <span className="sm:hidden">📷 Take or choose a photo</span>
                      <span className="hidden sm:inline">Choose a file</span>
                    </>
                  )}
                </button>
                <span className="text-ink-3 text-[12px]">JPG, PNG, MP4 · up to 1 minute</span>
              </>
            )}
            <input
              ref={fileRef}
              type="file"
              accept={ACCEPT}
              className="sr-only"
              tabIndex={-1}
              aria-label="Upload a photo or video"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void onFile(f);
              }}
            />
          </div>
          {!noPagePhotos && (
            <section className="card flex flex-col gap-2 p-4" aria-label="From your page">
              <h2 className="text-[14px] font-semibold">From your page</h2>
              <p className="text-ink-3 hidden text-[13px] sm:block">
                Photos from your last posts on {platformName}
              </p>
              {photos === null ? (
                <div className="grid grid-cols-3 gap-2" aria-busy>
                  {Array.from({ length: 6 }, (_, i) => (
                    <span key={i} className="skeleton aspect-square rounded-lg" />
                  ))}
                </div>
              ) : (
                <ul className="grid grid-cols-3 gap-2">
                  {photos.map((p) => {
                    const on = chosen?.from === "page" && chosen.id === p.id;
                    return (
                      <li key={p.id}>
                        <button
                          type="button"
                          aria-pressed={on}
                          aria-label={`Photo from your page${on ? ", chosen" : ""}`}
                          onClick={() =>
                            setChosen(on ? null : { from: "page", id: p.id, picture: p.picture })
                          }
                          className={cn(
                            "bg-subtle relative block aspect-square w-full overflow-hidden rounded-lg",
                            on && "ring-honey ring-[3px]",
                          )}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element -- the page's own photo */}
                          <img src={p.picture} alt="" className="size-full object-cover" />
                          {on && (
                            <span
                              aria-hidden
                              className="bg-honey text-ink absolute top-1 right-1 flex size-5 items-center justify-center rounded-full"
                            >
                              <Check className="size-3" strokeWidth={3} />
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {chosen?.from === "page" && (
                <p className="text-ink-3 text-[12.5px]">{chosenLine(photos, chosen.id)}</p>
              )}
            </section>
          )}
        </div>
        {required && !chosen && <p className="text-ink-2 text-[13.5px]">{MEDIA_REQUIRED_LINE}</p>}
        {photoError && <ProblemBox>{photoError}</ProblemBox>}
        <FlowFooter
          back={
            saved ? (
              <Link
                href="/setup/waiting"
                className={cn(QUIET, "hidden no-underline sm:inline-flex")}
              >
                ← Back
              </Link>
            ) : (
              <button
                type="button"
                className={cn(QUIET, "hidden sm:inline-flex")}
                onClick={() => setStep("idea")}
              >
                ← Back
              </button>
            )
          }
        >
          {!required && (
            <button
              type="button"
              className={QUIET}
              disabled={pending || uploading !== null}
              onClick={() => writeItForMe(true)}
            >
              Skip, no photo
            </button>
          )}
          <button
            type="button"
            className={PRIMARY}
            disabled={pending || uploading !== null || (required && !chosen)}
            onClick={() => writeItForMe(false)}
          >
            {busy === "write" ? "Getting your photo…" : saved ? "Next" : "Write it for me"}
          </button>
        </FlowFooter>
      </Shell>
    );
  }

  if (step === "post") {
    const writing = busy === "write";
    return (
      <Shell wide>
        <div className="grid gap-5 md:grid-cols-[1.1fr_0.9fr]">
          <div className="flex min-w-0 flex-col gap-3">
            <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
              Here’s your post
            </h1>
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
            <WhereItGoes destinations={screen.destinations} connected={screen.connected} />
            <p className="text-ink-3 text-[13px]">Nothing goes out until you tap Post now.</p>
          </div>
        </div>
        {postError && (
          <ProblemBox>
            <span className="min-w-[200px] flex-1">{postError.text}</span>
            {postError.plan ? (
              <Link href="/plan" className={`${PRIMARY} no-underline`}>
                See plans
              </Link>
            ) : (
              <button type="button" className={OUTLINE} disabled={pending} onClick={postNow}>
                Try again
              </button>
            )}
          </ProblemBox>
        )}
        <FlowFooter
          back={
            <button type="button" className={QUIET} onClick={() => setStep("photo")}>
              ← Back
            </button>
          }
        >
          <button
            type="button"
            className={PRIMARY}
            disabled={pending || !text.trim() || (postError?.plan ?? false)}
            onClick={postNow}
          >
            {busy === "post" ? "Posting…" : "Post now"}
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
      <div className="grid gap-5 md:grid-cols-[1fr_0.95fr]">
        <div className="flex min-w-0 flex-col gap-3">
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
          <div className="min-w-0 self-start">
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

/** "1 chosen · from 12 Nov" under the page's photos. */
function chosenLine(photos: PagePhoto[] | null, id: string): string {
  const at = photos?.find((p) => p.id === id)?.createdTime;
  const day = at ? new Date(at) : null;
  if (!day || Number.isNaN(day.getTime())) return "1 chosen";
  return `1 chosen · from ${day.toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;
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
