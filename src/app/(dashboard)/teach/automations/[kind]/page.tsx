import { notFound, redirect } from "next/navigation";
import { isAutomationKind } from "@/features/automations";

// Plain props type: the generated route types need `next typegen`.
type Props = { params: Promise<{ kind: string }> };

/**
 * The old tabs' addresses (/teach/automations/comment|flows|sequences|links): the tabs went
 * (board "RAutomationsNoTabs", 10 Dec), so they open My automations, every kind in one list.
 */
export default async function AutomationKindPage({ params }: Props) {
  const { kind } = await params;
  if (!isAutomationKind(kind)) notFound();
  redirect("/teach/automations?view=mine");
}
