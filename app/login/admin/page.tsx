import AuthSplit from "@/components/AuthSplit";
import AdminSignInForm from "@/components/AdminSignInForm";
import { safeCallbackUrl } from "@/lib/safeCallbackUrl";

export const metadata = { title: "Admin sign in" };

export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string }>;
}) {
  const { callbackUrl } = await searchParams;
  return (
    <AuthSplit>
      <AdminSignInForm
        callbackUrl={safeCallbackUrl(callbackUrl)}
        eyebrow="Admin sign-in"
        heading="Admin login"
        subtext="Restricted to workspace administrators."
        // "Get started" → /plans → /register: the way to create a new organization, now that the home page's
        // Admin login comes here directly instead of through the /login picker.
        showRegisterLink
      />
    </AuthSplit>
  );
}
