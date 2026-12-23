import { useEffect, useMemo, useRef, useState } from 'react';
import { Trash2, ShoppingCart, X, ChevronDown, ChevronUp } from 'lucide-react';
import { useCartStore } from '../../store/cart.store';
import type { CartItem } from '../../types';

const formatPKR = (n: number) => `₨ ${n.toLocaleString('en-PK')}`;

interface GroupedCartCard {
  key: string;
  productId: string;
  productName: string;
  brand?: string | null;
  unitPrice: number;
  serials: string[];
  lineTotal: number;
}

export function groupCartItems(items: CartItem[]): GroupedCartCard[] {
  const map = new Map<string, GroupedCartCard>();
  for (const item of items) {
    const key = `${item.productId}::${item.sellingPrice}`;
    const existing = map.get(key);
    if (existing) {
      existing.serials.push(item.serialNumber);
      existing.lineTotal += item.sellingPrice;
    } else {
      map.set(key, {
        key,
        productId: item.productId,
        productName: item.productName,
        brand: item.brand,
        unitPrice: item.sellingPrice,
        serials: [item.serialNumber],
        lineTotal: item.sellingPrice,
      });
    }
  }
  return Array.from(map.values());
}

export default function CartTable() {
  const items = useCartStore((s) => s.items);
  const removeItem = useCartStore((s) => s.removeItem);
  const removeItems = useCartStore((s) => s.removeItems);
  const updateItemPrice = useCartStore((s) => s.updateItemPrice);
  const isOnlineOrder = useCartStore((s) => s.isOnlineOrder);
  const lastAddedSerial = useCartStore((s) => s.lastAddedSerial);

  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [highlightedKey, setHighlightedKey] = useState<string | null>(null);
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const groups = useMemo(() => groupCartItems(items), [items]);

  useEffect(() => {
    if (!lastAddedSerial) return;
    const match = groups.find((g) => g.serials.includes(lastAddedSerial));
    if (!match) return;

    const el = cardRefs.current[match.key];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    setHighlightedKey(match.key);
    const timer = window.setTimeout(() => {
      setHighlightedKey((prev) => (prev === match.key ? null : prev));
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [lastAddedSerial, groups]);

  if (items.length === 0) {
    return (
      <div className="glass-card rounded-xl h-full min-h-[220px] flex flex-col items-center justify-center gap-3 px-6 py-10 text-center">
        <div className="w-12 h-12 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center">
          <ShoppingCart size={22} className="text-stitch-on-surface-variant/50" />
        </div>
        <div className="space-y-1">
          <p className="text-sm font-semibold text-stitch-on-surface">Your cart is empty</p>
          <p className="text-xs text-stitch-on-surface-variant">
            Scan a serial number to add items or click + Add on any product.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2.5 w-full min-w-0">
      {groups.map((group) => {
        const isExpanded = Boolean(expandedGroups[group.key]);
        const hasOverflow = group.serials.length > 3;
        const visibleSerials = isExpanded ? group.serials : group.serials.slice(0, 3);
        const hiddenCount = group.serials.length - 3;
        const isHighlighted = highlightedKey === group.key;

        return (
          <div
            key={group.key}
            ref={(el) => {
              cardRefs.current[group.key] = el;
            }}
            data-testid={`cart-card-${group.productId}`}
            className={`glass-card rounded-xl p-3 border transition-all duration-300 min-w-0 ${
              isHighlighted
                ? 'border-stitch-primary/60 bg-stitch-primary/10 ring-1 ring-stitch-primary/40'
                : 'border-white/5 hover:border-white/15'
            }`}
          >
            {/* Row 1: Product name (max 2 lines + ellipsis) and remove button */}
            <div className="flex items-start justify-between gap-2 min-w-0">
              <h3
                title={group.productName}
                className="text-sm font-semibold text-stitch-on-surface leading-snug line-clamp-2 break-words min-w-0 flex-1"
              >
                {group.productName}
              </h3>
              <button
                type="button"
                onClick={() => removeItems(group.serials)}
                aria-label={`Remove ${group.productName}`}
                title="Remove item"
                className="shrink-0 p-1 rounded-md text-stitch-on-surface-variant hover:text-stitch-error hover:bg-stitch-error/10 transition-colors"
              >
                <Trash2 size={14} />
              </button>
            </div>

            {/* Row 2: Brand & unit price (muted) + Line total (right-aligned, tabular, no-wrap) */}
            <div className="mt-1.5 flex items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-1.5 text-xs text-stitch-on-surface-variant min-w-0 truncate">
                {group.brand && <span className="truncate">{group.brand}</span>}
                {group.brand && <span aria-hidden="true">·</span>}
                <span className="tabular-nums shrink-0">{group.serials.length} ×</span>
                {isOnlineOrder ? (
                  <input
                    type="number"
                    min={0}
                    aria-label={`Unit price for ${group.productName}`}
                    className="w-20 bg-stitch-surface-container-high/70 border border-white/10 rounded px-1.5 py-0.5 text-xs text-stitch-on-surface outline-none focus:border-stitch-primary/50 text-right tabular-nums"
                    value={group.unitPrice}
                    onChange={(e) => {
                      const nextPrice = Math.max(0, Number(e.target.value) || 0);
                      group.serials.forEach((sn) => updateItemPrice(sn, nextPrice));
                    }}
                  />
                ) : (
                  <span className="tabular-nums shrink-0">{formatPKR(group.unitPrice)}</span>
                )}
              </div>
              <span className="text-sm font-bold text-stitch-on-surface tabular-nums whitespace-nowrap shrink-0 font-space">
                {formatPKR(group.lineTotal)}
              </span>
            </div>

            {/* Row 3: Serial chips (single-line chips, collapse >3 behind "+N more") */}
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 min-w-0">
              {visibleSerials.map((serial) => (
                <span
                  key={serial}
                  className="inline-flex items-center gap-1 max-w-full px-2 py-0.5 rounded-md bg-stitch-surface-container-high/80 border border-white/10 font-mono text-[11px] text-stitch-tertiary whitespace-nowrap"
                >
                  <span className="truncate max-w-[180px]" title={serial}>
                    {serial}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeItem(serial)}
                    aria-label={`Remove serial ${serial}`}
                    className="text-stitch-on-surface-variant hover:text-stitch-error transition-colors shrink-0"
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}

              {hasOverflow && (
                <button
                  type="button"
                  onClick={() =>
                    setExpandedGroups((prev) => ({
                      ...prev,
                      [group.key]: !isExpanded,
                    }))
                  }
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-semibold text-stitch-primary whitespace-nowrap transition-colors"
                >
                  {isExpanded ? (
                    <>
                      <span>Show less</span>
                      <ChevronUp size={11} />
                    </>
                  ) : (
                    <>
                      <span>+{hiddenCount} more</span>
                      <ChevronDown size={11} />
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
