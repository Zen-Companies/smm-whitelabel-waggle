import Link from "next/link";
import { PRIMARY } from "../setup-frame";
import { rememberLine, WORDS } from "./day";

/** The post they said looks good, as the results screens show it. */
export interface DayPost {
  text: string;
  /** A link that works for an hour; null without a photo. */
  photo: string | null;
  /** How many things they showed Waggle. */
  things: number;
}

/**
 * Screen 8 (approved 17 Dec): after connecting, "Your post is ready" on "Nothing to catch up on" and
 * at the top of "Here's what Waggle found". Only when they tapped Looks good, until it's posted.
 */
export function DayPostCard({ post }: { post: DayPost | null | undefined }) {
  if (!post) return null;
  return (
    <section
      aria-labelledby="day-post-title"
      className="border-honey bg-surface flex flex-col gap-3 rounded-2xl border-2 p-4"
    >
      <h2 id="day-post-title" className="font-display text-[20px] leading-tight font-semibold">
        {WORDS.postReady}
      </h2>
      {post.photo && (
        // eslint-disable-next-line @next/next/no-img-element -- the owner's own photo
        <img src={post.photo} alt="" className="max-h-[260px] w-full rounded-xl object-cover" />
      )}
      <p className="text-ink text-[15px] break-words whitespace-pre-wrap">{post.text}</p>
      <Link href="/setup/first-post?day=1" className={`${PRIMARY} w-full no-underline`}>
        {WORDS.seePost}
      </Link>
      {post.things > 0 && (
        <p className="text-success text-[13px] font-semibold">{rememberLine(post.things)}</p>
      )}
    </section>
  );
}
