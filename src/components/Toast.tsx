import { X } from 'lucide-react';

export interface ToastMessage {
  id: number;
  text: string;
  tone?: 'info' | 'success' | 'error' | 'warning';
}

export function ToastBanner({
  toast,
  onClose,
}: {
  toast: ToastMessage | null;
  onClose: () => void;
}) {
  if (!toast || !toast.text) return null;

  const toneClass =
    toast.tone === 'success'
      ? 'bg-[#EAF6EE] text-[#14532D] border-[#BBF7D0]'
      : toast.tone === 'error'
        ? 'bg-[#FEF2F2] text-[#7F1D1D] border-[#FECACA]'
        : toast.tone === 'warning'
          ? 'bg-[#FFFBEB] text-[#78350F] border-[#FDE68A]'
          : 'bg-white text-[#142422] border-[#DDE4E2]';

  return (
    <div className="fixed bottom-4 left-4 right-4 z-[100] flex justify-center pointer-events-none">
      <div
        role="status"
        className={`pointer-events-auto max-w-xl w-full flex items-start justify-between gap-3 px-4 py-3 rounded-lg border shadow-lg text-sm font-medium ${toneClass}`}
      >
        <span className="leading-snug">{toast.text}</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup pemberitahuan"
          className="shrink-0 opacity-70 hover:opacity-100 p-0.5"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
