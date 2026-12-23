import { create } from 'zustand';
import type { CartItem } from '../types';

interface CartStore {
  items: CartItem[];
  isOnlineOrder: boolean;
  discountAmount: number;
  additionalCharges: number;
  lastAddedSerial: string | null;
  setIsOnlineOrder: (val: boolean) => void;
  setDiscountAmount: (val: number) => void;
  setAdditionalCharges: (val: number) => void;
  addItem: (item: CartItem) => void;
  removeItem: (serialNumber: string) => void;
  removeItems: (serialNumbers: string[]) => void;
  updateItemPrice: (serialNumber: string, price: number) => void;
  clearCart: () => void;
}

export const useCartStore = create<CartStore>()((set) => ({
  items: [],
  isOnlineOrder: false,
  discountAmount: 0,
  additionalCharges: 0,
  lastAddedSerial: null,
  setIsOnlineOrder: (val) => set({ isOnlineOrder: val }),
  setDiscountAmount: (val) => set({ discountAmount: Math.max(0, Number(val) || 0) }),
  setAdditionalCharges: (val) => set({ additionalCharges: Math.max(0, Number(val) || 0) }),
  addItem: (item) =>
    set((s) => {
      if (s.items.some((i) => i.serialNumber === item.serialNumber)) {
        return { lastAddedSerial: item.serialNumber };
      }
      return {
        items: [...s.items, item],
        lastAddedSerial: item.serialNumber,
      };
    }),
  removeItem: (serial) =>
    set((s) => ({ items: s.items.filter((i) => i.serialNumber !== serial) })),
  removeItems: (serials) =>
    set((s) => {
      const toRemove = new Set(serials);
      return { items: s.items.filter((i) => !toRemove.has(i.serialNumber)) };
    }),
  updateItemPrice: (serial, price) =>
    set((s) => ({
      items: s.items.map((i) => (i.serialNumber === serial ? { ...i, sellingPrice: price } : i)),
    })),
  clearCart: () =>
    set({
      items: [],
      isOnlineOrder: false,
      discountAmount: 0,
      additionalCharges: 0,
      lastAddedSerial: null,
    }),
}));

export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  // Fallback for insecure contexts (HTTP)
  return 'fallback-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 10);
}
