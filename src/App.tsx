import React, { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { ErpShell } from './components/erp/ErpShell';
import { LoginPortal } from './components/public/LoginPortal';
import { PublicWebsite } from './components/public/PublicWebsite';
import { ToastViewport } from './components/ui/Primitives';
import { AuthProvider, useAuth } from './context/AuthContext';

function AppRouter({
  quotaExceeded,
  dismissQuotaBanner,
}: {
  quotaExceeded: boolean;
  dismissQuotaBanner: () => void;
}) {
  const { user, toasts, dismissToast } = useAuth();
  const [view, setView] = useState<'public' | 'login' | 'erp'>('public');
  const [loginRoleTab, setLoginRoleTab] = useState<string>('staff');

  useEffect(() => {
    if (user && view === 'login') {
      setView('erp');
    } else if (!user && view === 'erp') {
      setView('public');
    }
  }, [user, view]);

  return (
    <>
      {quotaExceeded && (
        <div
          role="status"
          className="sticky top-0 z-[70] flex items-center justify-between gap-3 border-b border-amber-300 bg-amber-50 px-4 py-2 text-xs text-amber-950 no-print"
        >
          <span className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            Google Maps free quota exceeded — set up a billing account or enter your own API key to continue.
          </span>
          <button
            type="button"
            onClick={dismissQuotaBanner}
            aria-label="Dismiss Google Maps quota notice"
            className="rounded p-1 hover:bg-amber-200/60"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {user && view === 'erp' ? (
        <ErpShell onVisitPublicSite={() => setView('public')} />
      ) : view === 'login' ? (
        <LoginPortal initialRoleTab={loginRoleTab} onBackHome={() => setView('public')} />
      ) : (
        <PublicWebsite
          quotaExceeded={quotaExceeded}
          isAuthenticated={Boolean(user)}
          onOpenLogin={(roleTab) => {
            if (user) {
              setView('erp');
              return;
            }
            if (roleTab) setLoginRoleTab(roleTab);
            setView('login');
          }}
        />
      )}

      <ToastViewport toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}

export default function App() {
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  useEffect(() => {
    const handler = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  return (
    <AuthProvider>
      <AppRouter
        quotaExceeded={quotaExceeded}
        dismissQuotaBanner={() => setQuotaExceeded(false)}
      />
    </AuthProvider>
  );
}
