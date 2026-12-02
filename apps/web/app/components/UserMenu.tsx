// apps/web/app/components/UserMenu.tsx
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";

const navButtonClass =
  "px-4 py-2 rounded-xl text-sm font-medium text-text-light-body dark:text-gray-300 hover:bg-white dark:hover:bg-dark-800 hover:text-text-light-heading dark:hover:text-white transition-all duration-150 hover:shadow-subtle";

export default function UserMenu() {
  const router = useRouter();
  const { data: session, isPending } = authClient.useSession();

  if (isPending || !session) {
    return (
      <Link href="/sign-in" className={navButtonClass}>
        Sign In
      </Link>
    );
  }

  async function handleSignOut() {
    await authClient.signOut();
    router.push("/");
    router.refresh();
  }

  return (
    <>
      <span className="text-sm text-text-light-body dark:text-gray-300">
        {session.user.name || session.user.email}
      </span>
      <button onClick={handleSignOut} className={navButtonClass}>
        Sign Out
      </button>
    </>
  );
}
