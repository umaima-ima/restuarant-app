import { X } from 'lucide-react';
import { useRestaurant } from '../context/RestaurantContext';

export function ToastContainer() {
  const { toasts, dismissToast } = useRestaurant();

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0"
    >
      {toasts.map((t) => {
        const borderCls =
          t.tone === 'error'
            ? 'border-rose-300 bg-rose-50 text-rose-950'
            : t.tone === 'success'
              ? 'border-emerald-300 bg-white text-stone-900'
              : 'border-stone-200 bg-white text-stone-900';

        return (
          <div
            key={t.id}
            className={`pointer-events-auto border rounded-xl px-4 py-3 shadow-lg flex items-start justify-between gap-3 ${borderCls}`}
          >
            <div className="min-w-0">
              <p className="text-xs font-semibold">{t.title}</p>
              {t.message && (
                <p className="text-xs opacity-80 mt-0.5 break-words">{t.message}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              aria-label="Dismiss notification"
              className="text-stone-400 hover:text-stone-700 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
