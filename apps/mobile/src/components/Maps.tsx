import { Component, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Image, Linking, Modal, Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText as Text } from '@/components/AppText';
import { DAMASCUS, distanceMeters, inServiceArea, etaMinutes, formatDistance, mapsDirectionsUrl, mapsUrl, type LatLng } from '@/lib/geo';
import { supabase } from '@/lib/supabase';

// Free maps: MapLibre draws OpenStreetMap-based vector tiles from OpenFreeMap (no key, no per-view cost; vector tiles are
// small, which suits a slow connection). The native map library and the location module only exist in app builds made
// after they were added, so both are loaded lazily: an older build, or the web version, falls back to a plain card with a
// "open in Google Maps" button instead of crashing.

const MAP_STYLE = 'https://tiles.openfreemap.org/styles/bright';

// Optional aerial photos (so houses and roofs can be seen where OpenStreetMap has no buildings drawn). Needs a free Mapbox
// public token in EXPO_PUBLIC_MAPBOX_TOKEN; without it the toggle is simply not shown. Photos are heavier than the vector
// map, so they only load when the user switches them on.
const MAPBOX_TOKEN = process.env.EXPO_PUBLIC_MAPBOX_TOKEN?.trim() ?? '';
export const satelliteAvailable = MAPBOX_TOKEN.length > 0;
const SATELLITE_STYLE = {
  version: 8 as const,
  sources: {
    satellite: {
      type: 'raster' as const,
      tiles: [`https://api.mapbox.com/v4/mapbox.satellite/{z}/{x}/{y}.jpg70?access_token=${MAPBOX_TOKEN}`],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© Mapbox © Maxar © OpenStreetMap',
    },
  },
  layers: [{ id: 'satellite', type: 'raster' as const, source: 'satellite' }],
};

type MapLibreModule = typeof import('@maplibre/maplibre-react-native');
type LocationModule = typeof import('expo-location');
let mapLibreCache: MapLibreModule | null | undefined;
let locationCache: LocationModule | null | undefined;
function mapLibre(): MapLibreModule | null {
  if (Platform.OS === 'web') return null;
  if (mapLibreCache === undefined) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    try { mapLibreCache = require('@maplibre/maplibre-react-native') as MapLibreModule; } catch { mapLibreCache = null; }
  }
  return mapLibreCache;
}
function locationModule(): LocationModule | null {
  if (Platform.OS === 'web') return null;
  if (locationCache === undefined) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    try { locationCache = require('expo-location') as LocationModule; } catch { locationCache = null; }
  }
  return locationCache;
}
export const mapsAvailable = () => mapLibre() !== null;

const pinImages = {
  home: require('../../assets/images/map/pin-home.png'),
  store: require('../../assets/images/map/pin-store.png'),
  driver: require('../../assets/images/map/pin-driver.png'),
} as const;

export type MapColors = { bg: string; surface: string; text: string; muted: string; border: string; accent: string; onAccent: string };

class MapBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

/** The phone's current position, or null when permission is refused / the module is not in this build. */
export async function currentPosition(): Promise<LatLng | null> {
  const Location = locationModule();
  if (!Location) return null;
  try {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== 'granted') return null;
    const last = await Location.getLastKnownPositionAsync({ maxAge: 60000 });
    if (last) return { latitude: last.coords.latitude, longitude: last.coords.longitude };
    const fresh = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return { latitude: fresh.coords.latitude, longitude: fresh.coords.longitude };
  } catch { return null; }
}

function Pin({ kind, size = 38 }: { kind: 'home' | 'store' | 'driver'; size?: number }) {
  return <Image source={pinImages[kind]} style={{ width: size, height: size }} resizeMode="contain" accessibilityElementsHidden importantForAccessibility="no" />;
}

const lngLat = (p: LatLng): [number, number] => [p.longitude, p.latitude];

// ---------------------------------------------------------------- pin picker
// The user moves the map under a fixed pin and confirms. The saved position is the map centre, so it works with one finger
// and needs no precise tapping.
type PinPickerProps = {
  visible: boolean; kind: 'home' | 'store'; title: string; hint: string; initial: LatLng | null; colors: MapColors;
  onClose: () => void; onConfirm: (point: LatLng) => void | Promise<void>;
};
export function PinPicker(props: PinPickerProps) {
  // The body mounts fresh every time the picker opens, so it always starts from the current saved pin.
  return <Modal visible={props.visible} animationType="slide" onRequestClose={props.onClose} statusBarTranslucent>
    <PinPickerBody {...props} />
  </Modal>;
}

function PinPickerBody({ kind, title, hint, initial, colors, onClose, onConfirm }: PinPickerProps) {
  const ml = mapLibre();
  // The screen is drawn edge to edge: keep the header below the status bar and the confirm button above the system buttons.
  const insets = useSafeAreaInsets();
  const cameraRef = useRef<import('@maplibre/maplibre-react-native').CameraRef>(null);
  const centerRef = useRef<LatLng>(initial ?? DAMASCUS);
  const [start, setStart] = useState<LatLng | null>(initial);
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState('');
  const [mapReady, setMapReady] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);
  const [satellite, setSatellite] = useState(false);

  useEffect(() => {
    // Without a saved pin, start where the phone is (if it lets us) rather than at the city centre.
    let active = true;
    if (!initial) void currentPosition().then((point) => { if (active && point) { centerRef.current = point; setStart(point); } });
    return () => { active = false; };
  }, [initial]);

  const locateMe = async () => {
    setLocating(true); setNote('');
    const point = await currentPosition();
    setLocating(false);
    if (!point) { setNote('ما قدرنا نحدد موقعك. فعّل الموقع للتطبيق أو حرّك الخريطة بإيدك.'); return; }
    centerRef.current = point;
    cameraRef.current?.easeTo({ center: lngLat(point), zoom: 17, duration: 400 });
  };
  const confirm = async () => {
    if (saving) return;
    if (!inServiceArea(centerRef.current)) { setNote('هالمكان برا منطقة التوصيل (دمشق وريفها). حرّك الخريطة لمكان بيتك الصحيح.'); return; }
    setNote('');
    setSaving(true);
    try { await onConfirm(centerRef.current); } finally { setSaving(false); }
  };

  const fallback = (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 12 }}>
      <Text style={{ color: colors.text, fontSize: 16, fontWeight: '900', textAlign: 'center' }}>الخريطة تحتاج تحديث التطبيق</Text>
      <Text style={{ color: colors.muted, fontSize: 13.5, fontWeight: '700', textAlign: 'center', lineHeight: 21 }}>حمّل آخر نسخة من التطبيق حتى تقدر تحدد الموقع على الخريطة. بين هالوقت كمّل طلبك عادي.</Text>
    </View>
  );

  return (
    <>
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <View style={{ paddingTop: Math.max(insets.top, Platform.OS === 'android' ? 30 : 44) + 12, paddingHorizontal: 16, paddingBottom: 12, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border, flexDirection: 'row-reverse', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontSize: 17, fontWeight: '900', textAlign: 'right' }}>{title}</Text>
            <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: '700', textAlign: 'right', marginTop: 2 }}>{hint}</Text>
          </View>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="إغلاق" style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: colors.text, fontSize: 18, fontWeight: '900' }}>✕</Text>
          </Pressable>
        </View>
        <MapBoundary fallback={fallback}>
          {ml ? (
            <View style={{ flex: 1 }}>
              <ml.Map
                key={start ? `${start.latitude.toFixed(4)},${start.longitude.toFixed(4)}` : 'none'}
                style={{ flex: 1 }}
                mapStyle={satellite && satelliteAvailable ? SATELLITE_STYLE : MAP_STYLE}
                touchRotate={false}
                touchPitch={false}
                compass={false}
                logo={false}
                androidView="texture"
                attributionPosition={{ bottom: 8, left: 8 }}
                onDidFinishLoadingMap={() => { setMapReady(true); setMapFailed(false); }}
                onDidFailLoadingMap={() => setMapFailed(true)}
                onRegionDidChange={(event) => {
                  const [longitude, latitude] = event.nativeEvent.center;
                  centerRef.current = { latitude, longitude };
                }}
              >
                <ml.Camera ref={cameraRef} initialViewState={{ center: lngLat(start ?? DAMASCUS), zoom: start ? 16.5 : 12 }} minZoom={9} maxZoom={19} />
              </ml.Map>
              {satelliteAvailable ? (
                <Pressable onPress={() => setSatellite((on) => !on)} accessibilityRole="button" accessibilityLabel={satellite ? 'العودة للخريطة العادية' : 'عرض صور جوية للبيوت'}
                  style={{ position: 'absolute', top: 12, right: 14, minHeight: 42, paddingHorizontal: 14, borderRadius: 21, backgroundColor: satellite ? colors.accent : colors.surface, borderWidth: 1, borderColor: colors.border, flexDirection: 'row-reverse', alignItems: 'center', gap: 7, elevation: 4 }}>
                  <Text style={{ fontSize: 16 }}>{satellite ? '🗺️' : '🛰️'}</Text>
                  <Text style={{ color: satellite ? colors.onAccent : colors.text, fontSize: 13, fontWeight: '900' }}>{satellite ? 'خريطة' : 'صور جوية'}</Text>
                </Pressable>
              ) : null}
              {satellite && satelliteAvailable ? <View pointerEvents="none" style={{ position: 'absolute', left: 8, bottom: 8, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 }}><Text style={{ color: '#FFFFFF', fontSize: 10 }}>© Mapbox © Maxar © OpenStreetMap</Text></View> : null}
              {!mapReady || mapFailed ? (
                <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
                  <View style={{ backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14, paddingVertical: 10, maxWidth: 300 }}>
                    <Text style={{ color: colors.text, fontSize: 13, fontWeight: '800', textAlign: 'center', lineHeight: 20 }}>{mapFailed ? 'ما قدرنا نحمّل الخريطة (النت ضعيف؟). فيك تضغط «موقعي الحالي» وتثبّت موقعك بدونها.' : 'عم نحمّل الخريطة…'}</Text>
                  </View>
                </View>
              ) : null}
              {/* the fixed pin: its tip sits on the map centre */}
              <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' }}>
                <View style={{ marginBottom: 46 }}><Pin kind={kind} size={46} /></View>
                <View style={{ position: 'absolute', width: 10, height: 10, borderRadius: 5, backgroundColor: 'rgba(0,0,0,0.35)' }} />
              </View>
              <Pressable onPress={() => void locateMe()} disabled={locating} accessibilityRole="button" accessibilityLabel="استخدم موقعي الحالي"
                style={{ position: 'absolute', right: 14, bottom: 14, minHeight: 44, paddingHorizontal: 16, borderRadius: 22, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, flexDirection: 'row-reverse', alignItems: 'center', gap: 8, elevation: 4 }}>
                {locating ? <ActivityIndicator color={colors.text} /> : <Text style={{ fontSize: 16 }}>📍</Text>}
                <Text style={{ color: colors.text, fontSize: 13.5, fontWeight: '900' }}>موقعي الحالي</Text>
              </Pressable>
            </View>
          ) : fallback}
        </MapBoundary>
        <View style={{ padding: 16, paddingBottom: Math.max(insets.bottom, Platform.OS === 'android' ? 28 : 20) + 14, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border, gap: 10 }}>
          {note ? <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: '700', textAlign: 'right' }}>{note}</Text> : null}
          <Pressable onPress={() => void confirm()} disabled={!ml || saving} accessibilityRole="button"
            style={{ minHeight: 52, borderRadius: 16, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', opacity: !ml || saving ? 0.5 : 1 }}>
            {saving ? <ActivityIndicator color={colors.onAccent} /> : <Text style={{ color: colors.onAccent, fontSize: 16, fontWeight: '900' }}>تثبيت الموقع هون</Text>}
          </Pressable>
        </View>
      </View>
    </>
  );
}

// ---------------------------------------------------------------- map of one order
// Shop, home and (when known) the driver. Used by the customer to follow the driver and by the driver to see the route ends.
export function OrderMap({ store, home, driver, colors, height = 210 }: { store?: LatLng | null; home?: LatLng | null; driver?: LatLng | null; colors: MapColors; height?: number }) {
  const ml = mapLibre();
  const cameraRef = useRef<import('@maplibre/maplibre-react-native').CameraRef>(null);
  const points = [store, home, driver].filter((p): p is LatLng => !!p);
  const signature = points.map((p) => `${p.latitude.toFixed(4)},${p.longitude.toFixed(4)}`).join('|');
  const fit = useCallback(() => {
    if (!cameraRef.current || !points.length) return;
    const lons = points.map((p) => p.longitude); const lats = points.map((p) => p.latitude);
    cameraRef.current.fitBounds([Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)], { padding: { top: 48, right: 48, bottom: 48, left: 48 }, duration: 600 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);
  useEffect(() => { fit(); }, [fit]);
  if (!ml || !points.length) return null;
  const first = points[0];
  return (
    <MapBoundary fallback={null}>
      <View style={{ height, borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
        <ml.Map style={{ flex: 1 }} mapStyle={MAP_STYLE} touchRotate={false} touchPitch={false} compass={false} logo={false} androidView="texture" attributionPosition={{ bottom: 4, left: 4 }}>
          <ml.Camera ref={cameraRef} initialViewState={{ center: lngLat(first), zoom: 14 }} />
          {store ? <ml.Marker id="store" lngLat={lngLat(store)} anchor="bottom"><Pin kind="store" /></ml.Marker> : null}
          {home ? <ml.Marker id="home" lngLat={lngLat(home)} anchor="bottom"><Pin kind="home" /></ml.Marker> : null}
          {driver ? <ml.Marker id="driver" lngLat={lngLat(driver)} anchor="center"><Pin kind="driver" size={44} /></ml.Marker> : null}
        </ml.Map>
      </View>
    </MapBoundary>
  );
}

export function openInMaps(point: LatLng, label?: string) { void Linking.openURL(mapsUrl(point, label)).catch(() => undefined); }
export function openDirections(point: LatLng) { void Linking.openURL(mapsDirectionsUrl(point)).catch(() => undefined); }

/** "افتح بخرائط جوجل" for a place (the driver uses it for the shop and for the customer). */
export function MapsButton({ point, label, title, colors, directions = true }: { point: LatLng; label?: string; title: string; colors: MapColors; directions?: boolean }) {
  return (
    <Pressable onPress={() => (directions ? openDirections(point) : openInMaps(point, label))} accessibilityRole="button" accessibilityLabel={title}
      style={{ minHeight: 46, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 14 }}>
      <Text style={{ fontSize: 16 }}>🗺️</Text>
      <Text style={{ color: colors.text, fontSize: 13.5, fontWeight: '900' }}>{title}</Text>
    </Pressable>
  );
}

// ---------------------------------------------------------------- live location
const ACTIVE_STATUSES = ['accepted', 'assigned', 'shopping', 'awaiting_approval', 'purchased', 'delivering'];
export const isTrackableStatus = (status: string) => ACTIVE_STATUSES.includes(status);

/**
 * Driver side: while the driver has an active order and the app is open, send the phone position about every 10 seconds.
 * The server accepts it only for the driver's own active order and forgets it when the order ends.
 */
export function useDriverLocationReporter(orderId: string | null, enabled: boolean) {
  useEffect(() => {
    if (!enabled || !orderId || !supabase) return;
    const Location = locationModule();
    if (!Location) return;
    let cancelled = false;
    let subscription: { remove: () => void } | null = null;
    let lastSent = 0;
    void (async () => {
      try {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (permission.status !== 'granted' || cancelled) return;
        subscription = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.Balanced, timeInterval: 10000, distanceInterval: 15 },
          (position) => {
            const now = Date.now();
            if (now - lastSent < 8000 || !supabase) return;
            lastSent = now;
            void supabase.rpc('driver_report_location', { p_order_id: orderId, p_latitude: position.coords.latitude, p_longitude: position.coords.longitude }).then(() => undefined, () => undefined);
          },
        );
        if (cancelled) subscription.remove();
      } catch { /* location is a bonus; the order flow never depends on it */ }
    })();
    return () => { cancelled = true; subscription?.remove(); };
  }, [orderId, enabled]);
}

export type DriverFix = LatLng & { updatedAt: string };

/** Customer side: ask for the driver's position about every 10 seconds while the order is active. */
export function useDriverLocation(orderId: string | null, enabled: boolean): DriverFix | null {
  const [state, setState] = useState<{ orderId: string; fix: DriverFix | null } | null>(null);
  useEffect(() => {
    if (!enabled || !orderId || !supabase) return;
    let cancelled = false;
    const poll = async () => {
      if (!supabase) return;
      const { data, error } = await supabase.rpc('order_driver_location', { p_order_id: orderId });
      if (cancelled || error) return;
      const row = Array.isArray(data) ? data[0] : null;
      setState({ orderId, fix: row ? { latitude: row.latitude, longitude: row.longitude, updatedAt: row.updated_at } : null });
    };
    void poll();
    const timer = setInterval(() => void poll(), 10000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [orderId, enabled]);
  return enabled && state && state.orderId === orderId ? state.fix : null;
}

/**
 * The customer's tracking block: a short text card that always works (even when the map cannot load on a weak connection),
 * and the map under it when the build has one.
 */
export function DriverTracker({ driverName, driverPhone, fix, store, home, colors, showStore }: {
  driverName: string | null; driverPhone?: string | null; fix: DriverFix | null; store: LatLng | null; home: LatLng | null; colors: MapColors; showStore: boolean;
}) {
  if (!fix && !home) return null;
  const meters = fix && home ? distanceMeters(fix, home) : null;
  const eta = meters !== null ? etaMinutes(meters) : null;
  const headline = !fix ? 'السائق لسا ما شغّل التتبع' : meters !== null && meters < 150 ? 'السائق وصل عندك تقريباً' : meters !== null && meters < 1500 ? `السائق قريب · حوالي ${eta} دقايق` : meters !== null ? `السائق بعيد ${formatDistance(meters)} · حوالي ${eta} دقيقة` : 'السائق بالطريق';
  return (
    <View style={{ gap: 10 }}>
      <View style={{ borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, padding: 12, flexDirection: 'row-reverse', alignItems: 'center', gap: 12 }}>
        <Pin kind="driver" size={40} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontSize: 14.5, fontWeight: '900', textAlign: 'right' }}>{headline}</Text>
          {driverName ? <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: '700', textAlign: 'right', marginTop: 2 }}>{driverName}</Text> : null}
        </View>
        {driverPhone ? (
          <Pressable onPress={() => void Linking.openURL(`tel:${driverPhone}`).catch(() => undefined)} accessibilityRole="button" accessibilityLabel="اتصل بالسائق"
            style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 18 }}>📞</Text>
          </Pressable>
        ) : null}
      </View>
      {fix ? <OrderMap store={showStore ? store : null} home={home} driver={fix} colors={colors} height={200} /> : null}
    </View>
  );
}
