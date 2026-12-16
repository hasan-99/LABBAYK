import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { View } from 'react-native';

/**
 * A place above a page's ScrollView where something inside the page can show a bar that stays at the top
 * while the page scrolls (a store's category bar). React Native only keeps direct children of a ScrollView
 * sticky, and the store page sits deep inside the customer's page, so the bar is drawn here instead.
 * Only the host re-renders when the bar changes, not the page.
 */
export type StickySlot = { set: (node: ReactNode | null) => void; get: () => ReactNode | null; subscribe: (listener: () => void) => () => void };

export function createStickySlot(): StickySlot {
  let node: ReactNode | null = null;
  const listeners = new Set<() => void>();
  return {
    set: (next) => { if (next === node) return; node = next; for (const listener of [...listeners]) listener(); },
    get: () => node,
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}

const StickySlotContext = createContext<StickySlot | null>(null);

export function StickySlotProvider({ slot, children }: { slot: StickySlot; children: ReactNode }) {
  return <StickySlotContext.Provider value={slot}>{children}</StickySlotContext.Provider>;
}

export function useStickySlot() {
  return useContext(StickySlotContext);
}

/** Draws the slot's bar over the top edge of the page area (place it after the ScrollView, in the same parent). */
export function StickySlotHost({ slot }: { slot: StickySlot }) {
  const node = useSyncExternalStore(slot.subscribe, slot.get, slot.get);
  if (!node) return null;
  return <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 20, elevation: 8 }}>{node}</View>;
}
