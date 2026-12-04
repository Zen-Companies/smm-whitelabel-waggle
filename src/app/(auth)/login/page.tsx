import { Suspense } from "react";
import { AuthSplit } from "@/features/auth";
import { AuthForm, prefillEmail } from "@/features/tenants";
export const metadata = { title: "Sign in" };

// `next`: an AI assistant's consent page sends people here first (MCP); the action checks it.
async function Form({ searchParams }: PageProps<"/login">) {
  const { next, error, email } = await searchParams;
  return (
    <AuthForm
      mode="login"
      next={typeof next === "string" ? next : undefined}
      error={typeof error === "string" ? error : undefined}
      // Fix 9: "You already have a login" → Sign in, the email filled in.
      email={prefillEmail(email)}
    />
  );
}

export default function LoginPage(props: PageProps<"/login">) {
  return (
    <AuthSplit kind="signin">
      <Suspense fallback={<AuthForm mode="login" />}>
        <Form {...props} />
      </Suspense>
    </AuthSplit>
  );
}
