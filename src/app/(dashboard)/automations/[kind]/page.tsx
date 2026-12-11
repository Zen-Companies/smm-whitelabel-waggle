import { notFound, redirect } from "next/navigation";
import { isAutomationKind } from "@/features/automations";
import { automationsHref } from "@/lib/routes";

// Plain props type: the generated route types need `next typegen`.
type Props = { params: Promise<{ kind: string }> };

/**
 * The old kind tabs' addresses (/automations/comment|flows|sequences|links): the tabs went
 * (board "RAutomationsNoTabs", 10 Dec), so they open My automations, every kind in one list.
 */
export default async function AutomationKindPage({ params }: Props) {
  const { kind } = await params;
  if (!isAutomationKind(kind)) notFound();
  redirect(automationsHref("mine"));
}
