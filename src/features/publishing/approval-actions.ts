"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getTenantFor, NOT_ALLOWED } from "@/features/tenants";
import { getSocialProvider } from "@/lib/social";
import { getServiceClient } from "@/lib/supabase/service";
import { NOTE_MAX } from "./approval";
import { approvePost, deleteHeldPost, sendBackPost } from "./post-approval";

// Drafts and approval (Posts Round 5, part 2): Approve and Send back with a note (Owners and
// Admins, on Today, the calendar's post panel and the list), and Delete draft (its author, Owners
// and Admins). Every answer is said in place (no toasts).

export type ApproveState =
  | { done: string; repeatProblem?: string }
  | { error: string }
  /** The picked time has passed: "Post now or pick a new time" in place. */
  | { passed: true; canPostNow: boolean };

const approveSchema = z.object({
  postId: z.uuid(),
  /** The Owner's answer to a passed time: now, or a new time (ISO with offset). */
  postNow: z.boolean().optional(),
  at: z.iso.datetime({ offset: true }).optional(),
});

export async function approvePostAction(input: {
  postId: string;
  postNow?: boolean;
  at?: string;
}): Promise<ApproveState> {
  const parsed = approveSchema.safeParse(input);
  if (!parsed.success) return { error: "Something went wrong. Reload the page." };
  const tenant = await getTenantFor("posts.approve");
  if (!tenant) return { error: NOT_ALLOWED };
  const { postId, postNow, at } = parsed.data;
  const result = await approvePost(
    { db: getServiceClient(), social: getSocialProvider },
    {
      tenantId: tenant.id,
      userId: tenant.userId,
      postId,
      ...(postNow
        ? { choice: { now: true as const } }
        : at
          ? { choice: { at: new Date(at) } }
          : {}),
    },
  );
  revalidatePath("/posts");
  revalidatePath("/today");
  if (!result.ok) {
    if (result.error === "passed") return { passed: true, canPostNow: result.canPostNow };
    if (result.error === "too_soon") return { error: "Pick a time at least 5 minutes from now." };
    return { error: "This post isn't waiting any more. Reload the page." };
  }
  const extra = result.repeatProblem ? { repeatProblem: result.repeatProblem } : {};
  switch (result.outcome) {
    case "published":
      return { done: "Approved. It's posting now.", ...extra };
    case "scheduled":
      return { done: "Approved. It goes out at its time.", ...extra };
    case "queued":
      return { done: "Approved. It goes in the next free posting time.", ...extra };
    case "waiting":
      return { done: "Approved. It goes out as soon as posting is possible again.", ...extra };
    case "failed":
      return {
        error: `Approved, but it couldn't be posted: ${result.error ?? "try again from the post."}`,
      };
  }
}

export type SendBackState = { done?: boolean; error?: string };

const sendBackSchema = z.object({
  postId: z.uuid(),
  note: z.string().max(NOTE_MAX, `Keep the note under ${NOTE_MAX} characters.`),
});

export async function sendBackAction(
  _prev: SendBackState,
  formData: FormData,
): Promise<SendBackState> {
  const parsed = sendBackSchema.safeParse({
    postId: formData.get("postId"),
    note: formData.get("note") ?? "",
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Something went wrong. Reload the page." };
  }
  const tenant = await getTenantFor("posts.approve");
  if (!tenant) return { error: NOT_ALLOWED };
  const result = await sendBackPost(getServiceClient(), {
    tenantId: tenant.id,
    userId: tenant.userId,
    postId: parsed.data.postId,
    note: parsed.data.note,
  });
  if (!result.ok) return { error: "This post isn't waiting any more. Reload the page." };
  revalidatePath("/posts");
  revalidatePath("/today");
  return { done: true };
}

export type DeleteHeldState = { done?: boolean; error?: string };

export async function deleteHeldAction(
  _prev: DeleteHeldState,
  formData: FormData,
): Promise<DeleteHeldState> {
  const id = z.uuid().safeParse(formData.get("postId"));
  if (!id.success) return { error: "Something went wrong. Reload the page." };
  const tenant = await getTenantFor("posts.write");
  if (!tenant) return { error: NOT_ALLOWED };
  const result = await deleteHeldPost(getServiceClient(), {
    tenantId: tenant.id,
    userId: tenant.userId,
    role: tenant.role,
    postId: id.data,
  });
  if (!result.ok) {
    return {
      error:
        result.error === "not_yours"
          ? "Only the person who wrote it, or an Owner or Admin, can delete it."
          : "It isn't here any more. Reload the page.",
    };
  }
  revalidatePath("/posts");
  revalidatePath("/today");
  return { done: true };
}
