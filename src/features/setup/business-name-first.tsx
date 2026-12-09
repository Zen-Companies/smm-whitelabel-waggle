import Link from "next/link";
import { AddBrandForm } from "@/features/tenants";
import { combsFilled } from "./card-first";
import { SetupCombs } from "./combs";

// Card-first's "Connect later" (approved 30 Nov): with no account to take the name from, the one
// question setup needs, then Today (its setup line connects later). Card-first sign-ups who connect
// are never asked: the name comes from the account ("Looks good / Change" in setup).

export function BusinessNameFirst({ orgId, orgName }: { orgId: string; orgName: string }) {
  return (
    <section aria-labelledby="name-title" className="flex flex-col gap-5">
      <SetupCombs on={combsFilled("connect")} />
      <div className="flex flex-col gap-1.5">
        <h1 id="name-title" className="page-title">
          What’s your business called?
        </h1>
        <p className="text-ink-2 m-0 text-[15px]">
          So Waggle can use it in replies. Connect your accounts whenever you’re ready, from Today.
        </p>
      </div>
      <div className="card p-5 md:p-6">
        <AddBrandForm
          orgId={orgId}
          orgName={orgName}
          cancelHref={null}
          submitLabel="Next"
          autoFocus
          first
          next="/today"
        />
      </div>
      <Link href="/connect" className="action-link self-start text-sm">
        Connect an account instead
      </Link>
    </section>
  );
}
