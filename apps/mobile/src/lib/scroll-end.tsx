import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

/**
 * Load-on-scroll for lists that sit inside a page's ScrollView (the app's pages are one ScrollView each,
 * so a list cannot use FlatList's onEndReached). The page's ScrollView reports its position here; a list
 * registers with useOnScrollEnd and is called when the user gets near the bottom. It fires once per
 * content height, so it fires again only after new rows made the page longer.
 * Lists keep their «more» button too: it covers pages too short to scroll, and screen readers.
 */
type Listener = () => void;
export type ScrollEndHub = {
  onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  subscribe: (listener: Listener) => () => void;
};

const ScrollEndContext = createContext<ScrollEndHub | null>(null);

/** Distance from the bottom (px) at which the next page starts loading. */
const NEAR_END_PX = 700;

export function nearEnd(event: Pick<NativeScrollEvent, 'contentOffset' | 'contentSize' | 'layoutMeasurement'>, threshold = NEAR_END_PX) {
  const { contentOffset, contentSize, layoutMeasurement } = event;
  // A page that does not scroll at all is never "near the end" here; its list shows the button instead.
  if (contentSize.height <= layoutMeasurement.height + 1) return false;
  return contentOffset.y + layoutMeasurement.height >= contentSize.height - threshold;
}

export function useScrollEndHub(): ScrollEndHub {
  const listeners = useRef(new Set<Listener>());
  const firedAtHeight = useRef(-1);
  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const native = event.nativeEvent;
    if (!nearEnd(native)) return;
    if (firedAtHeight.current === native.contentSize.height) return;
    firedAtHeight.current = native.contentSize.height;
    for (const listener of [...listeners.current]) listener();
  }, []);
  const subscribe = useCallback((listener: Listener) => {
    listeners.current.add(listener);
    // A list that appears while the user is already at the bottom may fire on the next scroll event.
    firedAtHeight.current = -1;
    return () => { listeners.current.delete(listener); };
  }, []);
  return useMemo(() => ({ onScroll, subscribe }), [onScroll, subscribe]);
}

export function ScrollEndProvider({ hub, children }: { hub: ScrollEndHub; children: ReactNode }) {
  return <ScrollEndContext.Provider value={hub}>{children}</ScrollEndContext.Provider>;
}

/** Calls `onEnd` when the page is scrolled near its bottom, while `enabled` is true. */
export function useOnScrollEnd(onEnd: () => void, enabled: boolean) {
  const hub = useContext(ScrollEndContext);
  const latest = useRef(onEnd);
  useEffect(() => { latest.current = onEnd; }, [onEnd]);
  useEffect(() => {
    // A list outside any page ScrollView (or in the component that renders it) never hears the scroll:
    // use <OnScrollEnd> inside the ScrollView instead.
    if (!hub && enabled && __DEV__) console.warn('useOnScrollEnd: no ScrollEndProvider above this component');
    if (!hub || !enabled) return;
    return hub.subscribe(() => latest.current());
  }, [hub, enabled]);
}

/** The same as useOnScrollEnd, for a parent that renders the ScrollView itself (place it inside). */
export function OnScrollEnd({ onEnd, enabled }: { onEnd: () => void; enabled: boolean }) {
  useOnScrollEnd(onEnd, enabled);
  return null;
}
