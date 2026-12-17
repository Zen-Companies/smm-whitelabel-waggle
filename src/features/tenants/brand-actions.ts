"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { makeNamedBrand } from "./add-brand";
import { sectionPath } from "./brand-pick";
import { openBrand } from "./brands";

/** Brand menu (T47): open another brand on the same section of the app. */
export async function switchBrand(formData: FormData): Promise<void> {
  const tenantId = z.uuid().safeParse(formData.get("tenantId"));
  const back = sectionPath(String(formData.get("returnTo") ?? ""));
  if (tenantId.success) await openBrand(tenantId.data);
  redirect(back);
}

export type AddBrandState = { error?: string; name?: string };

/**
 * Add a brand (T47, T54): makeNamedBrand in the organization named by the form (switcher,
 * /welcome), else the open one, then the new brand's first page. What's wrong is said in place.
 */
export async function addBrand(_prev: AddBrandState, formData: FormData): Promise<AddBrandState> {
  const raw = String(formData.get("name") ?? "");
  const orgId = z.uuid().safeParse(formData.get("orgId"));
  const made = await makeNamedBrand({ name: raw, ...(orgId.success && { orgId: orgId.data }) });
  if ("error" in made) return { error: made.error, name: raw };
  // Card-first's Connect later (30 Nov): named, then Today (setup waits for a connect). Any other
  // brand starts with setup.
  redirect(formData.get("next") === "/today" ? "/today" : "/setup");
}
