import AuthForm from '@/components/AuthForm';
import { enabledSocialProviders } from '@/lib/auth-server';

export const dynamic = 'force-dynamic';

export default function SignUpPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-b from-blue-50 to-white dark:from-gray-900 dark:to-gray-800">
      <AuthForm mode="sign-up" providers={enabledSocialProviders} />
    </div>
  );
}
