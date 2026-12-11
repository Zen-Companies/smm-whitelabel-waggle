import { redirect } from "next/navigation";
import { Brand } from "@/components/app/brand";
import { Button } from "@/components/ui/button";
import { platformLabel } from "@/lib/social/platforms";
import { getServiceClient } from "@/lib/supabase/service";
import { FINISH_ENDED_PATH } from "./connect-finish";
import { peekFinishLink } from "./connect-finish-server";

// "Finish on my computer" (owner, 9 Dec): the emailed link opens this page and the owner taps the
// button. Some work email systems open every link to check it; opening this page uses nothing up,
// so only the owner's tap (a POST to /connect/finish) spends the one-time link.

export async function FinishConfirmView({ token }: { token: string | undefined }) {
  const link = await peekFinishLink(getServiceClient(), token, new Date());
  if (!link || !token) redirect(`${FINISH_ENDED_PATH}?why=expired`);
  const label = platformLabel(link.platform);
  return (
    <section className="card flex w-full max-w-[480px] flex-col items-start gap-4 p-7">
      <Brand />
      <h1 className="font-display text-2xl font-semibold">Finish connecting {label}</h1>
      <form action="/connect/finish" method="post">
        <input type="hidden" name="t" value={token} />
        <Button type="submit" variant="primary">
          Finish on this computer
        </Button>
      </form>
    </section>
  );
}
