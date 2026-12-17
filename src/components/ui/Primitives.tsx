import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import type { ToastMessage } from '../../context/AuthContext';

export function ToastViewport({
  toasts,
  onDismiss,
}: {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-[60] flex max-w-sm flex-col gap-2 no-print">
      {toasts.map((t) => {
        const icon =
          t.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          ) : t.type === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
          ) : (
            <Info className="h-4 w-4 shrink-0 text-[#0f2347] dark:text-[#c6922c]" />
          );

        return (
          <div
            key={t.id}
            role="status"
            className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 shadow-lg dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <span className="mt-0.5">{icon}</span>
            <span className="flex-1 leading-snug">{t.message}</span>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  maxWidth = 'max-w-xl',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px] no-print"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${maxWidth} max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900`}
      >
        <div className="sticky top-0 z-10 flex items-start justify-between border-b border-slate-200 bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
            {subtitle && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function Card({
  title,
  subtitle,
  action,
  children,
  className = '',
}: {
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 ${className}`}
    >
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div>
            {title && <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>}
            {subtitle && <p className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>}
          </div>
          {action && <div>{action}</div>}
        </div>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

export function KpiMetric({
  label,
  value,
  subtext,
  tone = 'default',
}: {
  label: string;
  value: string | number;
  subtext?: string;
  tone?: 'default' | 'success' | 'warning' | 'danger';
}) {
  const toneClass =
    tone === 'success'
      ? 'text-emerald-700 dark:text-emerald-400'
      : tone === 'warning'
      ? 'text-amber-700 dark:text-amber-400'
      : tone === 'danger'
      ? 'text-red-700 dark:text-red-400'
      : 'text-slate-900 dark:text-slate-100';

  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 dark:border-slate-800 dark:bg-slate-900">
      <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</div>
      <div className={`mt-1 text-xl font-bold tracking-tight tabular-nums ${toneClass}`}>{value}</div>
      {subtext && <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{subtext}</div>}
    </div>
  );
}

export function StatusText({ status }: { status: string }) {
  const s = (status || '').toLowerCase();
  const color =
    ['active', 'approved', 'paid', 'present', 'cleared', 'settled', 'completed', 'matched', 'online', 'published'].includes(s)
      ? 'text-emerald-700 dark:text-emerald-400'
      : ['pending', 'pending_verification', 'submitted', 'under_review', 'partially_paid', 'late', 'in_progress', 'requested', 'verified'].includes(s)
      ? 'text-amber-700 dark:text-amber-400'
      : ['rejected', 'overdue', 'absent', 'bounced', 'cancelled', 'revoked', 'lost', 'withdrawn', 'offline', 'unassigned_card'].includes(s)
      ? 'text-red-700 dark:text-red-400'
      : 'text-slate-600 dark:text-slate-300';

  const label = status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  return <span className={`text-xs font-semibold ${color}`}>{label}</span>;
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-dashed border-slate-300 px-6 py-10 text-center dark:border-slate-700">
      <p className="text-sm font-medium text-slate-800 dark:text-slate-200">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function LoadingRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2.5">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-9 w-full animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
      ))}
    </div>
  );
}

export function PrivateFileButton({
  filePath,
  label = 'View Attachment',
}: {
  filePath: string;
  label?: string;
}) {
  const [opening, setOpening] = React.useState(false);
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(null);
  const [mimeType, setMimeType] = React.useState<string>('');
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const handleOpen = async () => {
    setOpening(true);
    setErrorMsg(null);
    try {
      const { authFetch } = await import('../../lib/firebase');
      const res = await authFetch(`/api/admin/private-file?path=${encodeURIComponent(filePath)}`);
      if (!res.ok) throw new Error('File unavailable');
      const blob = await res.blob();
      setMimeType(blob.type);
      const url = URL.createObjectURL(blob);
      setPreviewUrl(url);
    } catch {
      setErrorMsg('Unable to load attachment.');
    } finally {
      setOpening(false);
    }
  };

  const handleClose = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        disabled={opening}
        className="text-xs font-medium text-[#0f2347] underline underline-offset-2 hover:text-[#c6922c] disabled:opacity-50 dark:text-sky-400"
      >
        {opening ? 'Opening...' : label}
      </button>
      {errorMsg && <span className="ml-2 text-xs text-red-600">{errorMsg}</span>}
      <Modal
        open={Boolean(previewUrl)}
        onClose={handleClose}
        title="Private Document Preview"
        subtitle={filePath}
        maxWidth="max-w-3xl"
      >
        {previewUrl && (
          <div className="space-y-3">
            {mimeType.includes('pdf') ? (
              <iframe title="Document Preview" src={previewUrl} className="h-[65vh] w-full rounded border border-slate-200 dark:border-slate-700" />
            ) : (
              <img src={previewUrl} alt="Document preview" className="mx-auto max-h-[65vh] rounded border border-slate-200 object-contain dark:border-slate-700" />
            )}
            <div className="flex justify-end">
              <a
                href={previewUrl}
                download={filePath.split('/').pop() || 'document'}
                className="rounded-lg bg-[#0f2347] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1a3668]"
              >
                Download File
              </a>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

export async function downloadAuthenticatedBlob(url: string, filename: string) {
  const { authFetch } = await import('../../lib/firebase');
  const res = await authFetch(url);
  if (!res.ok) {
    let msg = 'Download failed.';
    try {
      const err = await res.json();
      msg = err.error || msg;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 15_000);
}
