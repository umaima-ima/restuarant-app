import { useState } from 'react';
import { Plus, SlidersHorizontal, Utensils } from 'lucide-react';
import { formatMoney } from '../lib/format';
import type { MenuItem, MenuModifier } from '../types/domain';

interface DishCardProps {
  item: MenuItem;
  categoryName: string;
  currencyCode: string;
  onAdd: (item: MenuItem, modifiers: MenuModifier[], quantity: number, notes: string) => void;
}

export function DishCard({ item, categoryName, currencyCode, onAdd }: DishCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [customizing, setCustomizing] = useState(false);
  const [selectedModIds, setSelectedModIds] = useState<string[]>([]);
  const [notes, setNotes] = useState('');

  const modifiers = item.modifiers ?? [];
  const selectedModifiers = modifiers.filter((m) => selectedModIds.includes(m.id));
  const modifierSum = selectedModifiers.reduce((acc, m) => acc + m.priceDeltaCents, 0);

  const toggleMod = (id: string) => {
    setSelectedModIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleQuickAdd = () => {
    if (!item.isAvailable) return;
    if (modifiers.length > 0 && !customizing) {
      setCustomizing(true);
      return;
    }
    onAdd(item, selectedModifiers, 1, notes);
    setCustomizing(false);
    setSelectedModIds([]);
    setNotes('');
  };

  return (
    <article className="group flex flex-col bg-white border border-stone-200/90 rounded-xl overflow-hidden transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5">
      <div className="aspect-[4/3] w-full bg-[#F3F2EF] relative overflow-hidden">
        {item.imageUrl && !imgFailed ? (
          <img
            src={item.imageUrl}
            alt={item.name}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
          />
        ) : (
          <div className="w-full h-full flex flex-col justify-between p-6 bg-gradient-to-br from-[#F4F2EE] via-[#ECE9E2] to-[#E4E0D6]">
            <div className="flex items-center justify-between text-stone-500">
              <span className="text-xs font-medium tracking-wide uppercase">
                {categoryName}
              </span>
              <Utensils className="w-4 h-4 text-stone-400" />
            </div>
            <div>
              <p className="font-display text-xl text-stone-800 leading-snug">
                {item.name}
              </p>
              <p className="text-xs text-stone-500 mt-1">
                {item.station.charAt(0).toUpperCase() + item.station.slice(1)} Station · {item.prepTimeMinutes} min
              </p>
            </div>
          </div>
        )}
      </div>

      <div className="p-5 flex-1 flex flex-col justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-stone-500 mb-1.5">
            <span>{categoryName}</span>
            <span aria-hidden="true">·</span>
            <span>{item.prepTimeMinutes} min</span>
            {item.dietaryTags && item.dietaryTags.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>{item.dietaryTags.join(' / ')}</span>
              </>
            )}
          </div>

          <div className="flex items-start justify-between gap-3">
            <h3 className="text-base font-semibold text-stone-900 leading-snug">
              {item.name}
            </h3>
            <span className="font-mono text-sm font-semibold text-stone-900 tabular-nums shrink-0">
              {formatMoney(item.priceCents + modifierSum, currencyCode)}
            </span>
          </div>

          <p className="text-sm text-stone-600 mt-2 leading-relaxed line-clamp-2">
            {item.description}
          </p>
        </div>

        {customizing && (
          <div className="pt-3 border-t border-stone-200 space-y-3">
            {modifiers.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-stone-700">Preparation &amp; Add-ons</p>
                {modifiers.map((mod) => {
                  const checked = selectedModIds.includes(mod.id);
                  return (
                    <label
                      key={mod.id}
                      className="flex items-center justify-between text-xs text-stone-700 cursor-pointer py-1"
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleMod(mod.id)}
                          className="rounded border-stone-300 text-[#155E42] focus:ring-[#155E42]"
                        />
                        <span>{mod.name}</span>
                      </span>
                      <span className="font-mono tabular-nums text-stone-500">
                        {mod.priceDeltaCents > 0 ? `+${formatMoney(mod.priceDeltaCents, currencyCode)}` : 'Included'}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value.slice(0, 120))}
              placeholder="Allergy or kitchen note (optional)"
              className="w-full px-3 py-1.5 text-xs bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:border-[#155E42]"
            />
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-stone-100">
          {modifiers.length > 0 ? (
            <button
              type="button"
              onClick={() => setCustomizing((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-600 hover:text-stone-900 whitespace-nowrap shrink-0 py-1.5"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{customizing ? 'Close options' : 'Customize'}</span>
            </button>
          ) : (
            <span className="text-xs text-stone-500">
              {item.isAvailable ? 'Available now' : 'Sold out'}
            </span>
          )}

          <button
            type="button"
            disabled={!item.isAvailable}
            onClick={handleQuickAdd}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#155E42] hover:bg-[#114B35] disabled:bg-stone-300 disabled:text-stone-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{item.isAvailable ? (customizing ? 'Add Selection' : 'Add to Bag') : 'Sold Out'}</span>
          </button>
        </div>
      </div>
    </article>
  );
}
