import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Search,
  X,
  Plus,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Package,
  Barcode,
  Loader2,
} from 'lucide-react';
import { api } from '../../api/client';
import { useInventoryStore } from '../../store/inventory.store';
import { usePosStore } from '../../store/pos.store';
import { useAuthStore } from '../../store/auth.store';
import { useToastStore } from '../../store/toast.store';
import type { Sale } from '../../types';
import type { SearchProduct } from './UniversalSearch';

const formatPKR = (n: number) => `₨ ${Math.abs(n).toLocaleString('en-PK')}`;

interface LookupSaleItem {
  id: string;
  sellingPrice: number | string;
  inventoryUnit: {
    id: string;
    serialNumber: string;
    status: string;
    product: { id: string; name: string; brand: string | null };
  };
}

interface LookupSale {
  id: string;
  invoiceNumber: string;
  status: string;
  subtotal: number | string;
  discountAmount: number | string;
  totalAmount: number | string;
  isOnline?: boolean;
  payoutReceivedAt?: string | null;
  customer: { id: string; name: string; phone: string } | null;
  items: LookupSaleItem[];
  returns?: { inventoryUnitId: string; refundAmount?: number | null }[];
}

interface SelectedReturnItem {
  serialNumber: string;
  productName: string;
  brand: string | null;
  returnPrice: number;
  returnCondition: 'in_stock' | 'damaged' | 'repair';
}

interface SelectedNewItem {
  serialNumber: string;
  productId: string;
  productName: string;
  brand: string | null;
  sellingPrice: number;
}

interface ExchangeModalProps {
  initialInvoiceNumber?: string;
  onClose: () => void;
  onExchangeComplete: (exchangeSale: Sale) => void;
}

const inputCls =
  'w-full bg-stitch-surface-container-high/60 border border-white/10 rounded-lg px-3 py-2 text-sm text-stitch-on-surface outline-none focus:border-stitch-primary/60 transition-colors';
const labelCls =
  'block text-[10px] font-bold text-stitch-on-surface-variant uppercase tracking-wider mb-1';

export default function ExchangeModal({
  initialInvoiceNumber = '',
  onClose,
  onExchangeComplete,
}: ExchangeModalProps) {
  const toast = useToastStore();
  const user = useAuthStore((s) => s.user);
  const canOverridePrice =
    user?.role === 'owner' ||
    user?.role === 'platform_admin' ||
    user?.role === 'inventory_manager';

  const products = useInventoryStore((s) => s.products);
  const syncProducts = useInventoryStore((s) => s.syncProducts);
  const dashboardProducts = usePosStore((s) => s.dashboardData?.allProducts ?? []);
  const syncPosDashboard = usePosStore((s) => s.syncPosDashboard);

  const dashboardStockMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of dashboardProducts) {
      map.set(p.id, p.inStockCount);
    }
    return map;
  }, [dashboardProducts]);

  const getStockCount = (p: SearchProduct): number => {
    if (p.inStockCount !== undefined) return p.inStockCount;
    if (p.stockCount !== undefined) return p.stockCount;
    return dashboardStockMap.get(p.id) ?? 0;
  };

  // Step 1: Original invoice lookup
  const [invoiceInput, setInvoiceInput] = useState(initialInvoiceNumber);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [originalSale, setOriginalSale] = useState<LookupSale | null>(null);
  const [selectedReturns, setSelectedReturns] = useState<Record<string, SelectedReturnItem>>({});

  // Step 2: Replacement item selection
  const [productQuery, setProductQuery] = useState('');
  const [newItems, setNewItems] = useState<SelectedNewItem[]>([]);
  const [addingProduct, setAddingProduct] = useState<string | null>(null);
  const unitsCacheRef = useRef<Record<string, { serialNumber: string; sellingPrice?: number }[]>>({});

  // Step 3: Summary & settlement
  const [discountAmount, setDiscountAmount] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<
    'cash' | 'easypaisa' | 'jazzcash' | 'card' | 'bank_transfer'
  >('cash');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  useEffect(() => {
    void syncProducts();
    void syncPosDashboard();
  }, [syncProducts, syncPosDashboard]);

  const performLookup = async (inv: string) => {
    const trimmed = inv.trim();
    if (!trimmed) return;
    setLookupLoading(true);
    setLookupError('');
    setOriginalSale(null);
    setSelectedReturns({});
    try {
      const res = await api.get<LookupSale>(
        `/sales/by-invoice/${encodeURIComponent(trimmed)}`,
      );
      setOriginalSale(res.data);
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } } };
      setLookupError(e.response?.data?.message ?? `Invoice "${trimmed}" not found`);
    } finally {
      setLookupLoading(false);
    }
  };

  useEffect(() => {
    if (initialInvoiceNumber.trim()) {
      void performLookup(initialInvoiceNumber);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialInvoiceNumber]);

  // Helper to compute default prorated return value matching backend logic
  const getDefaultReturnPrice = (sale: LookupSale, item: LookupSaleItem) => {
    const sub = Number(sale.subtotal) || 0;
    const disc = Number(sale.discountAmount) || 0;
    const ratio = sub > 0 && disc > 0 ? Math.max(0, (sub - disc) / sub) : 1;
    return Math.round(Number(item.sellingPrice) * ratio * 100) / 100;
  };

  const toggleReturnItem = (item: LookupSaleItem) => {
    if (!originalSale) return;
    const sn = item.inventoryUnit.serialNumber;
    setSelectedReturns((prev) => {
      const next = { ...prev };
      if (next[sn]) {
        delete next[sn];
      } else {
        next[sn] = {
          serialNumber: sn,
          productName: item.inventoryUnit.product.name,
          brand: item.inventoryUnit.product.brand,
          returnPrice: getDefaultReturnPrice(originalSale, item),
          returnCondition: 'in_stock',
        };
      }
      return next;
    });
  };

  const matchingProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    if (!q) return products.filter((p) => getStockCount(p) > 0).slice(0, 6);
    return products
      .filter((p) => {
        const hay = `${p.name} ${p.brand ?? ''} ${p.category ?? ''}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 8);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, productQuery, dashboardStockMap]);

  const handleAddProduct = async (product: (typeof products)[number]) => {
    if (getStockCount(product) <= 0) {
      toast.warning(`${product.name} is out of stock.`);
      return;
    }
    setAddingProduct(product.id);
    try {
      let units = unitsCacheRef.current[product.id];
      if (!units) {
        const res = await api.get<any>(
          `/inventory/units?productId=${product.id}&status=in_stock&limit=50`,
        );
        const payload = res.data;
        units = Array.isArray(payload) ? payload : payload.data ?? payload.units ?? [];
        unitsCacheRef.current[product.id] = units;
      }
      const chosenSerials = new Set(newItems.map((i) => i.serialNumber));
      const available = units.find((u) => !chosenSerials.has(u.serialNumber));
      if (!available) {
        toast.warning(`No more available units for ${product.name}.`);
        return;
      }
      setNewItems((prev) => [
        ...prev,
        {
          serialNumber: available.serialNumber,
          productId: product.id,
          productName: product.name,
          brand: product.brand ?? null,
          sellingPrice: Number(available.sellingPrice ?? product.sellingPrice),
        },
      ]);
      setProductQuery('');
    } catch {
      toast.error(`Failed to load stock for ${product.name}.`);
    } finally {
      setAddingProduct(null);
    }
  };

  const handleAddBySerial = async (serial: string) => {
    const clean = serial.trim().toUpperCase();
    if (!clean) return;
    if (newItems.some((i) => i.serialNumber === clean)) {
      toast.info(`Serial "${clean}" is already selected.`);
      return;
    }
    try {
      const res = await api.get<any>(
        `/inventory/units/lookup/${encodeURIComponent(clean)}`,
      );
      const unit = res.data;
      if (!unit) {
        toast.error(`Serial "${clean}" not found.`);
        return;
      }
      if (unit.status !== 'in_stock') {
        toast.warning(`Serial "${clean}" is not in stock (status: ${unit.status}).`);
        return;
      }
      setNewItems((prev) => [
        ...prev,
        {
          serialNumber: unit.serialNumber,
          productId: unit.productId,
          productName: unit.product?.name ?? 'Unknown',
          brand: unit.product?.brand ?? null,
          sellingPrice: Number(unit.sellingPrice ?? unit.product?.sellingPrice ?? 0),
        },
      ]);
      setProductQuery('');
    } catch {
      toast.error(`Could not look up serial "${clean}".`);
    }
  };

  const returnedList = Object.values(selectedReturns);
  const returnTotal = returnedList.reduce((sum, r) => sum + (Number(r.returnPrice) || 0), 0);
  const newSubtotal = newItems.reduce((sum, i) => sum + (Number(i.sellingPrice) || 0), 0);
  const newTotal = Math.max(0, newSubtotal - (Number(discountAmount) || 0));
  const netDifference = newTotal - returnTotal; // >0 customer pays, <0 shop refunds, 0 even

  const isUnsettledOnline = Boolean(
    originalSale?.isOnline && !originalSale?.payoutReceivedAt,
  );
  const isVoided = originalSale?.status === 'voided';
  const activeReturnedUnitIds = new Set(
    originalSale?.returns?.map((r) => r.inventoryUnitId) ?? [],
  );

  const canSubmit =
    Boolean(originalSale) &&
    !isUnsettledOnline &&
    !isVoided &&
    returnedList.length > 0 &&
    newItems.length > 0 &&
    !submitting;

  const handleConfirm = async () => {
    if (!originalSale || !canSubmit) return;
    setSubmitting(true);
    setSubmitError('');
    try {
      const customPrices = canOverridePrice
        ? newItems.reduce(
            (acc, i) => ({ ...acc, [i.serialNumber]: i.sellingPrice }),
            {} as Record<string, number>,
          )
        : undefined;

      const res = await api.post<Sale>('/sales/exchange', {
        originalSaleId: originalSale.id,
        returnedItems: returnedList.map((r) => ({
          serialNumber: r.serialNumber,
          ...(canOverridePrice ? { returnPrice: r.returnPrice } : {}),
          returnCondition: r.returnCondition,
        })),
        newSerials: newItems.map((i) => i.serialNumber),
        ...(customPrices ? { customPrices } : {}),
        ...(discountAmount > 0 ? { discountAmount } : {}),
        paymentMethod,
        ...(description.trim() ? { description: description.trim() } : {}),
      });

      toast.success('Exchange completed successfully!');
      onExchangeComplete(res.data);
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } } };
      setSubmitError(e.response?.data?.message ?? 'Failed to process exchange.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="glass-modal w-full max-w-4xl max-h-[92vh] rounded-2xl border border-white/10 flex flex-col overflow-hidden shadow-2xl bg-stitch-surface-container"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between shrink-0 bg-white/[0.02]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-stitch-tertiary/15 border border-stitch-tertiary/30 flex items-center justify-center">
              <ArrowLeftRight size={18} className="text-stitch-tertiary" />
            </div>
            <div>
              <h2 className="text-base font-bold text-stitch-on-surface font-space leading-tight">
                Product Exchange / Upgrade
              </h2>
              <p className="text-[11px] text-stitch-on-surface-variant">
                Return item from an invoice &amp; issue replacement with automatic price adjustment
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-stitch-on-surface-variant hover:text-white hover:bg-white/10 transition-colors"
            aria-label="Close exchange modal"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* STEP 1: Search original invoice */}
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-stitch-primary/20 text-stitch-primary text-[11px] font-bold flex items-center justify-center">
                1
              </span>
              <h3 className="text-xs font-bold uppercase tracking-wider text-stitch-on-surface">
                Find Original Invoice &amp; Select Returned Item(s)
              </h3>
            </div>

            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search
                  size={15}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-stitch-on-surface-variant"
                />
                <input
                  type="text"
                  value={invoiceInput}
                  onChange={(e) => setInvoiceInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void performLookup(invoiceInput);
                    }
                  }}
                  placeholder="Enter Invoice # (e.g. INV-20261224-XXXXXX)"
                  className={`${inputCls} pl-9 font-mono`}
                />
              </div>
              <button
                type="button"
                disabled={lookupLoading || !invoiceInput.trim()}
                onClick={() => void performLookup(invoiceInput)}
                className="px-4 py-2 rounded-lg bg-stitch-primary text-stitch-on-primary font-bold text-sm hover:bg-stitch-primary/90 disabled:opacity-50 flex items-center gap-2 shrink-0"
              >
                {lookupLoading && <Loader2 size={14} className="animate-spin" />}
                Search
              </button>
            </div>

            {lookupError && (
              <p className="text-xs text-stitch-error flex items-center gap-1.5">
                <AlertTriangle size={12} /> {lookupError}
              </p>
            )}

            {originalSale && (
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-stitch-tertiary">
                      {originalSale.invoiceNumber}
                    </span>
                    {originalSale.customer && (
                      <span className="text-stitch-on-surface-variant">
                        · {originalSale.customer.name} ({originalSale.customer.phone})
                      </span>
                    )}
                  </div>
                  <span className="text-stitch-on-surface-variant font-mono">
                    Total: ₨ {Number(originalSale.totalAmount).toLocaleString('en-PK')}
                  </span>
                </div>

                {isVoided && (
                  <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-400 flex items-center gap-2">
                    <AlertTriangle size={14} /> This invoice is voided and cannot be exchanged.
                  </div>
                )}

                {isUnsettledOnline && (
                  <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 flex items-center gap-2">
                    <AlertTriangle size={14} /> Unsettled online order — wait for courier payout or use the Online Return flow.
                  </div>
                )}

                <div className="space-y-2">
                  {originalSale.items.map((item) => {
                    const sn = item.inventoryUnit.serialNumber;
                    const alreadyReturned =
                      item.inventoryUnit.status !== 'sold' ||
                      activeReturnedUnitIds.has(item.inventoryUnit.id);
                    const selected = selectedReturns[sn];
                    const defaultPrice = getDefaultReturnPrice(originalSale, item);

                    return (
                      <div
                        key={item.id}
                        className={`rounded-lg border p-2.5 transition-colors ${
                          selected
                            ? 'border-stitch-tertiary/50 bg-stitch-tertiary/10'
                            : 'border-white/5 bg-white/[0.02]'
                        } ${alreadyReturned ? 'opacity-50' : ''}`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="flex items-center gap-2.5 cursor-pointer flex-1 min-w-0">
                            <input
                              type="checkbox"
                              disabled={alreadyReturned || isVoided || isUnsettledOnline}
                              checked={Boolean(selected)}
                              onChange={() => toggleReturnItem(item)}
                              className="rounded border-white/20 bg-white/5 text-stitch-tertiary"
                            />
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-stitch-on-surface truncate">
                                {item.inventoryUnit.product.name}
                              </p>
                              <p className="text-[11px] font-mono text-stitch-on-surface-variant">
                                {sn}
                                {alreadyReturned ? ` · ${item.inventoryUnit.status.replace(/_/g, ' ')}` : ''}
                              </p>
                            </div>
                          </label>

                          <div className="flex items-center gap-2">
                            {selected ? (
                              <>
                                <select
                                  value={selected.returnCondition}
                                  onChange={(e) =>
                                    setSelectedReturns((prev) => ({
                                      ...prev,
                                      [sn]: {
                                        ...prev[sn],
                                        returnCondition: e.target.value as 'in_stock' | 'damaged' | 'repair',
                                      },
                                    }))
                                  }
                                  className="bg-stitch-surface-container-high border border-white/10 rounded px-2 py-1 text-[11px] text-stitch-on-surface outline-none"
                                >
                                  <option value="in_stock">Restock (Good)</option>
                                  <option value="repair">Repair</option>
                                  <option value="damaged">Damaged</option>
                                </select>
                                {canOverridePrice ? (
                                  <input
                                    type="number"
                                    min={0}
                                    value={selected.returnPrice}
                                    onChange={(e) =>
                                      setSelectedReturns((prev) => ({
                                        ...prev,
                                        [sn]: {
                                          ...prev[sn],
                                          returnPrice: Math.max(0, Number(e.target.value) || 0),
                                        },
                                      }))
                                    }
                                    className="w-24 bg-stitch-surface-container-high border border-white/10 rounded px-2 py-1 text-xs font-mono text-right text-stitch-on-surface outline-none"
                                  />
                                ) : (
                                  <span className="text-xs font-mono font-bold text-stitch-tertiary tabular-nums">
                                    ₨ {selected.returnPrice.toLocaleString('en-PK')}
                                  </span>
                                )}
                              </>
                            ) : (
                              <span className="text-xs font-mono text-stitch-on-surface-variant tabular-nums">
                                ₨ {defaultPrice.toLocaleString('en-PK')}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* STEP 2: Pick replacement item(s) */}
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-stitch-primary/20 text-stitch-primary text-[11px] font-bold flex items-center justify-center">
                2
              </span>
              <h3 className="text-xs font-bold uppercase tracking-wider text-stitch-on-surface">
                Select New Replacement / Upgrade Item(s)
              </h3>
            </div>

            <div className="flex gap-2">
              <div className="relative flex-1">
                <Package
                  size={15}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-stitch-on-surface-variant"
                />
                <input
                  type="text"
                  value={productQuery}
                  onChange={(e) => setProductQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && productQuery.trim().length >= 5) {
                      e.preventDefault();
                      void handleAddBySerial(productQuery);
                    }
                  }}
                  placeholder="Search replacement product or enter serial + Enter..."
                  className={`${inputCls} pl-9`}
                />
              </div>
              {productQuery.trim().length >= 5 && (
                <button
                  type="button"
                  onClick={() => void handleAddBySerial(productQuery)}
                  className="px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-xs font-semibold text-stitch-tertiary hover:bg-white/10 flex items-center gap-1.5 shrink-0"
                >
                  <Barcode size={14} /> Add Serial
                </button>
              )}
            </div>

            {/* Quick pick suggestions */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto pr-1">
              {matchingProducts.map((p) => {
                const stock = getStockCount(p);
                return (
                <button
                  key={p.id}
                  type="button"
                  disabled={addingProduct === p.id || stock <= 0}
                  onClick={() => void handleAddProduct(p)}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-white/5 bg-white/[0.02] hover:bg-white/[0.06] text-left transition-colors disabled:opacity-40"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-stitch-on-surface truncate">
                      {p.name}
                    </p>
                    <p className="text-[10px] text-stitch-on-surface-variant">
                      {p.brand ?? 'No Brand'} · {stock} in stock
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-mono text-stitch-tertiary">
                      ₨ {Number(p.sellingPrice).toLocaleString('en-PK')}
                    </span>
                    <span className="w-6 h-6 rounded bg-stitch-primary/20 text-stitch-primary flex items-center justify-center">
                      {addingProduct === p.id ? (
                        <Loader2 size={12} className="animate-spin" />
                      ) : (
                        <Plus size={12} />
                      )}
                    </span>
                  </div>
                </button>
                );
              })}
            </div>

            {/* Selected replacement list */}
            {newItems.length > 0 && (
              <div className="space-y-1.5">
                {newItems.map((item) => (
                  <div
                    key={item.serialNumber}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-stitch-on-surface truncate">
                        {item.productName}
                      </p>
                      <p className="text-[10px] font-mono text-emerald-300">
                        {item.serialNumber}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {canOverridePrice ? (
                        <input
                          type="number"
                          min={0}
                          value={item.sellingPrice}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value) || 0);
                            setNewItems((prev) =>
                              prev.map((x) =>
                                x.serialNumber === item.serialNumber
                                  ? { ...x, sellingPrice: val }
                                  : x,
                              ),
                            );
                          }}
                          className="w-24 bg-stitch-surface-container-high border border-white/10 rounded px-2 py-1 text-xs font-mono text-right text-stitch-on-surface outline-none"
                        />
                      ) : (
                        <span className="text-xs font-mono font-bold text-emerald-300 tabular-nums">
                          ₨ {item.sellingPrice.toLocaleString('en-PK')}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setNewItems((prev) =>
                            prev.filter((x) => x.serialNumber !== item.serialNumber),
                          )
                        }
                        className="p-1 text-stitch-on-surface-variant hover:text-stitch-error transition-colors"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* STEP 3: Summary, Description & Payment */}
          <section className="space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-4">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-stitch-primary/20 text-stitch-primary text-[11px] font-bold flex items-center justify-center">
                3
              </span>
              <h3 className="text-xs font-bold uppercase tracking-wider text-stitch-on-surface">
                Exchange Summary &amp; Settlement
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={labelCls}>Payment / Refund Method</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as typeof paymentMethod)}
                  className={inputCls}
                >
                  <option value="cash">Cash</option>
                  <option value="easypaisa">Easypaisa</option>
                  <option value="jazzcash">JazzCash</option>
                  <option value="card">Card</option>
                  <option value="bank_transfer">Bank Transfer</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>Discount on New Item (₨)</label>
                <input
                  type="number"
                  min={0}
                  value={discountAmount}
                  onChange={(e) => setDiscountAmount(Math.max(0, Number(e.target.value) || 0))}
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className={labelCls}>Exchange Description / Note</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="e.g. Upgraded Lenovo to HP"
                  className={inputCls}
                />
              </div>
            </div>

            {/* Live Difference Strip */}
            <div className="grid grid-cols-3 gap-2 pt-2">
              <div className="rounded-lg bg-white/[0.03] border border-white/5 px-3 py-2">
                <p className="text-[10px] uppercase tracking-wider text-stitch-on-surface-variant">
                  Returned Credit
                </p>
                <p className="text-sm font-bold font-mono text-amber-300 tabular-nums">
                  − {formatPKR(returnTotal)}
                </p>
              </div>
              <div className="rounded-lg bg-white/[0.03] border border-white/5 px-3 py-2">
                <p className="text-[10px] uppercase tracking-wider text-stitch-on-surface-variant">
                  New Item(s) Total
                </p>
                <p className="text-sm font-bold font-mono text-stitch-on-surface tabular-nums">
                  {formatPKR(newTotal)}
                </p>
              </div>
              <div
                className={`rounded-lg border px-3 py-2 ${
                  netDifference > 0
                    ? 'bg-emerald-500/15 border-emerald-500/40'
                    : netDifference < 0
                      ? 'bg-rose-500/15 border-rose-500/40'
                      : 'bg-stitch-primary/15 border-stitch-primary/40'
                }`}
              >
                <p className="text-[10px] uppercase tracking-wider text-stitch-on-surface-variant">
                  {netDifference > 0
                    ? 'Customer Pays'
                    : netDifference < 0
                      ? 'Shop Refunds'
                      : 'Even Exchange'}
                </p>
                <p
                  className={`text-sm font-bold font-mono tabular-nums ${
                    netDifference > 0
                      ? 'text-emerald-300'
                      : netDifference < 0
                        ? 'text-rose-300'
                        : 'text-stitch-primary'
                  }`}
                >
                  {netDifference > 0 ? '+ ' : netDifference < 0 ? '− ' : ''}
                  {formatPKR(netDifference)}
                </p>
              </div>
            </div>

            {submitError && (
              <p className="text-xs text-stitch-error flex items-center gap-1.5">
                <AlertTriangle size={12} /> {submitError}
              </p>
            )}
          </section>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-white/10 flex items-center justify-end gap-3 shrink-0 bg-white/[0.02]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-white/10 text-sm font-semibold text-stitch-on-surface-variant hover:text-white hover:bg-white/5 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => void handleConfirm()}
            className="px-5 py-2 rounded-lg bg-stitch-primary hover:bg-stitch-primary/90 disabled:opacity-40 text-stitch-on-primary font-bold text-sm font-space flex items-center gap-2 transition-all"
          >
            {submitting ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <CheckCircle2 size={15} />
            )}
            {submitting
              ? 'Processing Exchange…'
              : netDifference > 0
                ? `Complete Exchange (+${formatPKR(netDifference)})`
                : netDifference < 0
                  ? `Complete Exchange (Refund ${formatPKR(netDifference)})`
                  : 'Complete Even Exchange (₨ 0)'}
          </button>
        </div>
      </div>
    </div>
  );
}
