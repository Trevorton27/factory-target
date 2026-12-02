// apps/web/app/components/AuthForm.tsx
"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";

type Provider = "github" | "google";

const PROVIDER_LABELS: Record<Provider, string> = {
  github: "GitHub",
  google: "Google",
};

const REDIRECT_TO = "/learn";

const inputClass =
  "w-full px-3 py-2 rounded-xl border border-light-border dark:border-dark-700 bg-white dark:bg-dark-800 text-text-light-heading dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500";
const buttonClass =
  "w-full px-4 py-2 rounded-xl text-sm font-medium transition-all duration-150 disabled:opacity-50";

export default function AuthForm({
  mode,
  providers,
}: {
  mode: "sign-in" | "sign-up";
  providers: Provider[];
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const isSignUp = mode === "sign-up";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);

    const { error } = isSignUp
      ? await authClient.signUp.email({ name, email, password })
      : await authClient.signIn.email({ email, password });

    setPending(false);
    if (error) {
      setError(error.message ?? "Something went wrong. Please try again.");
      return;
    }
    router.push(REDIRECT_TO);
    router.refresh();
  }

  async function handleSocial(provider: Provider) {
    setError(null);
    setPending(true);
    // Redirects to the provider; only returns here on failure
    const { error } = await authClient.signIn.social({ provider, callbackURL: REDIRECT_TO });
    if (error) {
      setPending(false);
      setError(error.message ?? "Something went wrong. Please try again.");
    }
  }

  return (
    <div className="w-full max-w-sm p-8 rounded-2xl bg-white dark:bg-dark-850 shadow-card-light border border-light-border dark:border-dark-700">
      <h1 className="text-2xl font-bold mb-6 text-text-light-heading dark:text-white">
        {isSignUp ? "Create your account" : "Sign in"}
      </h1>

      <form onSubmit={handleSubmit} className="space-y-4">
        {isSignUp && (
          <input
            className={inputClass}
            placeholder="Name"
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        )}
        <input
          className={inputClass}
          type="email"
          placeholder="Email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <input
          className={inputClass}
          type="password"
          placeholder="Password"
          autoComplete={isSignUp ? "new-password" : "current-password"}
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        <button
          type="submit"
          disabled={pending}
          className={`${buttonClass} bg-blue-600 hover:bg-blue-700 text-white`}
        >
          {isSignUp ? "Sign up" : "Sign in"}
        </button>
      </form>

      {providers.length > 0 && (
        <div className="mt-6 space-y-2">
          <p className="text-center text-xs text-text-light-body dark:text-gray-400">or continue with</p>
          {providers.map((provider) => (
            <button
              key={provider}
              type="button"
              disabled={pending}
              onClick={() => handleSocial(provider)}
              className={`${buttonClass} border border-light-border dark:border-dark-700 text-text-light-heading dark:text-white hover:bg-gray-50 dark:hover:bg-dark-800`}
            >
              {PROVIDER_LABELS[provider]}
            </button>
          ))}
        </div>
      )}

      <p className="mt-6 text-center text-sm text-text-light-body dark:text-gray-400">
        {isSignUp ? (
          <>Already have an account? <Link href="/sign-in" className="text-blue-600 hover:underline">Sign in</Link></>
        ) : (
          <>New here? <Link href="/sign-up" className="text-blue-600 hover:underline">Create an account</Link></>
        )}
      </p>
    </div>
  );
}
