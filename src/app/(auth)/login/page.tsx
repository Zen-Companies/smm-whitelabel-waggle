import { Suspense } from "react";
import { AuthSplit } from "@/features/auth";
import { AuthForm, prefillEmail } from "@/features/tenants";
export const metadata = { title: "Sign in" };

// `next`: an AI assistant's consent page sends people here first (MCP), or Connect after a used
// sign-in link (Fix 8); the action checks it (signInNext), and Google's sign-in keeps it too.
async function Form({ searchParams }: PageProps<"/login">) {
  const { next, error, email, from } = await searchParams;
  return (
    <AuthForm
      mode="login"
      next={typeof next === "string" ? next : undefined}
      error={typeof error === "string" ? error : undefined}
      // Fix 9: "You already have a login" → Sign in, the email filled in.
      email={prefillEmail(email)}
      // Fix 8: a one-time sign-in link from the in-app card was used or expired.
      switched={from === "switch"}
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
