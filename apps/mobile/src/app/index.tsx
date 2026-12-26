import { Children, Component, Fragment, createContext, isValidElement, memo, startTransition, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { confirmDialog, setConfirmTheme } from '@/components/ConfirmDialog';
import { useLocalSearchParams, useRouter } from 'expo-router';
import type { Metadata } from 'expo-router/server';
import { AccessibilityInfo, ActivityIndicator, Animated, AppState, BackHandler, Easing, Keyboard, KeyboardAvoidingView, Linking, Platform, RefreshControl, ScrollView, Share, StyleSheet, Switch, TextInput, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewProps } from 'react-native';
import { Modal } from '@/components/TrackedModal';
import { Pressable } from '@/components/PressableFeedback';
import { SymbolView, type AndroidSymbol, type SFSymbol } from 'expo-symbols';
import * as Notifications from 'expo-notifications';
import { useNetworkState } from 'expo-network';
import type { NotificationResponse } from 'expo-notifications';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Updates from 'expo-updates';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { tokens } from '@labbayk/design-tokens';
import type { Session } from '@supabase/supabase-js';
import type { Database } from '@labbayk/shared/database.types';
import { readStoredSession, recheckBackend, supabase, supabaseConfigured } from '@/lib/supabase';
import { getBackendHealth, subscribeBackendHealth, type BackendHealth } from '@/lib/network-health';
import { loginPhoneLabel, ltrText } from '@/lib/phone-login';
import { asciiDigits } from '@/lib/driver-application';
import { AdminAccountCard, AdminAccountDetails } from '@/components/AdminAccountCard';
import { OrderConfirmDialog } from '@/components/OrderConfirmDialog';
import { AddressSheet, MAX_ADDRESSES } from '@/components/AddressSheet';
import { TownSheet } from '@/components/TownSheet';
import { keyboardPad, keyboardReveal, revealFocusedField, revealMove } from '@/lib/keyboard-reveal';
import { DeliveryClosedBanner } from '@/components/DeliveryClosedBanner';
import { AdminAnnouncement } from '@/components/AdminAnnouncement';
import { AdminOrderBlocks } from '@/components/AdminOrderBlocks';
import { DeliveryHoursCard, deliveryHoursSeen, useDeliveryHoursSummary } from '@/components/DeliveryHoursCard';
import { closedCopy, useDeliveryStatus } from '@/lib/delivery-hours';
import { HomeDealsSwitchCard, TimedDeliveryOfferCard, TopOrderedSwitchCard } from '@/components/TimedDeliveryOfferCard';
import { AdminDutyBar, adminDutySeen } from '@/components/AdminDutyBar';
import { OwnerAnalytics } from '@/components/OwnerAnalytics';
import { AdminActivityPage } from '@/components/AdminActivity';
import { FeatureVotesList, shamTripVoteListSeen } from '@/components/FeatureVotesPage';
import { AdminTeamPage, removeDriverFromTeam, useAppOwner } from '@/components/AdminTeam';
import { permissionRefusal, useAdminAccess } from '@/lib/admin-access';
import { DownloadCountsTable, downloadCountsHint, downloadCountsSeen, useDownloadCounts } from '@/components/DownloadCountsCard';
import { LoginPhoneCard } from '@/components/LoginPhoneCard';
import { LoginEmailCard } from '@/components/LoginEmailCard';
import { clearCustomerOrderDraft, clearCustomerOrdersSnapshot, loadCustomerOrderDraft, loadCustomerOrdersSnapshot, saveCustomerOrderDraft, saveCustomerOrdersSnapshot, type CustomerOrderImageDraft, type CustomerOrderSnapshot, type CustomerOrderStoreDraft } from '@/lib/customer-order-draft';
import { clearDriverOrdersSnapshot, loadDriverOrdersSnapshot, saveDriverOrdersSnapshot } from '@/lib/driver-orders-cache';
import { checkPushStatus, ensureAndroidAlertChannels, enablePushNotifications, hasRegisteredPushToken, peekPushFailureStage, peekPushStatus, refreshPushRegistrationIfDue, subscribePushStatus, unregisterPushNotifications, webNotificationPermission, type PushFailureStage, type PushRegistrationResult } from '@/lib/push-notifications';
import { AuthScreen, PasswordRecoveryScreen, type PasswordStep } from '@/components/AuthScreen';
import { LegalLinksSection } from '@/components/LegalLinksSection';
import { SUPPORT_EMAIL } from '@/lib/legal-contact';
import { ltrPhone, prettyPhone, useSupportContact, whatsappUrl } from '@/lib/support-contact';
import { clearImageCaches, forgetOrderImages, imageCacheKey, listOrderImagePaths, peekOrderImagePaths, peekSignedImageUrl, signedImageUrl, signedImageUrls } from '@/lib/storage-cache';
import { shrinkPhoto } from '@/lib/image-compress';
import { launchPhotoPicker } from '@/lib/photo-picker';
import { PhotoPickerHost } from '@/components/PhotoPickerHost';
import { cacheKey, clearUserCache, createRefreshScheduler, isFresh, readMemory, readPersisted, writeMemory, writePersisted } from '@/lib/data-cache';
import { loadAppBoot, sharedAppBoot } from '@/lib/app-boot';
import { failureKind, useRetryWhile, withRetry } from '@/lib/net-retry';
import { editedOrderBlock, sendNewOrder, storeOrderUnavailable } from '@/lib/store-order-link';
import { amountFieldText, minorFromField, moneyText, orderTextInPounds, poundsField, poundsText } from '@/lib/money';
import { MoneyFieldHint } from '@/components/MoneyFieldHint';
import { isNetworkError, isSchemaError } from '@/lib/postgrest-errors';
import { OnScrollEnd, ScrollEndProvider, useOnScrollEnd, useScrollEndHub } from '@/lib/scroll-end';
import { createStickySlot, StickySlotHost, StickySlotProvider } from '@/lib/sticky-slot';
import { findKeptOrderPhoto, forgetKeptOrderPhoto, forgetKeptOrderPhotos, keepOrderPhoto } from '@/lib/order-photo-store';
import { AppText as Text } from '@/components/AppText';
import { DeliveryArrivalCard, DeliveryCountdownCard, DeliveryCountdownChip } from '@/components/DeliveryCountdown';
import { hasCountdown } from '@/lib/delivery-countdown';
import { DeliveryPriceNote } from '@/components/DeliveryPriceNote';
import { createPushRetryLoop } from '@/lib/push-retry';
import { OrderByVoice } from '@/components/OrderByVoice';
import { ShamTripTeaser, shamTripVotesSeen, useShamTripVotes } from '@/components/ShamTripTeaser';
import { appUpdatesEnabled, useAppUpdateHold } from '@/lib/app-updates';
import { UpdateNowLabel, UpdateNowStrip, useUpdateNow } from '@/components/UpdateNow';
import { loadResumePoint, noteScreen, resumePointKey, resumeTab } from '@/lib/resume-point';
import { loadSeen, setSeen, useSeen, useSeenAnswered, useSeenValue, warmSeen, type Seen } from '@/lib/last-seen';
import { FlyLayer, TabHop, TabPill, useShake, Wiggle } from '@/components/Motion';
import { useLivingLook } from '@/lib/app-look';
import { ToastProvider, useAppToast, useToastMessage } from '@/components/Toast';
import { OnboardingFlow } from '@/components/Onboarding';
import { HomeDeals, HomeSaleCard, HomeTopOrdered, StoreBasket, StoreCelebration, StoreCirclesRow, StoreLogoBadge, StoresFlow, type Celebration } from '@/components/Stores';
import { fetchItemPrices, useStores } from '@/lib/stores-data';
import { AdminStoresPage } from '@/components/AdminStores';
import { MyStoreCard, MyStorePage } from '@/components/MyStore';
import { AcceptForStoreSheet, MyStoreOrdersBar, MyStoreOrdersPage, SHOP_OWNER_EVENTS, useMyStoreOrders } from '@/components/MyStoreOrders';
import { onRoleRefresh } from '@/lib/role-refresh';
import { addCustomLine, addLine, buildOrderBlock, changeLineQty, earnedOffers, isSoldOut, lineDetailLabel, orderTextTotal, parseOrderText, priceChangeNotice, pricedLines, qtyByItem, repriceLines, repriceOrderBlock, setLineNote, stripOrderBlock, type Store, type StoreLine, type StoreMode } from '@/lib/stores';
import { AppExtrasSection } from '@/components/AppExtrasSection';
import { DriverJoinCard } from '@/components/DriverJoin';
import { WelcomeOfferModal, WelcomeOfferStrip, isFreeDelivery, markWelcomeOfferSeen, ordersLabel, wasWelcomeOfferSeen, type WelcomeOffer } from '@/components/WelcomeOffer';
import { isOnboardingDone, markOnboardingDone } from '@/lib/app-growth-device';
import { isNewAccount, type OnboardingRole } from '@/lib/app-growth';

const c: any = tokens.color;
if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async notification => {
      const isTest = notification.request.content.data?.testNotification === true;
      return { shouldShowBanner: !isTest, shouldShowList: !isTest, shouldPlaySound: !isTest, shouldSetBadge: false };
    },
  });
}
const MobileThemeContext = createContext<{ colors: any; styles: Record<string, any> } | null>(null);
function useMobileTheme() {
  const theme = useContext(MobileThemeContext);
  if (!theme) throw new Error('useMobileTheme must be used inside MobileThemeContext');
  return theme;
}
const mobileThemeKey = 'labbayk-theme';
// Which screen this device opened last, so the launch skeleton has the right shape from the first frame.
const bootShellKey = 'labbayk-boot-shell';
type BootShell = 'admin' | 'app';
// Static web exports carry their build date in the HTML, independent of native OTA releases.
const webBuildTime = Platform.OS === 'web' && typeof document !== 'undefined'
  ? document.querySelector('meta[name="labbayk-built-at"]')?.getAttribute('content')
  : null;
const releaseDate = Platform.OS === 'web'
  ? (webBuildTime ? new Date(webBuildTime) : null)
  : Updates.createdAt;
const buildStamp = releaseDate && Number.isFinite(releaseDate.getTime())
  ? `آخر تحديث: ${new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(releaseDate)}`
  : (Platform.OS === 'web' ? 'نسخة الويب' : 'وقت التحديث غير متاح');
const lightPalette = { ...tokens.color, background: '#F5F7F2', surface: '#FFFFFF', raised: '#EFF5E8', surfaceRaised: '#EFF5E8', border: '#DCE4D8', text: '#20241F', muted: '#5D645B', primary: '#343A32', accent: '#287A55', danger: '#B42318' } as unknown as typeof tokens.color;
const lightColorMap: Record<string, string> = {
  '#0B1411':'#F5F7F2','#101A14':'#F5F7F2','#0F1A13':'#F5F7F2','#111c16':'#F5F7F2','#121d16':'#F5F7F2',
  '#142119':'#FFFFFF','#15231a':'#FFFFFF','#17251C':'#F5F7F2','#17251c':'#F5F7F2','#1D2B24':'#FFFFFF','#25382E':'#EFF5E8','#25382d':'#EFF5E8','#26382c':'#EFF5E8','#263b2c':'#EFF5E8','#26392c':'#EFF5E8','#283b2d':'#EFF5E8','#223128':'#EFF5E8','#344629':'#EFF5E8','#2C4034':'#DCE4D8','#33473b':'#DCE4D8','#3b5143':'#DCE4D8','#405449':'#DCE4D8','#42564a':'#DCE4D8','#3A5143':'#DCE4D8',
  '#FFFFFF':'#20241F','#ffffff':'#20241F','#fff':'#20241F','#E4EEE7':'#30372F','#A9B9B0':'#5D645B','#8fa196':'#687066','#839188':'#687066','#819087':'#58675D','#91A397':'#58675D','#99AA9E':'#58675D','#99bd75':'#496037','#DFFFAD':'#30372F','#DFFFAE':'#30372F','#D3EFA4':'#30372F','#B8C8BE':'#5D645B','#FFC1AD':'#A33420','#FFD1D1':'#A33420','#FFE2A0':'#765500',
  '#451E21':'#FBE9E7','#302321':'#FBE9E7','#352D1D':'#FFF4D6','#263820':'#EFF5E8','#3A2D18':'#FFF4D6'
};
function stylesForTheme(definitions: Record<string, Record<string, unknown>>, theme: 'dark' | 'light'): Record<string, any> {
  if (theme === 'dark') return StyleSheet.create(definitions as never) as Record<string, any>;
  const mapped = Object.fromEntries(Object.entries(definitions).map(([name, style]) => [name, Object.fromEntries(Object.entries(style).map(([property, value]) => {
    if (typeof value !== 'string' || !/color/i.test(property)) return [property, value];
    if (property === 'color' && ['#0B1411','#101A14','#0F1A13'].includes(value)) return [property, '#20241F'];
    const replacement = lightColorMap[value];
    if (replacement) return [property, replacement];
    if (/^border.*color$/i.test(property) && /^#[0-9a-f]{6}$/i.test(value)) return [property, value.toUpperCase() === '#B7FF30' ? '#9ACB28' : '#DCE4D8'];
    if (/^#[0-9a-f]{6}$/i.test(value)) {
      const raw = value.slice(1);
      const luminance = (parseInt(raw.slice(0, 2), 16) * 299 + parseInt(raw.slice(2, 4), 16) * 587 + parseInt(raw.slice(4, 6), 16) * 114) / 1000;
      if (property === 'backgroundColor' && luminance < 62) return [property, '#F3F6F2'];
      if (property === 'backgroundColor' && luminance < 112) return [property, '#EDF3ED'];
      if (property === 'backgroundColor' && luminance < 158) return [property, '#E6F0D8'];
      if ((property === 'color' || property === 'tintColor') && luminance > 165) return [property, '#343A32'];
      if ((property === 'color' || property === 'tintColor') && luminance < 45) return [property, '#20241F'];
    }
    return [property, value];
  }))]));
  const driverPrimarySurfaces = ['driverHeroOrb','driverAvailabilityAction','driverAvailabilityHeroIconOn','driverSaveButton','completeDriverProfile','driverOnboardingIcon','driverOnboardingButton','driverFooterButtonActive'];
  for (const name of driverPrimarySurfaces) {
    if (mapped[name]) mapped[name].backgroundColor = '#B7FF30';
  }
  const driverPrimaryText = ['driverAvailabilityActionText','driverSaveButtonText','completeDriverProfileText','driverOnboardingButtonText','driverFooterLabelActive'];
  for (const name of driverPrimaryText) {
    if (mapped[name]) mapped[name].color = '#0B1411';
  }
  if (mapped.driverHero) Object.assign(mapped.driverHero, { backgroundColor: '#F2F7E8', borderColor: '#C9D9A7' });
  if (mapped.driverAvailabilityHeroOn) Object.assign(mapped.driverAvailabilityHeroOn, { backgroundColor: '#F0F6E4', borderColor: '#B7D66C' });
  if (mapped.driverOnboardingCard) Object.assign(mapped.driverOnboardingCard, { backgroundColor: '#FFFFFF', borderColor: '#DCE4D8' });
  if (mapped.driverHeaderAvatar) mapped.driverHeaderAvatar.borderColor = '#A7CF45';
  if (mapped.driverPhotoRing) mapped.driverPhotoRing.borderColor = '#A7CF45';
  if (mapped.driverTabBadgeText) mapped.driverTabBadgeText.color = '#FFFFFF';
  Object.assign(mapped.driverFooter, { backgroundColor: '#FFFFFF', borderTopColor: '#CCD6C8' });
  Object.assign(mapped.driverFooterButtonActive, { backgroundColor: '#B7FF30' });
  Object.assign(mapped.driverFooterLabel, { color: '#495248', fontSize: 11 });
  Object.assign(mapped.driverFooterLabelActive, { color: '#17210F', fontSize: 11, fontWeight: '900' });
  Object.assign(mapped.driverTabBadge, { minWidth: 22, height: 22, borderRadius: 11, right: -7, top: -6, paddingHorizontal: 4, backgroundColor: '#C62828', borderColor: '#FFFFFF', borderWidth: 2 });
  Object.assign(mapped.driverTabBadgeText, { color: '#FFFFFF', fontSize: 10, fontWeight: '900' });
  Object.assign(mapped.footer, { backgroundColor: '#FFFFFF', borderTopColor: '#CCD6C8' });
  Object.assign(mapped.footerButtonActive, { backgroundColor: '#B7FF30' });
  Object.assign(mapped.footerItem, { color: '#495248', fontSize: 12 });
  Object.assign(mapped.footerActive, { color: '#17210F', fontSize: 12, fontWeight: '900' });
  Object.assign(mapped.accountIntro, { borderRightWidth: 3, borderRightColor: '#B7FF30', paddingRight: 10 });
  Object.assign(mapped.profileSectionCard, { borderColor: '#D5E1C8' });
  Object.assign(mapped.accountRoleTag, { backgroundColor: '#EDF7D9', borderColor: '#D4E3BD' });
  Object.assign(mapped.accountRoleTagText, { color: '#405D1B' });
  Object.assign(mapped.customerIdentityAvatar, { backgroundColor: '#F8FBEF' });
  Object.assign(mapped.driverIdentityAvatar, { backgroundColor: '#F8FBEF', borderColor: '#A7CF45' });
  Object.assign(mapped.driverIdentityName, { color: '#20241F' });
  Object.assign(mapped.driverIdentityEmail, { color: '#5D645B' });
  Object.assign(mapped.driverRoleTag, { backgroundColor: '#EDF7D9', borderColor: '#D4E3BD' });
  Object.assign(mapped.driverRoleTagText, { color: '#405D1B' });
  Object.assign(mapped.driverIdentityFact, { backgroundColor: '#F8FBEF', borderColor: '#D4E3BD' });
  Object.assign(mapped.driverIdentityFactLabel, { color: '#626D5A' });
  Object.assign(mapped.driverIdentityFactValue, { color: '#20241F' });
  Object.assign(mapped.profileHeadingIcon, { backgroundColor: '#B7FF30' });
  Object.assign(mapped.profileSectionTag, { color: '#405D1B', backgroundColor: '#EDF7D9' });
  Object.assign(mapped.profileSectionAction, { backgroundColor: '#F8FBEF', borderColor: '#D4E3BD' });
  Object.assign(mapped.profileSectionActionText, { color: '#405D1B' });
  Object.assign(mapped.profileSectionActionPrimary, { backgroundColor: '#B7FF30', borderColor: '#B7FF30' });
  Object.assign(mapped.profileSectionActionTextPrimary, { color: '#17210F' });
  Object.assign(mapped.profileAddressSummary, { backgroundColor: '#F8FBEF', borderColor: '#D4E3BD' });
  Object.assign(mapped.profileThemeRow, { backgroundColor: '#F8FBEF', borderColor: '#D4E3BD' });
  Object.assign(mapped.profileThemeIcon, { backgroundColor: '#B7FF30' });
  Object.assign(mapped.profileThemeState, { backgroundColor: '#E9F8C9' });
  Object.assign(mapped.profileThemeStateText, { color: '#405D1B' });
  Object.assign(mapped.address, { minHeight: 64, paddingHorizontal: 12, backgroundColor: '#FFFFFF', borderColor: '#D5E1C8' });
  Object.assign(mapped.pin, { width: 36, height: 36, borderRadius: 12, backgroundColor: '#EDF7D9' });
  Object.assign(mapped.pinGlyph, { color: '#385616' });
  Object.assign(mapped.addressEyebrow, { color: '#626D5A' });
  Object.assign(mapped.addressName, { color: '#20241F' });
  Object.assign(mapped.addressChangeButton, { minWidth: 88, flexShrink: 0, backgroundColor: '#B7FF30', borderColor: '#A3E51E' });
  Object.assign(mapped.addressChange, { color: '#0B1411', fontSize: 12, fontWeight: '900', flexShrink: 0 });
  Object.assign(mapped.ordersIntroCard, { backgroundColor: '#FFFFFF', borderColor: '#D5E1C8' });
  Object.assign(mapped.ordersEyebrow, { color: '#56751F' });
  Object.assign(mapped.ordersEyebrowDot, { backgroundColor: '#B7FF30' });
  Object.assign(mapped.ordersBackButton, { backgroundColor: '#F3F8E8', borderColor: '#D3E2B9' });
  Object.assign(mapped.ordersBackButtonText, { color: '#405D1B' });
  Object.assign(mapped.ordersCountBadge, { backgroundColor: '#B7FF30', borderColor: '#A3E51E' });
  Object.assign(mapped.ordersCountValue, { color: '#17210F' });
  Object.assign(mapped.ordersCountLabel, { color: '#385616' });
  Object.assign(mapped.ordersRefreshButton, { backgroundColor: '#EFF7DF', borderColor: '#D3E2B9' });
  Object.assign(mapped.notificationCard, { backgroundColor: '#FFFFFF', borderColor: '#CCD6C8' });
  Object.assign(mapped.notificationIcon, { backgroundColor: '#EDF7D9', borderColor: '#CFDDB7' });
  Object.assign(mapped.notificationCount, { backgroundColor: '#B7FF30', borderColor: '#9BCB35' });
  Object.assign(mapped.notificationCountText, { color: '#17210F', fontSize: 13, fontWeight: '900' });
  Object.assign(mapped.notificationItemRead, { opacity: 1 });
  Object.assign(mapped.notificationItemBody, { color: '#4F584D' });
  Object.assign(mapped.notificationItemMeta, { color: '#586253', fontSize: 11 });
  Object.assign(mapped.notificationItemTitle, { flex: 1, minWidth: 0, color: '#20241F' });
  Object.assign(mapped.notificationDot, { backgroundColor: '#6C9F16' });
  Object.assign(mapped.notificationDotRead, { backgroundColor: '#849080' });
  Object.assign(mapped.notificationUnreadPill, { backgroundColor: '#E9F8C9', borderColor: '#B7D87A' });
  Object.assign(mapped.notificationUnreadPillText, { color: '#385616' });
  Object.assign(mapped.notificationMarkAll, { backgroundColor: '#EFF7DF', borderColor: '#D3E2B9' });
  Object.assign(mapped.notificationMarkAllText, { color: '#405D1B' });
  Object.assign(mapped.notificationItemStandalone, { backgroundColor: '#FBFCF9', borderColor: '#D1DACD' });
  Object.assign(mapped.notificationItemUnread, { backgroundColor: '#F3F9E8', borderColor: '#BAD48D' });
  Object.assign(mapped.navigationNotificationBadge, { backgroundColor: '#B7FF30', borderColor: '#17210F' });
  Object.assign(mapped.navigationNotificationBadgeText, { color: '#17210F' });
  Object.assign(mapped.notificationOrderCard, { borderColor: '#9ACB28', backgroundColor: '#F3F9E8' });
  Object.assign(mapped.notificationOrderLabel, { color: '#17210F', backgroundColor: '#B7FF30' });
  return StyleSheet.create(mapped as never) as Record<string, any>;
}
const numberFormatter = new Intl.NumberFormat('en-US');
const normalizeDigits = (value: string) => value.replace(/[٠-٩۰-۹]/g, (digit) => {
  const code = digit.charCodeAt(0);
  return String(code >= 0x06F0 ? code - 0x06F0 : code - 0x0660);
}).replace(/\D/g, '');
const normalizeSyrianMobile = (value: string) => {
  const digits = normalizeDigits(value);
  const national = digits.startsWith('00963') ? digits.slice(5) : digits.startsWith('963') ? digits.slice(3) : digits;
  return (national.startsWith('0') ? national.slice(1) : national).slice(0, 9);
};
const formatSyrianMobile = (value: string) => {
  const digits = normalizeSyrianMobile(value);
  return digits ? `0${digits}`.replace(/^(\d{4})(\d{0,3})(\d{0,3})$/, (_match, first: string, second: string, third: string) => [first, second, third].filter(Boolean).join(' ')) : '';
};
const shortTimeFormatter = new Intl.DateTimeFormat('ar-SY', { timeStyle: 'short' });
const shortDateTimeFormatter = new Intl.DateTimeFormat('ar-SY', { dateStyle: 'medium', timeStyle: 'short' });
export function generateMetadata(): Metadata {
  return { title: 'لَبّيك | اطلب، والباقي علينا.', description: 'خدمة يومك تبدأ من هون. احتياجاتك، بطلب واحد.' };
}
type Address = Database['public']['Tables']['addresses']['Row'];
type DriverOfferAddress = Pick<Address, 'id'|'label'|'street'|'city'|'neighborhood'|'building'|'landmark'>;
// The customer's newest orders are kept live (refresh, realtime, saved snapshot); older ones load
// on demand, CUSTOMER_ORDERS_PAGE at a time, when the customer scrolls past them.
const CUSTOMER_ORDERS_PAGE = 30;
const CUSTOMER_ORDER_COLUMNS = 'id,is_urgent,status,accepted_at,request_text,delivery_fee_minor,delivery_quote_set_at,delivery_quote_approved_at,purchase_amount_minor,purchase_approved_at,created_at,driver_id,delivered_at,delivery_proof_path,loyalty_discount_minor';
// The same list with the store columns, so «طلباتي» needs one request instead of two.
const CUSTOMER_ORDER_STORE_COLUMNS = `${CUSTOMER_ORDER_COLUMNS},store_id,store_status,store_prep_minutes,store_price_minor,store_reject_reason` as const;
type CustomerOrder = Pick<Database['public']['Tables']['orders']['Row'], 'id'|'status'|'accepted_at'|'request_text'|'delivery_fee_minor'|'delivery_quote_set_at'|'delivery_quote_approved_at'|'purchase_amount_minor'|'purchase_approved_at'|'created_at'|'delivery_proof_path'|'loyalty_discount_minor'> & { driver_id?: string | null; delivered_at?: string | null; is_urgent?: boolean };
type DriverOfferCard = { id: string; expires_at: string; order: Pick<Database['public']['Tables']['orders']['Row'], 'id'|'status'|'request_text'|'delivery_fee_minor'|'address_id'> & { is_urgent?: boolean; address: DriverOfferAddress | null } };
type DriverActiveOrder = Pick<Database['public']['Tables']['orders']['Row'], 'id'|'status'|'accepted_at'|'request_text'|'delivery_fee_minor'|'purchase_amount_minor'|'purchase_approved_at'|'created_at'|'address_id'> & { loyalty_discount_minor?: number; is_urgent?: boolean; address: Pick<Address, 'id'|'label'|'street'|'city'|'neighborhood'|'contact_phone'|'building'|'landmark'> | null };
const newRequestKey = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => { const value = Math.random() * 16 | 0; return (char === 'x' ? value : (value & 3 | 8)).toString(16); });
type OrderImage = CustomerOrderImageDraft & { uri: string };
type SavedAddress = Pick<Address, 'id'|'label'|'street'|'city'|'neighborhood'|'contact_phone'|'building'|'landmark'>;
const savedAddressOf = (row: SavedAddress): SavedAddress => ({ id: row.id, label: row.label, street: row.street, city: row.city, neighborhood: row.neighborhood, contact_phone: row.contact_phone, building: row.building, landmark: row.landmark });
type AddressBookCache = { multi: boolean; list: SavedAddress[] };
type ProfileAvatarDraft = { uri: string; mimeType: string; extension: string };
const orderStatus: Record<string, string> = { requested:'بانتظار تحديد أجرة التوصيل', quoted:'بانتظار سائق متاح', searching:'عم نفتش على سائق', accepted:'قبل السائق الطلب', assigned:'تم تعيين سائق', shopping:'عم نجهز طلبك', awaiting_approval:'عم نجهز طلبك', purchased:'تم الشراء', delivering:'بالطريق لعندك', delivered:'تم التوصيل', settled:'تمت التسوية', disputed:'قيد مراجعة الدعم', cancelled:'ملغي' };

// Scroll container that keeps the focused input visible above the keyboard on every page.
type ScrollHandle = React.ComponentRef<typeof ScrollView>;
// It also tells the lists inside it when the user nears the bottom (load-on-scroll, see scroll-end).
// On Android the window does not shrink for the keyboard (edge-to-edge), so the ScrollView does not bring the
// field you tapped above it: once the keyboard is up, the page scrolls just enough to show the focused field.
// A field can ask for room under it (its confirm button) and for a fresh check when it takes focus while the
// keyboard is already up, which fires no keyboard event.
type Measurable = { measureInWindow?: (done: (x: number, y: number, width: number, height: number) => void) => void };
function KeyboardScroll({ children, onScroll, ref, ...props }: ScrollViewProps & { ref?: React.Ref<ScrollHandle> }) {
  const ios = Platform.OS === 'ios';
  const hub = useScrollEndHub();
  const scrollRef = useRef<ScrollHandle | null>(null);
  const offsetY = useRef(0);
  // Empty room added under the page while the keyboard is up, so even the last field can rise above it.
  const [padUnder, setKeyboardPad] = useState(0);
  const setRef = useCallback((node: ScrollHandle | null) => {
    scrollRef.current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) (ref as React.RefObject<ScrollHandle | null>).current = node;
  }, [ref]);
  const handleScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => { offsetY.current = event.nativeEvent.contentOffset.y; hub.onScroll(event); onScroll?.(event); }, [hub, onScroll]);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const later = (ms: number, run: () => void) => { const id = setTimeout(() => { timers.delete(id); run(); }, ms); timers.add(id); };
    let watch: ReturnType<typeof setInterval> | undefined;
    let lastInput: unknown = null;
    const reveal = (keyboardTop: number) => {
      const input = TextInput.State.currentlyFocusedInput() as unknown as Measurable | null | undefined;
      const scroll = scrollRef.current as unknown as (Measurable & { scrollTo: (options: { y: number; animated: boolean }) => void; getInnerViewRef?: () => Measurable | null }) | null;
      if (!input?.measureInWindow || !scroll?.measureInWindow) return;
      const inner = scroll.getInnerViewRef?.() ?? null;
      scroll.measureInWindow((_sx, scrollTop, _sw, scrollHeight) => {
        // room under the page for the part of it that sits behind the keyboard
        setKeyboardPad(keyboardPad({ scrollTop, scrollHeight, keyboardTop }));
        const place = (offset: number) => input.measureInWindow?.((_x, y, _w, height) => {
          const move = revealMove({ scrollTop, scrollHeight, keyboardTop, fieldTop: y, fieldHeight: height, extra: keyboardReveal.extra });
          if (move) scroll.scrollTo({ y: offset + move, animated: true });
        });
        // where the page really is now: the scroll events arrive late, and the system scrolls on its own
        if (inner?.measureInWindow) inner.measureInWindow((_ix, innerTop) => place(Math.max(0, scrollTop - innerTop)));
        else place(offsetY.current);
      });
    };
    // the page settles in steps (keyboard, then the system's own scroll), so look again shortly after
    const settle = (keyboardTop: number) => { reveal(keyboardTop); later(220, () => reveal(keyboardTop)); later(520, () => reveal(keyboardTop)); };
    const pages = keyboardReveal.pages;
    pages.add(reveal);
    const show = Keyboard.addListener('keyboardDidShow', (event) => {
      const top = event.endCoordinates.screenY;
      keyboardReveal.top = top;
      lastInput = TextInput.State.currentlyFocusedInput();
      // after the page has made room for the keyboard
      later(140, () => settle(top));
      // moving to another field while the keyboard stays up fires no keyboard event
      if (!watch) watch = setInterval(() => {
        const now = TextInput.State.currentlyFocusedInput();
        if (now === lastInput) return;
        lastInput = now;
        if (now && keyboardReveal.top !== null) settle(keyboardReveal.top);
      }, 250);
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => { keyboardReveal.top = null; clearInterval(watch); watch = undefined; lastInput = null; setKeyboardPad(0); });
    return () => { timers.forEach(clearTimeout); clearInterval(watch); show.remove(); hide.remove(); pages.delete(reveal); };
  }, []);
  const scroll = <ScrollView {...props} ref={setRef} onScroll={handleScroll} scrollEventThrottle={props.scrollEventThrottle ?? 100} keyboardShouldPersistTaps="handled" keyboardDismissMode={ios ? 'interactive' : 'on-drag'} automaticallyAdjustKeyboardInsets={ios}><ScrollEndProvider hub={hub}>{children}</ScrollEndProvider>{padUnder ? <View style={{ height: padUnder }} /> : null}</ScrollView>;
  return Platform.OS === 'android' ? <KeyboardAvoidingView style={{ flex: 1 }} behavior="height">{scroll}</KeyboardAvoidingView> : scroll;
}

const confirmAction = (title: string, message: string, confirmLabel: string) => confirmDialog(title, message, confirmLabel, { danger: true });
/** For confirmations that are not destructive (a payment, approving a driver, confirming a delivery): lime, not red. */
const confirmPositive = (title: string, message: string, confirmLabel: string) => confirmDialog(title, message, confirmLabel);

// One shared pulse for every skeleton block: a loading screen has 20–40 blocks, and one animation
// per block kept the UI thread busy on cheap phones exactly while data was arriving.
const skeletonPulse = new Animated.Value(0.45);
let skeletonUsers = 0;
let skeletonLoop: Animated.CompositeAnimation | null = null;
function useSkeletonPulse() {
  useEffect(() => {
    skeletonUsers += 1;
    if (!skeletonLoop) {
      skeletonLoop = Animated.loop(Animated.sequence([
        Animated.timing(skeletonPulse, { toValue: 1, duration: 750, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(skeletonPulse, { toValue: 0.45, duration: 750, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]));
      skeletonLoop.start();
    }
    return () => {
      skeletonUsers -= 1;
      if (!skeletonUsers && skeletonLoop) { skeletonLoop.stop(); skeletonLoop = null; }
    };
  }, []);
  return skeletonPulse;
}
function SkeletonBlock({ width = '68%', height = 11, style }: { width?: number | `${number}%`; height?: number; style?: object }) {
  const { colors: c } = useMobileTheme();
  const pulse = useSkeletonPulse();
  return <Animated.View style={[{ width, height, borderRadius: 8, backgroundColor: c.border, alignSelf: 'flex-end', opacity: pulse }, style]} />;
}

function SkeletonCard({ children, style }: { children: ReactNode; style?: object }) {
  const { colors: c } = useMobileTheme();
  return <View style={[{ borderRadius: 24, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface, padding: 16 }, style]}>{children}</View>;
}
const skRow = { flexDirection: 'row-reverse', alignItems: 'center', gap: 12 } as const;
const skCol = { flex: 1, gap: 9, alignItems: 'flex-end' } as const;
const sk = (width: number | `${number}%`, height: number, extra?: object) => <SkeletonBlock width={width} height={height} style={{ alignSelf: 'auto', ...extra }} />;

function NotificationsSkeleton({ standalone }: { standalone: boolean }) {
  return <View accessibilityRole="progressbar" accessibilityLabel="تحميل التنبيهات" style={{ gap: 12, paddingVertical: 8 }}>
    {standalone && <View style={{ flexDirection: 'row-reverse', gap: 8, marginBottom: 2 }}>{sk(64, 40, { borderRadius: 20 })}{sk(104, 40, { borderRadius: 20 })}{sk(84, 40, { borderRadius: 20 })}{sk(84, 40, { borderRadius: 20 })}</View>}
    {[0, 1, 2].map((item) => <SkeletonCard key={item}>
      <View style={[skRow, { alignItems: 'flex-start' }]}>{sk(52, 52, { borderRadius: 17 })}<View style={skCol}><View style={[skRow, { justifyContent: 'space-between', width: '100%' }]}>{sk('56%', 16)}{sk(54, 24, { borderRadius: 12 })}</View>{sk('94%', 11)}{sk('68%', 11)}</View></View>
      <View style={{ height: 1, backgroundColor: 'transparent', marginVertical: 13 }} />
      <View style={[skRow, { justifyContent: 'space-between' }]}>{sk(118, 32, { borderRadius: 12 })}{sk(96, 12)}</View>
    </SkeletonCard>)}
  </View>;
}

function OrdersSkeleton({ styles: s }: { styles: Record<string, any> }) {
  return <View accessibilityRole="progressbar" accessibilityLabel="تحميل الطلبات" style={{ gap: 10 }}>
    {[0, 1].map((item) => <View key={item} style={[s.orderCard, { minHeight: 154, justifyContent: 'center', gap: 15 }]}>
      <View style={{ flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between' }}><SkeletonBlock width="34%" height={26} /><SkeletonBlock width="23%" height={12} /></View>
      <SkeletonBlock width="48%" height={13} />
      <SkeletonBlock width="88%" height={11} />
      <SkeletonBlock width="72%" height={11} />
      <View style={{ flexDirection: 'row-reverse', gap: 9, marginTop: 2 }}><SkeletonBlock width="48%" height={42} style={{ alignSelf: 'auto', flex: 1 }} /><SkeletonBlock width="48%" height={42} style={{ alignSelf: 'auto', flex: 1 }} /></View>
    </View>)}
  </View>;
}

function flattenSections(children: ReactNode): ReactNode[] {
  return Children.toArray(children).flatMap<ReactNode>((child, index) => {
    if (typeof child === 'string') {
      const content = child.trim();
      return content ? [<Text key={`text-${index}`}>{content}</Text>] : [];
    }
    if (typeof child === 'number') return [<Text key={`number-${index}`}>{child}</Text>];
    if (isValidElement<{ children?: ReactNode }>(child) && child.type === Fragment) return flattenSections(child.props.children);
    return [child];
  });
}

// Entrance motion is kept short: content used to fade in over 0.68 s with up to 0.6 s of stagger per
// section (and nested sections stacked those delays), so a tab looked "still loading" for ~2 s.
// Now everything is fully visible within ~0.3 s, and nested sections don't animate twice.
const NestedEntranceContext = createContext(false);
let reduceMotion = false;
void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => { reduceMotion = enabled; }).catch(() => undefined);
function EntranceSection({ children, delay = 0, transitionKey = '' }: { children: ReactNode; delay?: number; transitionKey?: string }) {
  const nested = useContext(NestedEntranceContext);
  const [progress] = useState(() => new Animated.Value(nested || reduceMotion ? 1 : 0));
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [10, 0] });
  useEffect(() => {
    if (nested || reduceMotion) { progress.setValue(1); return; }
    progress.setValue(0);
    const animation = Animated.timing(progress, { toValue: 1, duration: 200, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [delay, nested, progress, transitionKey]);
  if (nested) return <>{children}</>;
  return <NestedEntranceContext.Provider value><Animated.View style={{ width: '100%', opacity: progress, transform: [{ translateY }] }}>{children}</Animated.View></NestedEntranceContext.Provider>;
}

function StaggeredSections({ children, transitionKey, animateSingle = false, instant = false }: { children: ReactNode; transitionKey: string; animateSingle?: boolean; instant?: boolean }) {
  const nested = useContext(NestedEntranceContext);
  const sections = flattenSections(children);
  if (instant || nested) return <NestedEntranceContext.Provider value>{sections}</NestedEntranceContext.Provider>;
  if (sections.length === 1 && !animateSingle) return <>{sections[0]}</>;
  return <>{sections.map((section, index) => <EntranceSection key={`${transitionKey}-${index}`} transitionKey={transitionKey} delay={Math.min(index * 30, 90)}>{section}</EntranceSection>)}</>;
}

// The bottom bar re-renders on its own: a tap lights the new tab at once, and the page behind it (heavy on
// older phones) is drawn right after as a transition, instead of the tap waiting for the whole page.
const CustomerFooter = memo(function CustomerFooter({ tab, previousTab, notificationCount, activeOrders, theme, navigate, shopTab = false, shopWaiting = 0, shopOpen = false, onOpenShop, onCloseShop }: { tab: string; previousTab: string | undefined; notificationCount: number; activeOrders: number; theme: string; navigate: (tab: string) => void; shopTab?: boolean; shopWaiting?: number; shopOpen?: boolean; onOpenShop?: () => void; onCloseShop?: () => void }) {
  const { colors: c, styles: s } = useMobileTheme();
  const [pending, setPending] = useState<{ from: string; to: string } | null>(null);
  const target = pending && pending.from === tab ? pending.to : null;
  const living = useLivingLook();
  return <>
      <View style={s.footer}>
        {[{ key: 'home', label: 'الرئيسية', symbol: 'house.fill' }, { key: 'stores', label: 'المتاجر', symbol: 'storefront.fill' }, { key: 'orders', label: 'طلباتي', symbol: 'list.bullet.rectangle' },
          // The owner of a shop that answers its own orders gets a fifth entry; it opens «طلبات المحل» over the screens.
          ...(shopTab ? [{ key: 'shop', label: 'طلبات المحل', symbol: 'cart.fill' }] : []),
          { key: 'profile', label: 'حسابي', symbol: 'person.crop.circle.fill' }].map(({ key, label, symbol }) => {
          const materialSymbol = (key === 'home' ? 'home' : key === 'stores' ? 'storefront' : key === 'orders' ? 'receipt_long' : key === 'shop' ? 'shopping_cart' : key === 'notifications' ? 'notifications' : 'person') as AndroidSymbol;
          const selected = shopOpen ? key === 'shop' : key === 'shop' ? false : target ? target === key : tab === key || (((tab === 'addresses' || tab === 'profile-edit') && key === 'profile'));
          return <Pressable key={key} accessibilityRole="button" accessibilityLabel={key === 'notifications' && notificationCount > 0 ? `${label}، ${notificationCount} غير مقروء` : label} accessibilityState={{ selected }} onPress={() => { if (key === 'shop') { onOpenShop?.(); return; } if (shopOpen) { onCloseShop?.(); if (key === tab) return; } setPending({ from: tab, to: key }); startTransition(() => navigate(key)); }} style={[s.footerButton, selected && !living && s.footerButtonActive]}>
            {living ? <TabPill selected={selected} color={String(StyleSheet.flatten(s.footerButtonActive).backgroundColor ?? c.primary)} /> : null}
            <View style={s.footerIconWrap}>{living ? <TabHop selected={selected}><View style={s.footerIcon}><SymbolView name={{ ios: symbol as SFSymbol, android: materialSymbol, web: materialSymbol }} tintColor={selected ? (theme === 'light' ? '#17210F' : c.background) : c.muted} size={21}/></View></TabHop> : <View style={s.footerIcon}><SymbolView name={{ ios: symbol as SFSymbol, android: materialSymbol, web: materialSymbol }} tintColor={selected ? (theme === 'light' ? '#17210F' : c.background) : c.muted} size={21}/></View>}{key === 'notifications' && notificationCount > 0 ? <View style={s.navigationNotificationBadge}><Text style={s.navigationNotificationBadgeText}>{notificationCount > 99 ? '99+' : notificationCount}</Text></View> : null}{key === 'shop' && shopWaiting > 0 ? <View style={s.navigationNotificationBadge}><Text style={s.navigationNotificationBadgeText}>{shopWaiting > 99 ? '99+' : shopWaiting}</Text></View> : null}{key === 'orders' && activeOrders > 0 ? <View style={[s.navigationNotificationBadge, { backgroundColor: '#B7FF30', borderColor: theme === 'light' ? '#FFFFFF' : '#0B1411' }]}><Text style={[s.navigationNotificationBadgeText, { color: '#0B1411' }]}>{activeOrders}</Text></View> : null}</View>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[s.footerItem, selected && s.footerActive]}>{label}</Text>
          </Pressable>;
        })}
      </View>
  </>;
});

const DELIVERY_CITIES: { name: string; off?: boolean }[] = [{ name: 'كناكر' }, { name: 'سعسع' }, { name: 'الكسوة', off: true }, { name: 'الهبارية' }, { name: 'الدناجة' }, { name: 'مزرعة النافور' }];

/**
 * The address form. With `multi` (databases that keep several addresses per customer) it edits the address
 * passed in, or adds a new one with `addNew`; otherwise it edits the customer's single address as before.
 */
function AddressBook({ userId, onBack, backLabel, onAddressSaved, initialAddress = null, returnOnSave = false, multi = false, addNew = false, seedPhone = '', canDelete = false, onAddressDeleted }: { userId: string; onBack: () => void; backLabel: string; onAddressSaved: (address: Address, replacedId: string | null) => void; initialAddress?: SavedAddress | null; returnOnSave?: boolean; multi?: boolean; addNew?: boolean; seedPhone?: string; canDelete?: boolean; onAddressDeleted?: (deletedId: string, nextId: string | null) => void }) {
  const { colors: c, styles: s } = useMobileTheme();
  const online = useInternetAvailable();
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [manualCity, setManualCity] = useState(initialAddress?.city ?? '');
  // The town list opens as a sheet from the bottom.
  const [cityMenu, setCityMenu] = useState(false);
  const openCityMenu = () => { Keyboard.dismiss(); setCityMenu(true); };
  const [manualNeighborhood, setManualNeighborhood] = useState(initialAddress?.neighborhood ?? '');
  const [label, setLabel] = useState(initialAddress?.label ?? '');
  const [landmark, setLandmark] = useState(initialAddress?.landmark ?? '');
  const [contactPhone, setContactPhone] = useState(initialAddress?.contact_phone ?? seedPhone);
  const [editingAddress, setEditingAddress] = useState<Address | null>(null);
  const editingAddressRef = useRef<Address | null>(null);
  const [busy, setBusy] = useState(false);
  const [addressLoadingState, setAddressLoadingState] = useState(true);
  // With the address already known on this device the form opens filled in at once (no skeleton);
  // saving waits for the full row from the server so no field is overwritten with a blank.
  const [provisional, setProvisional] = useState(!!initialAddress);
  const provisionalRef = useRef(!!initialAddress);
  const addressLoading = online && addressLoadingState && !provisional && !addNew;
  const [, setMessage] = useToastMessage();
  const fieldsDirty = useRef(false);
  // Signed in with a mobile number: a new address starts with that number (it can still be changed).
  useEffect(() => {
    if (initialAddress || seedPhone || !supabase) return;
    let live = true;
    void supabase.auth.getSession().then(({ data }) => {
      const phone = loginPhoneLabel(data.session?.user.phone);
      if (live && phone && !fieldsDirty.current && !editingAddressRef.current) setContactPhone((current) => current || phone);
    }).catch(() => {});
    return () => { live = false; };
  }, [initialAddress, seedPhone]);

  const fillAddress = useCallback((address: Address) => {
    editingAddressRef.current = address;
    setEditingAddress(address);
    setManualCity(address.city); setManualNeighborhood(address.neighborhood); setLabel(address.label);
    setLandmark(address.landmark ?? ''); setContactPhone(address.contact_phone);
  }, []);
  const typed = (setter: (value: string) => void) => (value: string) => { fieldsDirty.current = true; setter(value); };

  const refresh = useCallback(async () => {
    if (!supabase || !online) return;
    let query = supabase.from('addresses').select('id,user_id,zone_id,label,governorate,city,neighborhood,street,building,floor,landmark,notes,contact_phone,is_default,latitude,longitude,created_at,updated_at').eq('user_id', userId);
    if (multi) query = query.is('archived_at', null);
    const { data: addressRows, error: addressError } = await query.order('is_default', { ascending: false }).order('updated_at', { ascending: false }).limit(20);
    setAddressLoadingState(false);
    if (addressError) { setMessage(provisionalRef.current ? 'ما قدرنا نحدّث عنوانك من السيرفر. الحفظ بيرجع يشتغل لما يتحسن الاتصال.' : 'ما قدرنا نحمّل عنوانك. أعد فتح الصفحة وجرب مرة ثانية.'); return; }
    const rows: Address[] = addressRows ?? [];
    setAddresses(rows);
    if (provisionalRef.current) {
      provisionalRef.current = false; setProvisional(false);
      const full = rows.find((row) => row.id === initialAddress?.id) ?? rows[0];
      if (full) {
        // Keep what the person already typed; only the row being edited comes from the server.
        if (fieldsDirty.current) { editingAddressRef.current = full; setEditingAddress(full); }
        else fillAddress(full);
      }
      return;
    }
    if (!editingAddressRef.current && rows.length && !addNew) fillAddress(rows[0]);
  }, [online, userId, fillAddress, setMessage, initialAddress?.id, multi, addNew]);
  // Refresh synchronizes this form with Supabase; updates follow the completed request.
  useEffect(() => { void refresh(); }, [refresh]);

  const save = async () => {
    if (!supabase || !online) { setMessage('حفظ العنوان يحتاج اتصالاً بالإنترنت.'); return; }
    if (provisionalRef.current) { setMessage('عم نحمّل عنوانك من السيرفر. جرّب الحفظ بعد لحظة.'); void refresh(); return; }
    const governorateValue = 'ريف دمشق';
    const cityValue = manualCity.trim();
    const neighborhoodValue = manualNeighborhood.trim();
    if (!governorateValue || governorateValue.length < 2 || !cityValue || cityValue.length < 2 || !neighborhoodValue) { setMessage('اكتب المحافظة أو المنطقة والمدينة والحارة.'); return; }
    if (label.trim().length < 1 || contactPhone.replace(/\D/g, '').length < 9) { setMessage('كمّل اسم العنوان، ورقم التواصل إلزامي (9 أرقام على الأقل).'); return; }
    setBusy(true); setMessage('');
    const values = {
      user_id: userId, zone_id: null, label: label.trim(), governorate: governorateValue,
      city: cityValue, neighborhood: neighborhoodValue, street: editingAddress?.street ?? null,
      landmark: landmark.trim() || null, building: editingAddress?.building ?? null, floor: editingAddress?.floor ?? null,
      contact_phone: contactPhone.trim(), is_default: editingAddress?.is_default ?? addresses.length === 0,
    };
    let savedAddress: Address | null = null;
    let saveError = '';
    // One request on databases that have save_customer_address; the older step-by-step path otherwise.
    const { data: rpcAddress, error: rpcError } = await supabase.rpc('save_customer_address', {
      p_address_id: editingAddress?.id ?? null, p_label: values.label, p_city: cityValue, p_neighborhood: neighborhoodValue,
      p_landmark: values.landmark, p_contact_phone: values.contact_phone, p_governorate: governorateValue,
    });
    const rpcMissing = !!rpcError && (rpcError.code === 'PGRST202' || isSchemaError(rpcError));
    if (rpcError && !rpcMissing) {
      setBusy(false);
      setMessage(rpcError.message.includes('Damascus and Rif Dimashq') ? 'التوصيل متاح حالياً بدمشق وريف دمشق فقط.'
        : rpcError.message.includes('Too many addresses') ? `وصلت للحد: ${MAX_ADDRESSES} عناوين. احذف عنوان لتضيف غيرو.`
        : isNetworkError(rpcError) ? 'الاتصال ضعيف وما وصلنا رد. افتح الصفحة من جديد وتأكد إذا انحفظ العنوان قبل ما تعيد.'
        : 'ما انحفظ العنوان. تأكد من المعلومات وجرب مرة ثانية.');
      return;
    }
    if (rpcAddress && !rpcMissing) savedAddress = rpcAddress;
    else if (editingAddress) {
      const { count, error: linkedOrdersError } = await supabase.from('orders').select('id', { count: 'exact', head: true }).eq('address_id', editingAddress.id);
      if (linkedOrdersError) { setBusy(false); setMessage('ما قدرنا نتحقق من الطلبات السابقة. ما غيّرنا العنوان، جرّب مرة ثانية.'); return; }
      if (count) {
        const { error: archiveError } = await supabase.from('addresses').update({ is_default: false }).eq('id', editingAddress.id).eq('user_id', userId);
        if (archiveError) saveError = archiveError.message;
        else {
          const { data, error } = await supabase.from('addresses').insert({ ...values, is_default: true }).select('*').single();
          if (error || !data) {
            await supabase.from('addresses').update({ is_default: editingAddress.is_default }).eq('id', editingAddress.id).eq('user_id', userId);
            saveError = error?.message ?? 'تعذر إنشاء نسخة العنوان الجديدة.';
          } else savedAddress = data;
        }
      } else {
        const { data, error } = await supabase.from('addresses').update(values).eq('id', editingAddress.id).eq('user_id', userId).select('*').single();
        if (error || !data) saveError = error?.message ?? 'ما لقينا العنوان الحالي.';
        else savedAddress = data;
      }
    } else {
      const { data, error } = await supabase.from('addresses').insert(values).select('*').single();
      if (error || !data) saveError = error?.message ?? 'ما قدرنا نضيف العنوان.';
      else savedAddress = data;
    }
    setBusy(false);
    if (saveError || !savedAddress) { setMessage(saveError.includes('Damascus and Rif Dimashq') ? 'التوصيل متاح حالياً بدمشق وريف دمشق فقط.' : 'ما انحفظ العنوان. تأكد من المعلومات والاتصال وجرب مرة ثانية.'); return; }
    const addedAddress = !editingAddress;
    fillAddress(savedAddress);
    setAddresses((current) => [savedAddress!, ...current.filter((address) => address.id !== editingAddress?.id && address.id !== savedAddress!.id)]);
    onAddressSaved(savedAddress, editingAddress?.id ?? null);
    setMessage(addedAddress ? 'انحفظ عنوان التوصيل.' : 'انحفظ تعديل عنوان التوصيل.');
    if (addedAddress || returnOnSave) onBack();
  };
  const remove = async () => {
    const target = editingAddress;
    if (!supabase || !target || busy) return;
    if (!online) { setMessage('حذف العنوان يحتاج اتصالاً بالإنترنت.'); return; }
    if (!await confirmDialog('حذف العنوان', `بدك تحذف «${target.label}»؟ طلباتك السابقة ما بتتأثر.`, 'حذف', { danger: true })) return;
    setBusy(true);
    const { data: nextId, error } = await supabase.rpc('delete_customer_address', { p_address_id: target.id });
    setBusy(false);
    if (error) {
      setMessage(error.message.includes('Last address') ? 'هاد آخر عنوان عندك، ما بينحذف.'
        : isNetworkError(error) ? 'الاتصال ضعيف وما وصلنا رد. افتح الصفحة من جديد وتأكد إذا انحذف العنوان.'
        : 'ما انحذف العنوان. جرّب مرة ثانية.');
      return;
    }
    onAddressDeleted?.(target.id, typeof nextId === 'string' ? nextId : null);
    setMessage(`انحذف «${target.label}».`);
    onBack();
  };

  if (addressLoading) return <View style={s.addressPage} accessibilityRole="progressbar" accessibilityLabel="تحميل العنوان">
    <SkeletonBlock width="46%" height={14} />
    <SkeletonBlock width="52%" height={28} style={{ marginTop: 10 }} />
    <SkeletonBlock width="86%" height={12} style={{ marginTop: 10, marginBottom: 14 }} />
    <View style={[s.profileCard, { gap: 13 }]}>{[0, 1, 2, 3, 4, 5].map((item) => <View key={item} style={{ gap: 7 }}><SkeletonBlock width="25%" height={11} /><SkeletonBlock width="100%" height={48} style={{ alignSelf: 'auto', borderRadius: 12 }} /></View>)}</View>
  </View>;

  return <View style={s.addressPage}>
    <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:8}}><Text style={[s.pageTitle,{flex:1}]}>{editingAddress || provisional ? 'تعديل العنوان' : multi ? 'إضافة عنوان' : 'إضافة عنوان التوصيل'}</Text><Pressable onPress={onBack} style={[s.backNavigation,{alignSelf:'auto',marginBottom:0,marginLeft:12}]} accessibilityRole="button" accessibilityLabel={backLabel}><Text style={s.backNavigationText}>رجوع</Text></Pressable></View>
    <Text style={s.pageDescription}>{multi ? 'رقم التواصل إلزامي حتى يقدر السائق يتصل فيك.' : 'عنوان واحد لكل طلباتك. رقم التواصل إلزامي حتى يقدر السائق يتصل فيك.'}</Text>
    <View style={s.profileCard}>
      <Text style={s.label}>المحافظة</Text><View style={s.zoneList}><View style={[s.zoneOption,s.zoneSelected]}><Text style={[s.zoneName,s.zoneNameSelected]}>ريف دمشق</Text></View></View>
      <Text style={s.label}>المدينة أو البلدة</Text>
      <Pressable onPress={openCityMenu} accessibilityRole="button" accessibilityLabel={manualCity ? `المدينة أو البلدة: ${manualCity}` : 'اختار المدينة أو البلدة'} accessibilityState={{ expanded: cityMenu }} style={[s.cityField, cityMenu && { borderColor: c.primary }]}>
        <Text numberOfLines={1} style={{ flex: 1, color: manualCity ? c.text : c.muted, fontSize: 14, textAlign: 'right', writingDirection: 'rtl' }}>{manualCity || 'اختار المدينة أو البلدة'}</Text>
        <View style={{ width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: c.raised }}><SymbolView name={{ ios: cityMenu ? 'chevron.up' : 'chevron.down', android: cityMenu ? 'keyboard_arrow_up' : 'keyboard_arrow_down', web: cityMenu ? 'keyboard_arrow_up' : 'keyboard_arrow_down' }} tintColor={c.text} size={20} /></View>
      </Pressable>
      <TownSheet visible={cityMenu} palette={c} light={c.background === lightPalette.background} towns={DELIVERY_CITIES} selected={manualCity} onPick={(name) => { setManualCity(name); setCityMenu(false); }} onClose={() => setCityMenu(false)} />
      <Text style={s.label}>الحارة</Text><TextInput value={manualNeighborhood} onChangeText={typed(setManualNeighborhood)} maxLength={100} placeholder="مثلاً: الحارة الغربية" placeholderTextColor="#839188" style={[s.field,{textAlign:'right',writingDirection:'rtl'}]} accessibilityLabel="الحارة"/>
      <Text style={s.label}>اسم العنوان</Text><TextInput value={label} onChangeText={typed(setLabel)} maxLength={60} placeholder="بيت أبو مالك الجاهوش، الشغل..." placeholderTextColor="#839188" style={[s.field,{textAlign:'right',writingDirection:'rtl'}]} accessibilityLabel="اسم العنوان"/>
      <Text style={s.label}>مكان معروف قريب <Text style={s.optional}>اختياري</Text></Text><TextInput value={landmark} onChangeText={typed(setLandmark)} maxLength={160} placeholder="مقابل الجامع، جنب الصيدلية..." placeholderTextColor="#839188" style={[s.field,{textAlign:'right',writingDirection:'rtl'}]} accessibilityLabel="مكان معروف قريب"/>
      <Text style={s.label}>رقم اتصال أو واتساب <Text style={{ color: c.danger, fontSize: 12 }}>إلزامي</Text></Text><TextInput value={contactPhone} onChangeText={(value) => typed(setContactPhone)(asciiDigits(value))} maxLength={24} keyboardType="phone-pad" placeholder="09xx xxx xxx" placeholderTextColor="#839188" style={[s.field,{textAlign:'right',writingDirection:'ltr'}]} accessibilityLabel="رقم اتصال أو واتساب"/>
      <Pressable disabled={busy || addressLoading} onPress={() => void save()} style={[s.saveAddress,(busy || addressLoading)&&s.disabled]} accessibilityRole="button"><Text style={s.saveAddressText}>{addressLoading?'عم نحمّل عنوانك…':busy?'عم نحفظ…':editingAddress || provisional?'حفظ التعديلات':'حفظ العنوان'}</Text></Pressable>
      {multi && canDelete && editingAddress && !provisional ? <Pressable disabled={busy} onPress={() => void remove()} accessibilityRole="button" style={[{ minHeight: 48, marginTop: 10, borderRadius: 13, borderWidth: 1, borderColor: c.danger, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }, busy && s.disabled]}><SymbolView name={{ ios: 'trash', android: 'delete', web: 'delete' }} tintColor={c.danger} size={18} /><Text style={{ color: c.danger, fontWeight: '800', fontSize: 14 }}>حذف هالعنوان</Text></Pressable> : null}
    </View>
  </View>;
}

const pushProblemText: Record<string, string> = {
  'permission-denied': 'الإشعارات مو مفعّلة على هالموبايل، فما رح توصلك العروض والتنبيهات والتطبيق مسكّر. فعّلها من إعدادات الموبايل.',
  'development-build-required': 'الإشعارات ما بتشتغل ضمن تطبيق Expo Go. استخدم النسخة المثبّتة من التطبيق.',
  'missing-project-id': 'التطبيق ناقصه إعداد الإشعارات. أبلغ الدعم.',
  unsupported: 'هالجهاز أو المتصفح ما بيدعم الإشعارات.',
  error: 'ما قدرنا نفعّل الإشعارات هلأ. تأكد من النت واضغط «إعادة المحاولة».',
};
const webPushText = {
  ask: 'الإشعارات مو مفعّلة على هالجهاز، فما رح يوصلك شي والتطبيق مسكّر. اكبس «تفعيل الإشعارات» ووافق لما يسألك.',
  denied: 'الإشعارات مرفوضة لهالتطبيق. اسمح فيها من إعدادات الجهاز ← الإشعارات ← لَبّيك، وارجع افتح التطبيق.',
  unsupported: 'الإشعارات بتشتغل بس لما يكون التطبيق مضاف للشاشة الرئيسية ومفتوح من أيقونتو. عالآيفون: سفاري ← مشاركة ← «إضافة إلى الشاشة الرئيسية».',
};
const pushFailureText: Record<PushFailureStage, string> = {
  'notifications-module': 'التطبيق ما قدر يحمّل وحدة إشعارات Android.',
  'android-channel': 'Android ما قدر يجهّز قناة الإشعارات.',
  'permission-check': 'ما قدر التطبيق يقرأ إذن الإشعارات من إعدادات الهاتف.',
  'fcm-token': 'الهاتف ما قدر يجيب رمز Firebase. افحص Google Play services وإعدادات Firebase بالبناء.',
  'supabase-registration': 'تم إنشاء رمز الهاتف، لكن ما قدرنا نسجّله بالخادم.',
  'local-storage': 'التسجيل بالخادم نجح، لكن تعذّر حفظ رمز الهاتف محليًا.',
};
/** Shows whether notifications work on this phone and explains how to fix a problem. */
function usePushStatus(userId: string) {
  const [status, setStatus] = useState<PushRegistrationResult['status'] | 'checking'>(() => peekPushStatus(userId) ?? 'checking');
  const [failureStage, setFailureStage] = useState<PushFailureStage | null>(() => peekPushFailureStage(userId));
  useEffect(() => {
    let active = true;
    const unsubscribe = subscribePushStatus(userId, (next, failure) => { if (active) { setStatus(next); setFailureStage(failure ?? null); } });
    void checkPushStatus(userId).then((next) => { if (active) { setStatus(next); setFailureStage(peekPushFailureStage(userId)); } });
    return () => { active = false; unsubscribe(); };
  }, [userId]);
  const retry = async () => {
    setStatus('checking'); setFailureStage(null);
    // On the web the question has to open straight from the tap, before anything else is awaited.
    if (Platform.OS === 'web' && webNotificationPermission() === 'default') { try { await Notification.requestPermission(); } catch { /* answered as refused below */ } }
    const next = await checkPushStatus(userId, true);
    setStatus(next); setFailureStage(peekPushFailureStage(userId));
  };
  return { status, failureStage, retry };
}
function PushStatusCard({ userId, hiddenOnAndroid }: { userId: string; /** the customer's account on Android has no card: a failed registration is retried in the background instead */ hiddenOnAndroid?: boolean }) {
  const { colors: c } = useMobileTheme();
  const { status, failureStage, retry } = usePushStatus(userId);
  const ok = status === 'enabled';
  if (hiddenOnAndroid && Platform.OS === 'android') return null;
  const web = Platform.OS === 'web';
  const webPermission = web ? webNotificationPermission() : null;
  const webProblem = !web || ok || status === 'error' ? null : webPermission === 'unsupported' ? webPushText.unsupported : webPermission === 'denied' ? webPushText.denied : webPushText.ask;
  const btn = { minHeight: 46, borderRadius: 14, borderWidth: 1, borderColor: c.border, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 } as const;
  return <View style={{ backgroundColor: c.surface, borderColor: ok ? c.border : '#C98A2B', borderWidth: 1, borderRadius: 18, padding: 14, gap: 10 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Text style={{ color: c.text, fontSize: 15, fontWeight: '900', textAlign: 'right' }}>الإشعارات</Text>
      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: status === 'checking' ? c.muted : ok ? '#52D5A0' : '#F0CC83' }} />
    </View>
    <Text style={{ color: ok ? c.muted : '#F0CC83', fontSize: 13, lineHeight: 21, textAlign: 'right' }}>{status === 'checking' ? 'عم نتأكد…' : ok ? 'الإشعارات شغّالة على هالموبايل. العروض والتنبيهات بتوصلك حتى لو التطبيق مسكّر.' : (webProblem ?? pushProblemText[status] ?? pushProblemText.error)}</Text>
    {status === 'error' && failureStage && !web ? <Text style={{ color: c.muted, fontSize: 12, lineHeight: 19, textAlign: 'right' }}>{pushFailureText[failureStage]}</Text> : null}
    {status === 'permission-denied' && !web ? <Pressable onPress={() => void Linking.openSettings()} accessibilityRole="button" style={btn}><Text style={{ color: c.primary, fontSize: 14, fontWeight: '800' }}>فتح إعدادات الموبايل</Text></Pressable> : null}
    {!ok && status !== 'checking' && !(web && webPermission === 'unsupported') ? <Pressable onPress={() => void retry()} accessibilityRole="button" style={[btn, web && webPermission === 'default' ? { backgroundColor: c.primary, borderColor: c.primary } : null]}><Text style={{ color: web && webPermission === 'default' ? c.background : c.text, fontSize: 14, fontWeight: '800' }}>{web && webPermission === 'default' ? 'تفعيل الإشعارات' : 'إعادة المحاولة'}</Text></Pressable> : null}
  </View>;
}
/** A short warning on the driver's home screen only when notifications are not working. */
function PushWarning({ userId, onOpen }: { userId: string; onOpen: () => void }) {
  const { status } = usePushStatus(userId);
  if (status === 'checking' || status === 'enabled') return null;
  return <Pressable onPress={onOpen} accessibilityRole="button" style={{ marginTop: 10, backgroundColor: 'rgba(240,204,131,0.12)', borderColor: '#C98A2B', borderWidth: 1, borderRadius: 14, padding: 12, flexDirection: 'row-reverse', alignItems: 'center', gap: 8 }}>
    <Text style={{ flex: 1, color: '#F0CC83', fontSize: 12.5, fontWeight: '800', lineHeight: 20, textAlign: 'right' }}>الإشعارات مو شغّالة على موبايلك، فما رح توصلك العروض والتطبيق مسكّر. اضغط لتصلّحها.</Text>
  </Pressable>;
}

class NotificationBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) return <Pressable onPress={() => this.setState({ failed: false })} accessibilityRole="button" style={{ margin: 16, padding: 18, borderRadius: 18, borderWidth: 1, borderColor: '#745C2C', backgroundColor: '#3A2D18', alignItems: 'center', gap: 6 }}><Text style={{ color: '#FFE2A0', fontSize: 15, fontWeight: '900' }}>صار خطأ بعرض التنبيهات</Text><Text style={{ color: '#F0CC83', fontSize: 13 }}>اضغط هون لإعادة المحاولة</Text></Pressable>;
    return this.props.children;
  }
}

const notificationKind = (title: string) => /عرض|توصيل جديد/.test(title) ? 'offer' : /تسوية|عمولة|رصيد|محفظة/.test(title) ? 'money' : 'update';
const notificationIcons = { offer: { ios: 'bolt.fill', android: 'bolt', web: 'bolt' }, money: { ios: 'banknote.fill', android: 'payments', web: 'payments' }, update: { ios: 'cube.fill', android: 'deployed_code', web: 'deployed_code' } } as const;
const notificationKindLabels = { offer: 'عرض توصيل', money: 'تسوية', update: 'تحديث على الطلب' } as const;
const notificationFilters = [{ key: 'all', label: 'الكل' }, { key: 'unread', label: 'غير مقروءة' }] as const;
const notificationTimeFormatter = new Intl.DateTimeFormat('ar-SY', { hour: 'numeric', minute: '2-digit' });
const notificationDateFormatter = new Intl.DateTimeFormat('ar-SY', { day: 'numeric', month: 'long' });
function formatNotificationTime(iso: string) {
  const date = new Date(iso); const now = new Date();
  const dayStart = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((dayStart(now) - dayStart(date)) / 86400000);
  const time = notificationTimeFormatter.format(date);
  return (days <= 0 ? 'اليوم' : days === 1 ? 'أمس' : notificationDateFormatter.format(date)) + ' · ' + time;
}

function NotificationInbox({ userId, refreshKey = 0, onOpenOrder, standalone = false, active = true, onUnreadCountChange }: { userId: string; active?: boolean; refreshKey?: number; onOpenOrder?: (orderId: string, eventType?: string) => void; standalone?: boolean; onUnreadCountChange?: (count: number) => void }) {
  const { colors: c, styles: s } = useMobileTheme();
  const network = useNetworkState();
  const online = useInternetAvailable();
  type Notification = Pick<Database['public']['Tables']['notifications']['Row'],'id'|'title'|'body'|'created_at'|'read_at'|'order_id'> & { event_type?: string }
  const [items,setItems]=useState<Notification[]>([]); const [message,setMessage]=useToastMessage(); const [loadingState,setLoadingState]=useState(true); const [expanded,setExpanded]=useState(standalone); const [loadingMore,setLoadingMore]=useState(false); const [hasMore,setHasMore]=useState(false); const [unreadCount,setUnreadCount]=useState(0)
  const [filter,setFilter]=useState<'all'|'unread'>('all'); const [sheet,setSheet]=useState<Notification|null>(null); const [markingAllRead,setMarkingAllRead]=useState(false); const openOrderRef=useRef(onOpenOrder)
  useEffect(()=>{openOrderRef.current=onOpenOrder},[onOpenOrder])
  useEffect(()=>{
    let subscription:{remove:()=>void}|undefined
    if(Platform.OS!=='web')void import('expo-notifications').then(Notifications=>{
        const handleResponse=(response:NotificationResponse)=>{
          const orderId=response.notification.request.content.data?.orderId
          const eventType=response.notification.request.content.data?.eventType
          if(typeof orderId==='string')openOrderRef.current?.(orderId,typeof eventType==='string'?eventType:undefined)
        }
        const lastResponse=Notifications.getLastNotificationResponse()
        if(lastResponse)handleResponse(lastResponse)
        subscription=Notifications.addNotificationResponseReceivedListener(handleResponse)
      }).catch(()=>undefined)
    // Refresh the push token quietly a little after start-up, and at most once a day.
    const pushTimer=setTimeout(()=>{void hasRegisteredPushToken(userId).then(registered=>{
      if(registered&&Platform.OS!=='web')void refreshPushRegistrationIfDue(userId)
    })},10000)
    return()=>{clearTimeout(pushTimer);subscription?.remove()}
  },[userId])
  const networkResolved=typeof network.isConnected==='boolean';
  const loading=loadingState&&(online||!networkResolved);
  const countFromBootDone=useRef(false)
  const [loadFailed,setLoadFailed]=useState(false)
  const refresh=useCallback(async()=>{
    if(!supabase || !online)return
    const pageSize=standalone?20:12
    const client=supabase
    const countQuery=()=>client.from('notifications').select('id',{count:'exact',head:true}).is('read_at',null).then(({count,error})=>({count,error:!!error}))
    // The very first load takes the unread count from the request the app already made at open.
    const shared=countFromBootDone.current?null:sharedAppBoot(userId)
    countFromBootDone.current=true
    const [{data,error},{count:unread,error:countError}]=await Promise.all([
      client.from('notifications').select('id,title,body,created_at,read_at,order_id,event_type').order('created_at',{ascending:false}).order('id',{ascending:false}).limit(pageSize),
      shared?shared.then((boot)=>boot.ok?{count:boot.boot.unread,error:false}:countQuery()):countQuery(),
    ])
    setLoadFailed(!!error)
    if(error)setMessage('ما قدرنا نحمّل التنبيهات.')
    else {setItems(data??[]);setHasMore((data??[]).length===pageSize);setMessage('');void AsyncStorage.setItem(`labbayk-notifications-${userId}`,JSON.stringify({items:data??[],unread:countError?null:unread??0})).catch(()=>{})}
    if(!countError)setUnreadCount(unread??0)
    setLoadingState(false)
  },[online,setMessage,standalone,userId]);
  const refreshRef = useRef(refresh);
  useEffect(() => { refreshRef.current = refresh; }, [refresh]);
  // A list that failed to load asks again by itself.
  useRetryWhile(online && loadFailed, () => { void refreshRef.current(); });
  const [offerEnded, setOfferEnded] = useState(false);
  // Never keep a native modal open while this tab is hidden.
  useEffect(() => { if (!active) setSheet(null); }, [active]);
  const hasItemsRef = useRef(false);
  useEffect(() => { hasItemsRef.current = items.length > 0; }, [items]);
  // For offer notifications, check whether the offer can still be accepted.
  useEffect(() => {
    if (!sheet?.order_id || notificationKind(sheet.title) !== 'offer' || !supabase) { setOfferEnded(false); return; }
    let active = true;
    void supabase.from('order_offers').select('id').eq('order_id', sheet.order_id).eq('driver_id', userId).eq('status', 'pending').gt('expires_at', new Date().toISOString()).limit(1).then(({ data, error }) => { if (active && !error) setOfferEnded(!data?.length); });
    return () => { active = false; };
  }, [sheet, userId]);
  // Show the last known list instantly, then refresh quietly in the background.
  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(`labbayk-notifications-${userId}`).then((raw) => {
      if (!active || !raw) return;
      try {
        const cached = JSON.parse(raw) as { items?: Notification[]; unread?: number | null };
        if (Array.isArray(cached.items) && cached.items.length) {
          setItems((current) => current.length ? current : cached.items ?? []);
          if (typeof cached.unread === 'number') setUnreadCount((current) => current || cached.unread || 0);
          setLoadingState(false);
        }
      } catch { /* ignore a corrupt cache */ }
    }).catch(() => undefined);
    return () => { active = false; };
  }, [standalone, userId]);
  useEffect(() => { if (refreshKey > 0) void refreshRef.current(); }, [refreshKey]);
  useEffect(() => {
    if (online && !hasItemsRef.current) setLoadingState(true);
    void refreshRef.current();
    if (!supabase || !online) return;
    // Unique per subscription so route switches or reconnects cannot reuse a channel during asynchronous removal.
    // "Mark all read" updates many rows at once; their events collapse into a single reload.
    const scheduler = createRefreshScheduler(() => refreshRef.current(), 400);
    const channel = supabase.channel(`user-notifications-${userId}-${newRequestKey()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${userId}` }, () => scheduler.schedule())
      .subscribe();
    return () => { scheduler.cancel(); void supabase?.removeChannel(channel); };
  }, [online, userId]);
  const markRead=async(id:number)=>{
    if(!supabase)return
    const {error}=await supabase.rpc('mark_notification_read',{p_notification_id:id})
    if(error){setMessage('ما قدرنا نحدّث حالة التنبيه.');return}
    setItems(current=>current.map(item=>item.id===id?{...item,read_at:new Date().toISOString()}:item));setUnreadCount(current=>Math.max(0,current-1))
  }
  const markAllRead=async()=>{
    if(!supabase||!online||markingAllRead||unreadCount===0)return
    setMarkingAllRead(true);setMessage('')
    const {error}=await supabase.rpc('mark_all_notifications_read')
    if(error)setMessage('ما قدرنا نحدّث حالة التنبيهات. حاول مرة ثانية.')
    else {const readAt=new Date().toISOString();setItems(current=>current.map(item=>item.read_at?item:{...item,read_at:readAt}));setUnreadCount(0);setMessage('تم تحديد كل التنبيهات كمقروءة.')}
    setMarkingAllRead(false)
  }
  useEffect(()=>{onUnreadCountChange?.(unreadCount)},[onUnreadCountChange,unreadCount])
  const loadMore=async()=>{
    if(!supabase||!online||loadingMore||!hasMore)return
    const last=items[items.length-1]
    if(!last)return
    setLoadingMore(true)
    // After the last one shown, not by position: new alerts arriving at the top no longer shift the page.
    const {data,error}=await supabase.from('notifications').select('id,title,body,created_at,read_at,order_id,event_type').or(`created_at.lt."${last.created_at}",and(created_at.eq."${last.created_at}",id.lt.${last.id})`).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(20)
    if(error)setMessage('ما قدرنا نحمّل التنبيهات الأقدم.')
    else {const more=data??[];setItems(current=>{const seen=new Set(current.map(item=>item.id));return [...current,...more.filter(item=>!seen.has(item.id))]});setHasMore((data??[]).length===20)}
    setLoadingMore(false)
  }
  // Scrolling near the end of the inbox loads the next 20 (the button stays for short pages).
  useOnScrollEnd(()=>{void loadMore()},standalone&&active&&hasMore&&!loadingMore&&!loading&&online)
  return <View style={[s.notificationCard,standalone&&s.notificationCardStandalone]}>
    {standalone&&<View style={[s.nChips,{flexDirection:'row',flexWrap:'nowrap',alignItems:'center',gap:8}]}>
      <View style={{flex:1,minWidth:0,flexDirection:'row',gap:4,padding:4,borderRadius:18,borderWidth:1,borderColor:c.border,backgroundColor:c.raised}}>
        {notificationFilters.map(f=>{const count=f.key==='all'?items.length:items.filter(i=>!i.read_at).length;const on=filter===f.key;return <Pressable key={f.key} onPress={()=>setFilter(f.key)} accessibilityRole="button" accessibilityState={{selected:on}} style={{flex:1,minWidth:0,minHeight:42,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:5,paddingHorizontal:4,borderRadius:14,backgroundColor:on?'#B7FF30':'transparent'}}><Text numberOfLines={1} style={{color:on?'#0B1411':c.muted,fontSize:12,fontWeight:'800'}}>{f.label}</Text>{!loading&&<View style={{minWidth:21,height:21,paddingHorizontal:4,alignItems:'center',justifyContent:'center',borderRadius:11,backgroundColor:on?'rgba(11,20,17,0.12)':c.surface}}><Text style={{color:on?'#0B1411':c.muted,fontSize:10,fontWeight:'900'}}>{count}</Text></View>}</Pressable>})}
      </View>
      {unreadCount>0&&<Pressable onPress={()=>void markAllRead()} disabled={markingAllRead||!online} accessibilityRole="button" accessibilityLabel="تحديد كل التنبيهات كمقروءة" style={[s.nChip,s.nChipAction,{minHeight:46,paddingHorizontal:10,borderRadius:15,flexShrink:0},(markingAllRead||!online)&&{opacity:0.6}]}><SymbolView name={{ios:'checkmark.circle.fill',android:'mark_email_read',web:'mark_email_read'}} tintColor={c.primary} size={16}/><Text style={s.nChipActionText}>{markingAllRead?'لحظة…':'قراءة الكل'}</Text></Pressable>}
    </View>}
    {!standalone&&<View style={s.notificationHeader}>
      <Pressable disabled={standalone} onPress={()=>setExpanded(value=>!value)} accessibilityRole={standalone?'summary':'button'} accessibilityState={{expanded}} style={[s.notificationSummary,standalone&&s.notificationSummaryStandalone]}>
        <View style={s.notificationIcon}><SymbolView name={{ios:unreadCount?'bell.badge.fill':'bell.fill',android:unreadCount?'notifications_active':'notifications',web:unreadCount?'notifications_active':'notifications'}} tintColor={c.primary} size={19}/></View>
        <View style={s.notificationCopy}>
          <Text style={s.notificationTitle}>{standalone?'تنبيهات السائق':'التنبيهات'}</Text>
          <Text style={s.notificationSubtitle}>{loading?'عم نحمّل آخر التحديثات':unreadCount?`عندك ${unreadCount} تنبيه غير مقروء`:'ما في تنبيهات جديدة'}</Text>
        </View>
        <View style={s.notificationCount}>{loading ? <SkeletonBlock width={15} height={14} style={{ alignSelf: 'auto' }} /> : <Text style={s.notificationCountText}>{unreadCount}</Text>}</View>
        {!standalone&&<View style={s.notificationExpandIcon}><SymbolView name={{ios:expanded?'chevron.up':'chevron.down',android:expanded?'expand_less':'expand_more',web:expanded?'expand_less':'expand_more'}} tintColor={c.muted} size={18}/></View>}
      </Pressable>
    </View>}
    {false?<Pressable onPress={()=>void markAllRead()} disabled={markingAllRead||!online} accessibilityRole="button" style={[s.notificationMarkAll,s.notificationMarkAllStandalone,(markingAllRead||!online)&&{opacity:0.6}]}><SymbolView name={{ios:'checkmark.circle.fill',android:'mark_email_read',web:'mark_email_read'}} tintColor="#17210F" size={18}/><Text style={[s.notificationMarkAllText,s.notificationMarkAllStandaloneText]}>{markingAllRead?'عم نحدّث التنبيهات…':'تحديد الكل كمقروء'}</Text></Pressable>:null}
    {(expanded||standalone) && <View style={[s.notificationList,standalone&&s.notificationListStandalone]}>
      {standalone&&!loading&&items.length>0&&!items.some(i=>filter==='all'||!i.read_at)&&<Text style={s.notificationEmpty}>كل تنبيهاتك مقروءة.</Text>}
      {loading?<NotificationsSkeleton standalone={standalone}/>:items.length?(standalone?items.filter(i=>filter==='all'||!i.read_at):items).map(item=>standalone?<Pressable key={item.id} onPress={()=>{setSheet(item);if(!item.read_at)void markRead(item.id)}} accessibilityRole="button" accessibilityLabel={item.title+', '+item.body+(item.read_at?'، مقروء':'، جديد')} style={[s.nCard,!item.read_at?s.nCardUnread:s.nCardRead]}>
        {!item.read_at&&<View style={s.nAccent}/>}
        <View style={s.nTop}>
          <View style={[s.nTile,!item.read_at&&s.nTileUnread]}><SymbolView name={notificationIcons[notificationKind(item.title)]} tintColor={c.primary} size={24}/></View>
          <View style={s.nMain}>
            <View style={s.nTitleRow}><Text style={s.nTitle}>{item.title}</Text>{item.read_at?<Text style={s.nReadLabel}>مقروء</Text>:<View style={s.nNewBadge}><View style={s.nNewDot}/><Text style={s.nNewText}>جديد</Text></View>}</View>
            <Text style={s.nBody}>{item.body}</Text>
          </View>
        </View>
        <View style={s.nDivider}/>
        <View style={s.nFooter}>
          {item.order_id?<View style={s.nOrderChip}><Text style={s.nOrderLabel}>طلب</Text><Text style={s.nOrderCode}>{'#'+item.order_id.slice(0,8)}</Text></View>:<View/>}
          <View style={s.nDateRow}><SymbolView name={{ios:'chevron.left',android:'chevron_left',web:'chevron_left'}} tintColor={c.muted} size={14}/><Text style={s.nDate}>{formatNotificationTime(item.created_at)}</Text></View>
        </View>
      </Pressable>:<Pressable key={item.id} onPress={()=>{if(!item.read_at)void markRead(item.id);if(item.order_id)openOrderRef.current?.(item.order_id,item.event_type)}} accessibilityRole="button" accessibilityLabel={item.title+', '+item.body+(item.read_at?'، مقروء':'، جديد')} style={[s.notificationItem,standalone&&s.notificationItemStandalone,standalone&&!item.read_at&&s.notificationItemUnread,standalone&&!!item.read_at&&s.notifItemReadStandalone,!standalone&&item.read_at&&s.notificationItemRead]}>
        {standalone?<View style={[s.notifTile,!item.read_at&&s.notifTileUnread]}><SymbolView name={notificationIcons[notificationKind(item.title)]} tintColor={item.read_at?c.muted:'#0B1411'} size={20}/></View>:<View style={[s.notificationDot,item.read_at&&s.notificationDotRead]}/>}
        <View style={[s.notificationItemCopy,standalone&&s.notificationItemCopyStandalone]}>
          <View style={s.notificationItemHeading}><Text style={[s.notificationItemTitle,standalone&&s.notificationItemTitleStandalone]}>{item.title}</Text>{!item.read_at&&!standalone&&<View style={s.notificationUnreadPill}><Text style={s.notificationUnreadPillText}>جديد</Text></View>}</View>
          <Text style={[s.notificationItemBody,standalone&&s.notificationItemBodyStandalone]}>{item.body}</Text>
          {standalone?<View style={s.notifMetaRow}><Text style={s.notifTime}>{formatNotificationTime(item.created_at)}</Text>{item.order_id?<View style={s.notifOrderChip}><Text style={s.notifOrderChipLabel}>طلب</Text><Text style={s.notifOrderChipCode}>{'#'+item.order_id.slice(0,6)}</Text></View>:null}</View>:<Text style={[s.notificationItemMeta,standalone&&s.notificationItemMetaStandalone]}>{item.order_id?'طلب #'+item.order_id.slice(0,8)+' · ':''}{shortDateTimeFormatter.format(new Date(item.created_at))}</Text>}
        </View>
      </Pressable>):!online?<Text style={s.notificationEmpty}>اتصل بالإنترنت حتى نحمّل التنبيهات.</Text>:message?<Text style={s.notificationEmpty}>ما قدرنا نحمّل التنبيهات. جرّب تحديث الصفحة.</Text>:<Text style={s.notificationEmpty}>ما في تنبيهات جديدة.</Text>}
      {standalone&&hasMore&&<Pressable onPress={()=>void loadMore()} disabled={loadingMore||!online} style={s.notificationLoadMore} accessibilityRole="button"><Text style={s.notificationLoadMoreText}>{loadingMore?'عم نحمّل…':'تحميل تنبيهات أقدم'}</Text></Pressable>}
    </View>}
    {standalone&&!!sheet&&<Modal visible transparent animationType="slide" onRequestClose={()=>setSheet(null)}>
      <Pressable style={s.sheetBackdrop} onPress={()=>setSheet(null)} accessibilityLabel="إغلاق"><Pressable style={s.sheet} onPress={()=>{}}>
        {sheet&&<>
        <View style={s.sheetHandle}/>
        <View style={s.sheetHead}>
          <View style={[s.nTile,s.nTileUnread]}><SymbolView name={notificationIcons[notificationKind(sheet.title)]} tintColor={c.primary} size={24}/></View>
          <View style={{flex:1,minWidth:0}}><Text style={s.sheetKicker}>{notificationKindLabels[notificationKind(sheet.title)]}</Text><Text style={s.sheetTitle}>{sheet.title}</Text></View>
          <Pressable onPress={()=>setSheet(null)} style={s.sheetClose} accessibilityRole="button" accessibilityLabel="إغلاق"><SymbolView name={{ios:'xmark',android:'close',web:'close'}} tintColor={c.muted} size={16}/></Pressable>
        </View>
        <View style={s.sheetBox}>
          <Text style={s.sheetBody}>{sheet.body}</Text>
          <View style={s.nDivider}/>
          <View style={s.nFooter}>{sheet.order_id?<View style={s.nOrderChip}><Text style={s.nOrderLabel}>رقم الطلب:</Text><Text style={s.nOrderCode}>{'#'+sheet.order_id.slice(0,8)}</Text></View>:<View/>}<Text style={s.nDate}>{formatNotificationTime(sheet.created_at)}</Text></View>
        </View>
        {offerEnded&&notificationKind(sheet.title)==='offer'&&<Text style={{color:'#F0CC83',fontSize:13.5,fontWeight:'800',textAlign:'center',lineHeight:22}}>انتهت مهلة هذا العرض أو قبله سائق آخر.</Text>}
        {sheet.order_id&&!(offerEnded&&notificationKind(sheet.title)==='offer')&&<Pressable onPress={()=>{const id=sheet.order_id;const eventType=sheet.event_type;setSheet(null);if(id)setTimeout(()=>openOrderRef.current?.(id,eventType),450)}} style={s.sheetCta} accessibilityRole="button"><Text style={s.sheetCtaText}>فتح تفاصيل الطلب</Text><SymbolView name={{ios:'arrow.left',android:'arrow_back',web:'arrow_back'}} tintColor="#0B1411" size={18}/></Pressable>}
        </>}
      </Pressable></Pressable>
    </Modal>}
  </View>
}

const reportableStatuses = ['accepted','assigned','shopping','awaiting_approval','purchased','delivering','delivered','settled','disputed'];
// Driver card: the photos row only exists when the customer attached photos.
function DriverImagesRow({ orderId }: { orderId: string }) {
  const { colors: c } = useMobileTheme();
  const images = useOrderImages('order-images', orderId, true);
  const [open, setOpen] = useState(false);
  if (!images || images.length === 0) return null;
  return <View style={{ gap: 8 }}>
    <Pressable onPress={() => setOpen((current) => !current)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={{ minHeight: 46, flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 13, borderRadius: 15, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface }}><Text style={{ color: c.text, fontSize: 13.5, fontWeight: '800' }}>📷 صور الطلب</Text><Text style={{ color: c.primary, fontSize: 12.5, fontWeight: '900' }}>{open ? 'إخفاء ⌃' : 'عرض ⌄'}</Text></Pressable>
    {open ? <AdminImageStrip orderId={orderId} size={76} /> : null}
  </View>;
}

function SupportIssueForm({orderId,status,disabled=false,userId,compactLink=false}:{orderId:string;status:string;disabled?:boolean;userId?:string;compactLink?:boolean}) {
  const { styles: s } = useMobileTheme();
  const [mineDisputed,setMineDisputed]=useState<boolean|null>(null);
  const reportable = reportableStatuses.includes(status);
  // The report is private: only its author is told it is "their" report; the other side sees a neutral note.
  // Orders that cannot carry a report (new, searching, cancelled) no longer query anything: this ran once per card.
  useEffect(()=>{
    if(!supabase||!reportable)return
    let active=true
    void (async()=>{
      const me=userId ?? (await supabase!.auth.getSession()).data.session?.user.id
      const {data}=await supabase!.from('order_disputes').select('opened_by').eq('order_id',orderId).is('resolved_at',null).limit(1)
      if(active)setMineDisputed(!!me&&!!data?.some(row=>row.opened_by===me))
    })()
    return()=>{active=false}
  },[orderId,reportable,userId])
  const online = useInternetAvailable();
  const [expanded,setExpanded]=useState(false);const [reason,setReason]=useState('');const [details,setDetails]=useState('');const [busy,setBusy]=useState(false);const [message,setMessage]=useToastMessage();const [idempotencyKey]=useState(newRequestKey());const [submitted,setSubmitted]=useState(false)
  const submit=async()=>{
    if(!supabase)return
    if(disabled || !online){setMessage('إرسال البلاغ يحتاج اتصالاً مؤكداً بالخادم. تفاصيلك ما زالت على هالجهاز.');return}
    if(!reason||details.trim().length<5){setMessage('اختار نوع المشكلة واكتب تفاصيل أكثر.');return}
    if(!(await confirmAction('إرسال البلاغ؟','البلاغ بيوصل لإدارة لَبّيك فقط، والطلب بيكمل طريقه.','إرسال البلاغ')))return
    setBusy(true);setMessage('')
    const {error}=await supabase.rpc('open_order_dispute',{p_order_id:orderId,p_reason:reason,p_details:details.trim(),p_idempotency_key:idempotencyKey})
    setBusy(false)
    if(error){setMessage(error.message.includes('active')?'في بلاغ مفتوح على هالطلب. تواصل مع الدعم من التنبيهات.':'ما قدرنا نسجل البلاغ. أعد المحاولة بنفس التفاصيل.');return}
    setSubmitted(true);setMessage('وصل البلاغ لفريق لَبّيك. الطلب بيكمل طريقه وفريقنا بيتابعه.')
  }
  if(mineDisputed)return <Text accessibilityRole="status" style={s.offerExpiry}>بلاغك قيد مراجعة فريق الدعم. تابع التنبيهات للمستجدات.</Text>
  if(status==='disputed'){
    if(mineDisputed===null)return null
    return <Text accessibilityRole="status" style={s.offerExpiry}>الطلب متوقف مؤقتاً. فريق لَبّيك عم يتابعه وبيتواصل معك إذا لزم.</Text>
  }
  if(!['accepted','assigned','shopping','awaiting_approval','purchased','delivering','delivered','settled'].includes(status)) return null
  return <View style={{marginTop:compactLink?0:10}}>{submitted?<Text accessibilityRole="status" style={s.offerExpiry}>{message}</Text>:!expanded?compactLink?<View style={{flexDirection:'row',justifyContent:'flex-end'}}><Pressable onPress={()=>setExpanded(true)} accessibilityRole="button" accessibilityLabel="إبلاغ عن مشكلة بالطلب" style={{minHeight:44,flexDirection:'row',alignItems:'center',gap:6,paddingHorizontal:4}}><Text style={{color:'#D3AA9E',fontSize:12,fontWeight:'800',textDecorationLine:'underline'}}>إبلاغ عن مشكلة</Text><View style={{width:16,height:16,borderRadius:8,borderWidth:1,borderColor:'#D3AA9E',alignItems:'center',justifyContent:'center'}}><Text style={{color:'#D3AA9E',fontSize:10,fontWeight:'900'}}>!</Text></View></Pressable></View>:<Pressable onPress={()=>setExpanded(true)} accessibilityRole="button" style={{minHeight:46,borderRadius:14,borderWidth:1,borderStyle:'dashed',borderColor:'#6F8277',flexDirection:'row-reverse',alignItems:'center',justifyContent:'center',gap:8}}><Text style={{color:'#A9B9B0',fontSize:13,fontWeight:'800'}}>⚠️ إبلاغ عن مشكلة بالطلب</Text></Pressable>:<View style={s.dropoff}><Text style={s.dropoffTitle}>إرسال بلاغ للدعم</Text><Text style={{color:'#F0CC83',fontSize:12.5,lineHeight:20,textAlign:'right',marginTop:4}}>البلاغ بيوصل لإدارة لَبّيك فقط، والطلب بيكمل طريقه.</Text><View style={s.zoneList}>{['مشكلة بالمشتريات','تأخير أو مشكلة بالتوصيل','مبلغ أو تحصيل غير صحيح','مشكلة ثانية'].map(item=><Pressable key={item} onPress={()=>setReason(item)} accessibilityRole="button" accessibilityState={{selected:reason===item}} style={[s.zoneOption,reason===item&&s.zoneSelected]}><Text style={[s.zoneName,reason===item&&s.zoneNameSelected]}>{item}</Text></Pressable>)}</View><TextInput value={details} onChangeText={setDetails} multiline textAlignVertical="top" maxLength={2000} placeholder="اشرح المشكلة لفريق الدعم" placeholderTextColor="#839188" style={[s.field,{minHeight:85}]} accessibilityLabel="تفاصيل المشكلة"/><Pressable disabled={busy || !online || disabled} onPress={()=>void submit()} style={[s.acceptOffer,(busy || !online || disabled)&&s.disabled]} accessibilityRole="button"><Text style={s.acceptOfferText}>{busy?'عم نرسل البلاغ…':online && !disabled?'إرسال البلاغ':'بانتظار الاتصال'}</Text></Pressable><Pressable onPress={()=>{setExpanded(false);setMessage('')}} accessibilityRole="button" style={{minHeight:44,alignSelf:"flex-start",justifyContent:"center",paddingVertical:8}}><Text style={s.offerExpiry}>إغلاق</Text></Pressable>{message?<Text accessibilityRole="alert" style={s.formMessage}>{message}</Text>:null}</View>}</View>
}

function LiveOfferBadge({ expiresAt }: { expiresAt: string }) {
  const { styles: s } = useMobileTheme();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  const left = Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 1000));
  const text = left <= 0 ? 'انتهت المهلة' : left < 60 ? `${left} ثانية` : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} دقيقة`;
  return <View style={s.liveBadge}><Text style={s.liveBadgeText}>عرض جديد • {text}</Text></View>;
}

function OfferCountdown({ expiresAt }: { expiresAt: string }) {
  const { colors: c, styles: s } = useMobileTheme();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(id); }, []);
  const left = Math.max(0, new Date(expiresAt).getTime() - now);
  const minutes = Math.ceil(left / 60000);
  const ratio = Math.min(1, left / 600000);
  return <View style={s.offerTimerWrap} accessibilityRole="progressbar" accessibilityLabel={left ? `باقي ${minutes} دقيقة على انتهاء العرض` : 'انتهى العرض'}>
    <View style={s.offerTimerTrack}><View style={[s.offerTimerFill, { width: `${Math.round(ratio * 100)}%` }, ratio < 0.25 && { backgroundColor: c.danger }]}/></View>
    <Text style={s.offerTimerText}>{left ? `باقي ${minutes} دقيقة · ينتهي ${shortTimeFormatter.format(new Date(expiresAt))}` : 'انتهت مهلة العرض'}</Text>
  </View>;
}

function RadarRings({ active }: { active: boolean }) {
  const { colors: c } = useMobileTheme();
  const [rings] = useState(() => [new Animated.Value(0), new Animated.Value(0), new Animated.Value(0)]);
  useEffect(() => {
    if (!active) { rings.forEach((ring) => ring.setValue(0)); return; }
    const loops = rings.map((ring, index) => Animated.loop(Animated.sequence([
      Animated.delay(index * 1000),
      Animated.timing(ring, { toValue: 1, duration: 3000, easing: Easing.out(Easing.ease), useNativeDriver: true }),
      Animated.timing(ring, { toValue: 0, duration: 0, useNativeDriver: true }),
      Animated.delay((2 - index) * 1000),
    ])));
    loops.forEach((loop) => loop.start());
    return () => loops.forEach((loop) => loop.stop());
  }, [active, rings]);
  if (!active) return null;
  return <>{rings.map((ring, index) => <Animated.View key={index} pointerEvents="none" style={{ position: 'absolute', width: 150, height: 150, borderRadius: 75, borderWidth: 2, borderColor: c.primary, opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [0.7, 0] }), transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 2] }) }] }} />)}</>;
}

function AppShellSkeleton() {
  const { colors: c, styles: s } = useMobileTheme();
  return <SafeAreaView style={s.safe}>
    <View accessibilityRole="progressbar" accessibilityLabel="جاري التحميل" style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.border }}>
        <View style={skRow}>{sk(52, 52, { borderRadius: 14 })}<View style={{ gap: 7, alignItems: 'flex-end' }}>{sk(70, 15)}{sk(96, 11)}</View></View>
        <View style={{ alignItems: 'center', gap: 5 }}>{sk(42, 42, { borderRadius: 21 })}{sk(34, 9)}</View>
      </View>
      <View style={{ flex: 1, paddingHorizontal: 20 }}><DriverOperationsSkeleton screen="home" /></View>
      <View style={{ flexDirection: 'row-reverse', justifyContent: 'space-around', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 10, borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.surface }}>
        {[0, 1, 2, 3].map((item) => <View key={item} style={{ alignItems: 'center', gap: 6 }}>{sk(26, 26, { borderRadius: 8 })}{sk(44, 9)}</View>)}
      </View>
    </View>
  </SafeAreaView>;
}

function DriverOperationsSkeleton({ screen }: { screen: 'home' | 'orders' }) {
  const { colors: c } = useMobileTheme();
  if (screen === 'home') return <View accessibilityRole="progressbar" accessibilityLabel="تحميل الصفحة الرئيسية للسائق" style={{ gap: 14, marginTop: 10 }}>
    <View style={{ height: 290, alignItems: 'center', justifyContent: 'center' }}>{sk(150, 150, { borderRadius: 75 })}</View>
    <View style={{ alignItems: 'center', gap: 9 }}>{sk('46%', 20)}{sk('62%', 12)}</View>
    <View style={{ flexDirection: 'row-reverse', gap: 9 }}>{[0, 1, 2].map((item) => <SkeletonCard key={item} style={{ flex: 1, padding: 12, alignItems: 'center', gap: 8 }}>{sk(40, 26)}{sk('70%', 11)}</SkeletonCard>)}</View>
    <SkeletonCard style={{ gap: 12 }}>{sk('42%', 12, { alignSelf: 'flex-end' })}<View style={[skRow, { justifyContent: 'space-between' }]}>{sk('52%', 16)}{sk(90, 22)}</View>{sk('100%', 5)}{sk('100%', 46, { borderRadius: 15 })}</SkeletonCard>
  </View>;
  return <View accessibilityRole="progressbar" accessibilityLabel="تحميل الطلبات" style={{ gap: 12, marginTop: 8 }}>
    <View style={{ flexDirection: 'row-reverse', gap: 6, padding: 6, borderRadius: 22, borderWidth: 1, borderColor: c.border, backgroundColor: c.raised }}>{[0, 1].map((item) => <SkeletonBlock key={item} width="48%" height={54} style={{ alignSelf: 'auto', flex: 1, borderRadius: 17 }} />)}</View>
    <View style={[skRow, { justifyContent: 'space-between' }]}>{sk('36%', 20)}{sk(92, 36, { borderRadius: 18 })}</View>
    {[0, 1].map((item) => <SkeletonCard key={item} style={{ gap: 14 }}>
      <View style={[skRow, { justifyContent: 'space-between' }]}>{sk(84, 30, { borderRadius: 12 })}{sk(104, 38)}</View>
      <View style={{ gap: 9, alignItems: 'flex-end' }}>{sk('94%', 12)}{sk('72%', 12)}</View>
      <View style={{ gap: 9, alignItems: 'flex-end', paddingRight: 12 }}>{sk('46%', 12)}{sk('58%', 11)}</View>
      {sk('100%', 5)}
      <View style={{ flexDirection: 'row-reverse', gap: 9 }}><SkeletonBlock width="48%" height={50} style={{ alignSelf: 'auto', flex: 1.5, borderRadius: 15 }} /><SkeletonBlock width="48%" height={50} style={{ alignSelf: 'auto', flex: 1, borderRadius: 15 }} /></View>
    </SkeletonCard>)}
  </View>;
}

// Last successful driver sync per account (kept outside React so the refresh callback stays pure).
const driverLastSync = new Map<string, number>();
function DriverOperations({ userId, screen = 'orders', isActive = true, profileComplete = true, onCompleteProfile = () => {}, onOpenOrders = () => {}, onRegisterRefresh }: { onRegisterRefresh?: (refresh: (forceNetwork?: boolean) => Promise<void>) => void; isActive?: boolean; userId: string; screen?: 'home' | 'orders'; profileComplete?: boolean; onCompleteProfile?: () => void; onOpenOrders?: () => void }) {
  const { colors: c, styles: s } = useMobileTheme();
  const { height: windowHeight } = useWindowDimensions();
  const offerBodyHeight = Math.max(240, windowHeight - 470); // what the new-offer sheet has left for the order once its header, fee and buttons are counted
  const offerItemsHeight = Math.max(112, offerBodyHeight - 205); // and what the order's own text or items get, after the shop and the address
  const online = useInternetAvailable();
  const [profile, setProfile] = useState<{ is_online: boolean }>({ is_online: false });
  const [offers, setOffers] = useState<DriverOfferCard[]>([]);
  const [offerShops, setOfferShops] = useState<Record<string, string>>({});
  const showOfferToast = useAppToast();
  const seenOffers = useRef<Set<string> | null>(null);
  const forceNetworkRefresh = useRef(false);
  const [activeOrders, setActiveOrders] = useState<DriverActiveOrder[]>([]);
  const activeOrdersRef = useRef<DriverActiveOrder[]>([]);
  useEffect(() => { activeOrdersRef.current = activeOrders; }, [activeOrders]);
  const [deliveredReceipt, setDeliveredReceipt] = useState<ReceiptData | null>(null);
  const [cancelBuying, setCancelBuying] = useState<{ id: string; label: string } | null>(null);
  const [cancelBuyingError, setCancelBuyingError] = useState('');
  const [offersCount, setOffersCount] = useState(0);
  const [activeOrdersCount, setActiveOrdersCount] = useState(0);
  // A driver with an order in hand needs this screen as it is: a new app version waits until the order is done.
  useAppUpdateHold(`driver-order:${screen}`, activeOrders.length > 0 || activeOrdersCount > 0, 'soft');
  const [orderSection, setOrderSection] = useState<'offers' | 'active' | 'history'>('offers');
  const [history, setHistory] = useState<HistoryOrder[] | null>(null);
  const [historyCancelled, setHistoryCancelled] = useState<DriverCancelledOrder[]>([]);
  const [historyPeriod, setHistoryPeriod] = useState<HistoryPeriod>('today');
  const [historyVisible, setHistoryVisible] = useState(20);
  const [historyOpen, setHistoryOpen] = useState<string | null>(null);
  const [historyAddresses, setHistoryAddresses] = useState<Record<string, Pick<Address, 'label' | 'contact_phone' | 'neighborhood' | 'city' | 'street' | 'building' | 'landmark'>>>({});
  const [historyStores, setHistoryStores] = useState<Record<string, string>>({});
  const [historyExtra, setHistoryExtra] = useState<Record<string, { cash: number | null; note: string | null }>>({});
  // The history comes 30 orders at a time; the totals come from the server (driver_history_summary).
  const [historyMore, setHistoryMore] = useState(false);
  const [historyLoadingMore, setHistoryLoadingMore] = useState(false);
  const [historySummary, setHistorySummary] = useState<DriverHistorySummary | null>(null);
  const historyRequest = useRef(0);
  const [dismissedOfferId, setDismissedOfferId] = useState<string | null>(null);
  const support = useSupportContact();
  const [collectDrafts, setCollectDrafts] = useState<Record<string, string>>({});
  const [deliveryDraft, setDeliveryDraft] = useState<{ orderId: string; uri: string | null; mimeType: string } | null>(null);
  // Delivery needs no photo. Only a database without confirm_order_delivered (migration not applied yet) still asks for one.
  const [deliveryPhotoRequired, setDeliveryPhotoRequired] = useState(false);
  const [deliveryProblem, setDeliveryProblem] = useState('');
  // The proof photo starts uploading as soon as it is taken, while the driver types the amount.
  const [deliveryUpload, setDeliveryUpload] = useState<{ uri: string; status: 'uploading' | 'done' | 'error'; progress: number; attempt: number; path?: string } | null>(null);
  const deliveryUploadRun = useRef(0);
  const deliveryUploadPromise = useRef<Promise<string | null> | null>(null);
  const [deliveryNote, setDeliveryNote] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [refreshToastPending, setRefreshToastPending] = useState(false);
  const [operationsAreStale, setOperationsAreStale] = useState(false);
  const [ordersSyncedAt, setOrdersSyncedAt] = useState('');
  const [purchaseDrafts, setPurchaseDrafts] = useState<Record<string,string>>({});
  // Orders placed with a partner store: the store's own invoice total (entered by its owner) is what the driver pays.
  const [storeFacts, setStoreFacts] = useState<Record<string, { storeId: string | null; storeName: string | null; storeArea?: string | null; phone?: string | null }>>({});
  const [shopsKnown, setShopsKnown] = useState<ReadonlySet<string>>(() => new Set());
  // Orders (and waiting offers) of a shop whose owner accepted them: its price and its preparation time.
  const [storeFlow, setStoreFlow] = useState<Record<string, DriverStoreFlow>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [, setMessage] = useToastMessage();
  const rootInsets = useSafeAreaInsets();
  // A window (Modal) on Android may report no bottom inset: the confirm button keeps clear of the device buttons.
  const deliveryFooterRoom = 14 + (Platform.OS === 'android' ? Math.max(rootInsets.bottom, 48) : 0);
  const [loadedScreens, setLoadedScreens] = useState<{ home: boolean; orders: boolean }>({ home: false, orders: false });
  // The skeleton only shows the first time a screen loads (or on a manual refresh); switching tabs refreshes quietly.
  // A manual refresh keeps the current cards on screen (only the refresh control spins); the skeleton is for the first load.
  const pageLoading = !loadedScreens[screen];
  useEffect(() => {
    const ids = new Set(offers.map((offer) => offer.id));
    if (seenOffers.current && offers.some((offer) => !seenOffers.current?.has(offer.id))) showOfferToast('وصلك عرض توصيل جديد. افتح الرئيسية أو الطلبات.', 'info');
    seenOffers.current = ids;
  }, [offers, showOfferToast]);
  const channelTopic = useRef(`driver-orders-${userId}-${newRequestKey()}`);
  const refresh = useCallback(async () => {
    if (!supabase) { setOperationsAreStale(true); setLoadedScreens({ home: true, orders: true }); setLoading(false); return; }
    try {
    if (!online && !forceNetworkRefresh.current) {
      const cachedSnapshot = await loadDriverOrdersSnapshot(userId);
      if (cachedSnapshot) {
        // The cache has hidden values (zero amounts, no address), so it is shown only when offline.
        setOrdersSyncedAt(cachedSnapshot.syncedAt);
        setActiveOrders(cachedSnapshot.orders);
        setActiveOrdersCount(cachedSnapshot.orders.length);
      } else setActiveOrders([]);
      setOperationsAreStale(true); setLoading(false); return;
    }
    // One wave: profile, offers and assigned orders, with each order's address embedded in the
    // same request. This used to take four sequential round trips before a new offer could be accepted.
    const [driver, offerRows, assigned, shopRows, flowRows] = await Promise.all([
      supabase.from('driver_profiles').select('is_online').eq('user_id', userId).single(),
      supabase.from('order_offers').select('id,order_id,expires_at,order:orders(id,is_urgent,status,request_text,delivery_fee_minor,address_id,address:addresses(id,label,street,city,neighborhood,building,landmark))').eq('driver_id', userId).eq('status', 'pending').gt('expires_at', new Date().toISOString()).order('expires_at'),
      supabase.from('orders').select('id,is_urgent,status,accepted_at,request_text,delivery_fee_minor,purchase_amount_minor,purchase_approved_at,created_at,address_id,loyalty_discount_minor,address:addresses(id,label,street,city,neighborhood,contact_phone,building,landmark)').eq('driver_id', userId).neq('status', 'delivered').neq('status', 'settled').neq('status', 'cancelled').order('created_at', { ascending: false }),
      // The shop of every order and waiting offer, in the same wave (it also knows shops hidden meanwhile).
      // A failure, or a database from before this function, falls back to the older reads below.
      Promise.resolve(supabase.rpc('driver_order_shops')).then((result) => result, () => ({ data: null, error: true as const })),
      driverStoreFlowOff ? Promise.resolve(null) : Promise.resolve(supabase.rpc('driver_store_flow')).then((result) => result, () => null),
    ]);
    if (flowRows?.error && isSchemaError(flowRows.error)) driverStoreFlowOff = true;
    else if (flowRows && !flowRows.error) setStoreFlow(Object.fromEntries((flowRows.data ?? []).map((row) => [row.order_id, { status: row.store_status, prep: row.prep_minutes, price: row.price_minor, respondedAt: row.responded_at }])));
    if (driver.data) setProfile(driver.data);
    const shopByOrder = shopRows.error ? null : new Map((shopRows.data ?? []).map((row) => [row.order_id, row]));
    const known = new Set<string>();
    let shopsFailed = false;
    let currentOrders: DriverActiveOrder[] | null = null;
    if (!assigned.error) {
      currentOrders = (assigned.data ?? []).map((order) => ({ ...order, address: order.address ?? null }));
      setActiveOrders(currentOrders);
      setActiveOrdersCount(currentOrders.length);
      if (shopByOrder) {
        setStoreFacts(Object.fromEntries(currentOrders.flatMap((order) => { const row = shopByOrder.get(order.id); return row ? [[order.id, { storeId: row.store_id, storeName: row.name, storeArea: row.area, phone: row.phone }]] : []; })));
        for (const order of currentOrders) known.add(order.id);
      } else if (currentOrders.length) {
        // Which shop each order is bought from, and that shop's number (the number needs a newer database: without it there is just no call button).
        const [{ data: facts, error: factsError }, phoneResult] = await Promise.all([
          supabase.from('orders').select('id,store_id').in('id', currentOrders.map((order) => order.id)),
          Promise.resolve(supabase.rpc('driver_store_phones')).then((result) => result, () => ({ data: null, error: true as const })),
        ]);
        const storePhones: Record<string, string> = Object.fromEntries((phoneResult.error ? [] : phoneResult.data ?? []).map((row) => [row.order_id, row.phone]));
        if (factsError || !facts) shopsFailed = true; // what was known stays on screen; an order not known yet shows as «being checked»
        else {
          const storeIds = [...new Set(facts.flatMap((row) => row.store_id ? [row.store_id] : []))];
          const { data: stores } = storeIds.length ? await supabase.from('stores').select('id,name,area').in('id', storeIds) : { data: [] };
          const storeNames = Object.fromEntries((stores ?? []).map((row) => [row.id, row.name]));
          const storeAreas = Object.fromEntries((stores ?? []).map((row) => [row.id, row.area]));
          setStoreFacts(Object.fromEntries(facts.map((row) => [row.id, { storeId: row.store_id, storeName: row.store_id ? storeNames[row.store_id] ?? 'المحل' : null, storeArea: row.store_id ? storeAreas[row.store_id] ?? null : null, phone: row.store_id ? storePhones[row.id] ?? null : null }])));
          for (const order of currentOrders) known.add(order.id);
        }
      } else setStoreFacts({});
      void saveDriverOrdersSnapshot(userId, currentOrders).then((snapshot) => setOrdersSyncedAt(snapshot.syncedAt)).catch(() => {});
    }
    if (!offerRows.error) {
      const cards: DriverOfferCard[] = (offerRows.data ?? []).flatMap((offer) => offer.order ? [{ id: offer.id, expires_at: offer.expires_at, order: { ...offer.order, address: offer.order.address ?? null } }] : []);
      setOffers(cards);
      setOffersCount(cards.length);
      const offerOrderIds = cards.map((card) => card.order.id);
      if (shopByOrder) {
        setOfferShops(Object.fromEntries(cards.flatMap((card) => { const row = shopByOrder.get(card.order.id); return row ? [[card.order.id, row.area ? `${row.name} · ${row.area}` : row.name]] : []; })));
        for (const id of offerOrderIds) known.add(id);
      } else if (offerOrderIds.length) {
        const { data: shopRowsOld, error: shopError } = await supabase.from('orders').select('id,store_id').in('id', offerOrderIds).not('store_id', 'is', null);
        if (shopError) shopsFailed = true;
        else {
          const shopIds = [...new Set((shopRowsOld ?? []).flatMap((row) => row.store_id ? [row.store_id] : []))];
          const { data: shops } = shopIds.length ? await supabase.from('stores').select('id,name,area').in('id', shopIds) : { data: [] };
          const names = Object.fromEntries((shops ?? []).map((row) => [row.id, row.area ? `${row.name} · ${row.area}` : row.name]));
          setOfferShops(Object.fromEntries((shopRowsOld ?? []).map((row) => [row.id, names[row.store_id as string] ?? 'المحل'])));
          for (const id of offerOrderIds) known.add(id);
        }
      } else setOfferShops({});
    }
    // An order is drawn as «from the nearest shop» only once we know it is not a shop order.
    setShopsKnown((current) => shopsFailed ? new Set([...current, ...known]) : known);
    const syncFailed = !!driver.error || !!offerRows.error || !!assigned.error || shopsFailed;
    setOperationsAreStale(syncFailed);
    if (!syncFailed) { setMessage(''); driverLastSync.set(userId, Date.now()); }
    } catch {
      setOperationsAreStale(true);
    } finally {
      // Home and orders show the same data, so one load serves both screens.
      setLoadedScreens({ home: true, orders: true });
      setLoading(false);
    }
  }, [online, userId, setMessage]);
  // One scheduler: realtime bursts collapse into one reload, and a reload requested while another is
  // running waits for it instead of racing it (two overlapping reloads used to fight over the lists).
  const refreshRef = useRef(refresh);
  useEffect(() => { refreshRef.current = refresh; }, [refresh]);
  const schedulerRef = useRef<ReturnType<typeof createRefreshScheduler> | null>(null);
  useEffect(() => {
    const scheduler = createRefreshScheduler(() => refreshRef.current(), 300);
    schedulerRef.current = scheduler;
    return () => { scheduler.cancel(); if (schedulerRef.current === scheduler) schedulerRef.current = null; };
  }, []);
  const scheduleRefresh = useCallback(() => schedulerRef.current?.schedule(), []);
  const refreshNow = useCallback(() => schedulerRef.current?.now() ?? Promise.resolve(), []);
  // Orders or offers failed to load while the phone is online: ask again without waiting for a pull.
  useRetryWhile(online && operationsAreStale, scheduleRefresh);
  // Initial load and realtime refresh are server synchronization, not derived render state.
  useEffect(() => { void refreshNow(); }, [refreshNow]);
  // Switching between home and orders reuses loaded data; realtime keeps it current.
  // Only data older than 30 s is refreshed, quietly in the background.
  useEffect(() => { const last = driverLastSync.get(userId) ?? 0; if (last && Date.now() - last > 30 * 1000) scheduleRefresh(); }, [screen, userId, scheduleRefresh]);
  // Addresses and shop names for one page of history, merged into what is already loaded.
  // Both lookups run side by side (they used to run one after another).
  const loadHistoryDetails = useCallback(async (rows: HistoryOrder[]) => {
    if (!supabase || !rows.length) return;
    const addressIds = [...new Set(rows.flatMap((order) => order.address_id ? [order.address_id] : []))];
    await Promise.all([
      addressIds.length ? Promise.resolve(supabase.from('addresses').select('id,label,contact_phone,neighborhood,city,street,building,landmark').in('id', addressIds)).then(({ data: addressRows }) => {
        if (addressRows?.length) setHistoryAddresses((current) => ({ ...current, ...Object.fromEntries(addressRows.map((row) => [row.id, row])) }));
      }) : Promise.resolve(),
      // Which shop each delivered order came from (a failure here just leaves the shop line off).
      (async () => {
        const { data: storeRows } = await supabase!.from('orders').select('id,store_id').in('id', rows.map((row) => row.id)).not('store_id', 'is', null);
        const storeIds = [...new Set((storeRows ?? []).flatMap((row) => row.store_id ? [row.store_id] : []))];
        if (!storeIds.length) return;
        const { data: shops } = await supabase!.from('stores').select('id,name').in('id', storeIds);
        const names = Object.fromEntries((shops ?? []).map((row) => [row.id, row.name]));
        setHistoryStores((current) => ({ ...current, ...Object.fromEntries((storeRows ?? []).map((row) => [row.id, names[row.store_id as string] ?? 'المحل'])) }));
      })(),
    ]);
  }, []);
  const historyPage = useCallback((after: HistoryOrder | null) => {
    let query = supabase!.from('orders').select(DRIVER_HISTORY_COLUMNS).eq('driver_id', userId).in('status', ['delivered', 'settled']).not('delivered_at', 'is', null);
    // Keyset paging: orders delivered before the last one shown (the id breaks ties on the same time).
    if (after?.delivered_at) query = query.or(`delivered_at.lt."${after.delivered_at}",and(delivered_at.eq."${after.delivered_at}",id.lt.${after.id})`);
    return query.order('delivered_at', { ascending: false }).order('id', { ascending: false }).limit(DRIVER_HISTORY_PAGE + 1);
  }, [userId]);
  const loadHistory = useCallback(async () => {
    if (!supabase || (!online && !forceNetworkRefresh.current)) return;
    const request = ++historyRequest.current;
    const todayStart = historyCutoff('today');
    // Cancelled orders are detached from the driver, so they come from their own call (older databases just return nothing).
    const [{ data, error }, cancelledResult, summary] = await Promise.all([
      historyPage(null),
      supabase.rpc('get_driver_cancelled_orders'),
      driverSummaryMissing ? Promise.resolve(null) : supabase.rpc('driver_history_summary', { p_today_start: new Date(todayStart).toISOString(), p_week_start: new Date(historyCutoff('week')).toISOString() }),
    ]);
    if (request !== historyRequest.current) return;
    if (error) { setMessage('ما قدرنا نحمّل سجل طلباتك. جرّب مرة ثانية.'); return; }
    const rows = (data ?? []).slice(0, DRIVER_HISTORY_PAGE);
    setHistoryCancelled(cancelledResult.error ? [] : cancelledResult.data ?? []);
    setHistory(rows); setHistoryMore((data ?? []).length > DRIVER_HISTORY_PAGE);
    setHistoryExtra(Object.fromEntries(rows.map((row) => [row.id, { cash: row.cash_collected_minor, note: row.delivery_note }])));
    if (summary?.error && isSchemaError(summary.error)) driverSummaryMissing = true;
    const totals = summary && !summary.error ? summary.data?.[0] : undefined;
    // Before the summary migration the totals are added up from the loaded orders, as before.
    setHistorySummary(totals ? { todayStart, today: { count: Number(totals.today_count), fees: Number(totals.today_fees), cash: Number(totals.today_cash), cashCount: Number(totals.today_cash_count) }, week: { count: Number(totals.week_count), fees: Number(totals.week_fees), cash: Number(totals.week_cash), cashCount: Number(totals.week_cash_count) }, all: { count: Number(totals.all_count), fees: Number(totals.all_fees), cash: Number(totals.all_cash), cashCount: Number(totals.all_cash_count) } } : null);
    await loadHistoryDetails(rows);
  }, [online, setMessage, historyPage, loadHistoryDetails]);
  const loadMoreHistory = useCallback(async () => {
    const last = history?.[history.length - 1];
    if (!supabase || !last || historyLoadingMore || !historyMore) return;
    if (!online) { setMessage('تحميل الطلبات الأقدم يحتاج اتصالاً بالإنترنت.'); return; }
    const request = historyRequest.current;
    setHistoryLoadingMore(true);
    const { data, error } = await historyPage(last);
    setHistoryLoadingMore(false);
    if (request !== historyRequest.current) return;
    if (error) { setMessage('ما قدرنا نحمّل الطلبات الأقدم. جرّب مرة ثانية.'); return; }
    const rows = (data ?? []).slice(0, DRIVER_HISTORY_PAGE);
    setHistory((current) => { const seen = new Set((current ?? []).map((row) => row.id)); return [...(current ?? []), ...rows.filter((row) => !seen.has(row.id))]; });
    setHistoryMore((data ?? []).length > DRIVER_HISTORY_PAGE);
    setHistoryExtra((current) => ({ ...current, ...Object.fromEntries(rows.map((row) => [row.id, { cash: row.cash_collected_minor, note: row.delivery_note }])) }));
    await loadHistoryDetails(rows);
  }, [history, historyLoadingMore, historyMore, online, setMessage, historyPage, loadHistoryDetails]);
  // More rows for the chosen period: show the next 20 loaded ones, and fetch the next page from the
  // server once the loaded ones run low (only while that page can still hold orders of this period).
  const historyCutoffMs = historyCutoff(historyPeriod);
  const oldestLoaded = history?.length ? history[history.length - 1].delivered_at : null;
  const historyPeriodHasMore = historyMore && !!oldestLoaded && new Date(oldestLoaded).getTime() >= historyCutoffMs;
  const historyLoadedInPeriod = history ? history.filter((order) => order.delivered_at && new Date(order.delivered_at).getTime() >= historyCutoffMs).length + historyCancelled.length : 0;
  const showMoreHistory = useCallback(() => {
    setHistoryVisible((count) => count + 20);
    if (historyPeriodHasMore && historyLoadedInPeriod < historyVisible + 40) void loadMoreHistory();
  }, [historyPeriodHasMore, historyLoadedInPeriod, historyVisible, loadMoreHistory]);
  useOnScrollEnd(showMoreHistory, orderSection === 'history' && history !== null && !historyLoadingMore && (historyLoadedInPeriod > historyVisible || historyPeriodHasMore));
  useEffect(() => { if (orderSection === 'history' && history === null) void loadHistory(); }, [orderSection, history, loadHistory]);
  const manualRefresh = async () => {
    if (busy || refreshing) return;
    if (!online && !(await recheckBackend())) { setMessage('التحديث يحتاج اتصالاً بالإنترنت.'); return; }
    setRefreshing(true); setLoading(true);
    await refreshNow();
    if (orderSection === 'history') await loadHistory();
    setRefreshing(false); setRefreshToastPending(true);
  };
  // Lets the screen's pull-to-refresh gesture reload this data (history included when it's open).
  useEffect(() => {
    onRegisterRefresh?.(async (forceNetwork = false) => {
      forceNetworkRefresh.current = forceNetwork;
      try { await refreshNow(); if (orderSection === 'history') await loadHistory(); }
      finally { forceNetworkRefresh.current = false; }
    });
  }, [onRegisterRefresh, refreshNow, orderSection, loadHistory]);
  useEffect(() => {
    if (!refreshToastPending || loading || refreshing) return;
    setRefreshToastPending(false);
    setMessage(operationsAreStale ? 'ما قدرنا نحدّث الطلبات. جرّب مرة ثانية.' : 'تم تحديث الطلبات.');
  }, [refreshToastPending, loading, refreshing, operationsAreStale, setMessage]);
  useEffect(() => {
    if (!supabase || !online) return;
    let dropped = false;
    const channel = supabase.channel(channelTopic.current)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_offers', filter: `driver_id=eq.${userId}` }, scheduleRefresh)
      // Only this driver's orders; listening to every order event made each driver reload for all orders.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `driver_id=eq.${userId}` }, scheduleRefresh)
      // The orders table is not broadcast, so a change made by somebody else to an order in this driver's hands
      // (the customer or the administration cancelling it) reaches him only as his own notification.
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${userId}` }, (payload) => {
        // A cancelled order is about to disappear from his list: say so on screen.
        const row = (payload.new ?? {}) as { event_type?: string; order_id?: string | null; body?: string | null };
        const lost = row.event_type === 'customer_cancelled' || row.event_type === 'admin_cancelled' ? activeOrdersRef.current.find((order) => order.id === row.order_id) : undefined;
        if (lost) {
          const where = lost.address?.neighborhood || lost.address?.city || '';
          const bought = lost.purchase_amount_minor != null || lost.status === 'purchased' || lost.status === 'delivering';
          showOfferToast(`${row.event_type === 'admin_cancelled' ? 'الإدارة ألغت' : 'الزبون ألغى'} الطلب يلي بإيدك${where ? ` (${where})` : ''}. انشال من طلباتك.${bought ? ' إذا دفعت حق الأغراض، تواصل مع الإدارة.' : ''}`, 'warning');
        }
        // The administration moved an order between drivers: both read the same words as their notification.
        if ((row.event_type === 'order_transferred_away' || row.event_type === 'order_transferred_to_you') && typeof row.body === 'string' && row.body) showOfferToast(row.body, 'warning');
        scheduleRefresh();
      })
      .subscribe((status) => {
        // Events sent while the connection was down are lost: re-read once it is back.
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') dropped = true;
        else if (status === 'SUBSCRIBED' && dropped) { dropped = false; scheduleRefresh(); }
      });
    return () => { void supabase?.removeChannel(channel); };
  }, [online, scheduleRefresh, showOfferToast, userId]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && Date.now() - (driverLastSync.get(userId) ?? 0) > 30 * 1000) scheduleRefresh();
    });
    return () => subscription.remove();
  }, [scheduleRefresh, userId]);
  const patchOrder = (orderId: string, changes: Partial<DriverActiveOrder>) => setActiveOrders((current) => current.map((order) => order.id === orderId ? { ...order, ...changes } : order));
  const [pendingAction, setPendingAction] = useState('');
  const setAvailability = async (is_online: boolean) => {
    if (!profileComplete) { setMessage('أكمل ملفك الشخصي أولاً حتى تقدر تستقبل الطلبات.'); onCompleteProfile(); return; }
    if (!supabase || !online || operationsAreStale) { setMessage('هالإجراء يحتاج اتصالاً بالخادم. تأكد من الإنترنت وحدّث الصفحة.'); return; }
    setBusy(true); setMessage('');
    setProfile({ is_online }); // the switch moves at once; it flips back if the server refuses
    const { error } = await supabase.from('driver_profiles').update({ is_online }).eq('user_id', userId);
    setBusy(false);
    if (error) { setProfile({ is_online: !is_online }); setMessage('ما قدرنا نحدّث التوفر. حاول مرة ثانية.'); return; }
    setMessage(is_online ? 'تم تفعيل استقبال الطلبات. العروض الجديدة توصلك فوراً.' : 'تم إيقاف استقبال الطلبات.');
  };
  const accept = async (offerId: string) => {
    if (!supabase || !online || operationsAreStale) { setMessage('هالإجراء يحتاج اتصالاً بالخادم. تأكد من الإنترنت وحدّث الصفحة.'); return; }
    setBusy(true); setPendingAction(`accept-${offerId}`); setMessage('');
    const client = supabase;
    // Busy server or no answer: the call is sent again after a short wait.
    const { result, unsure } = await withRetry(() => client.rpc('accept_order_offer', { p_offer_id: offerId }));
    let error = result.error;
    const kind = failureKind(result);
    if (error && (unsure || kind !== 'other')) {
      // An attempt may have reached the server although its answer was lost (a repeat is then refused as
      // "unavailable"). Look at the order itself before telling the driver anything.
      const orderId = offers.find((offer) => offer.id === offerId)?.order.id;
      const mine = orderId ? await client.from('orders').select('id').eq('id', orderId).eq('driver_id', userId).maybeSingle() : null;
      if (mine?.data) error = null;
    }
    setBusy(false); setPendingAction('');
    if (error) {
      setMessage(error.message.includes('active order limit') ? 'بإيدك طلبين هلأ. خلّص واحد منهن وبعدها اقبل طلب جديد.'
        : kind === 'busy' ? 'الخدمة مضغوطة هلأ وما انقبل العرض بعد. العرض لسا موجود؛ اكبس قبول بعد لحظات.'
        : kind === 'offline' ? 'الاتصال ضعيف وما وصلنا رد. شوف طلباتك: إذا ما ظهر الطلب عندك، اكبس قبول مرة تانية.'
        : 'العرض انتهى أو قبله سائق تاني. حدّث القائمة.');
      void refreshNow(); return;
    }
    // Show the result immediately; the reload that brings the full order runs in the background.
    setOffers((current) => current.filter((offer) => offer.id !== offerId)); setOffersCount((count) => Math.max(0, count - 1));
    setMessage('تم قبول الطلب من السيرفر.'); void refreshNow();
  };
  const decline = async (offerId: string) => {
    if (!supabase || !online || operationsAreStale) { setMessage('هالإجراء يحتاج اتصالاً بالخادم. تأكد من الإنترنت وحدّث الصفحة.'); return; }
    setBusy(true); setPendingAction(`decline-${offerId}`); setMessage('');
    const { error } = await supabase.rpc('decline_order_offer', { p_offer_id: offerId });
    setBusy(false); setPendingAction('');
    if (error) { setMessage('انتهى العرض أو ما عاد متاح. حدّث القائمة.'); void refreshNow(); return; }
    setOffers((current) => current.filter((offer) => offer.id !== offerId)); setOffersCount((count) => Math.max(0, count - 1));
    setMessage('اعتذرت عن العرض.'); void refreshNow();
  };
  // A shop whose owner accepted the order: the driver types what he paid the shop, then one press says he took it.
  const collectFromStore = async (orderId: string) => {
    if (!supabase || !online || operationsAreStale) { setMessage('هالإجراء يحتاج اتصالاً بالخادم. تأكد من الإنترنت وحدّث الصفحة.'); return; }
    const storeName = storeFacts[orderId]?.storeName ?? 'المحل';
    const typed = (purchaseDrafts[orderId] ?? '').trim();
    const amount = typed ? minorFromField(typed) : null; // typed in pounds, kept in hundredths
    if (amount === null || !Number.isSafeInteger(amount)) { setMessage(`اكتب المبلغ اللي دفعته عند ${storeName} بالليرة الجديدة.`); return; }
    if (amount <= 0) { setMessage(`المبلغ ما بيصير صفر. اكتب اللي دفعته عند ${storeName}.`); return; }
    if (amount > 100000000) { setMessage('المبلغ أكبر من المسموح. تأكد من الرقم.'); return; }
    setBusy(true); setMessage('');
    const client = supabase;
    // Safe to send twice: a repeat answers the same without changing anything.
    let sent = await withRetry(() => client.rpc('driver_collect_store_order', { p_order_id: orderId, p_amount_minor: amount }));
    let price: number | null = amount;
    // A database from before this change takes no amount: the shop's own price is recorded, as it was.
    if (sent.result.error && isSchemaError(sent.result.error)) {
      sent = await withRetry(() => client.rpc('driver_collect_store_order', { p_order_id: orderId }));
      price = storeFlow[orderId]?.price ?? null;
    }
    setBusy(false);
    if (sent.result.error) {
      const kind = failureKind(sent.result);
      setMessage(kind === 'busy' || kind === 'offline' ? 'الاتصال ضعيف وما وصلنا رد. اكبس مرة تانية؛ إذا كان تسجّل ما رح يتكرر.' : 'ما قدرنا نأكّد الاستلام. حدّث حالة الطلب وجرّب مرة ثانية.');
      void refreshNow(); return;
    }
    patchOrder(orderId, { status: 'delivering', ...(price !== null ? { purchase_amount_minor: price } : {}) });
    setMessage('تسجّل استلامك ودفعك للمحل. وصّل الطلب للزبون.'); void refreshNow();
  };
  // While he is buying the customer cannot cancel alone: the customer calls, and the driver cancels here.
  const cancelWhileBuying = async (orderId: string, reason: string) => {
    if (!supabase || !online || operationsAreStale) { setCancelBuyingError('الإلغاء بدو اتصال. تأكد من النت وجرّب مرة ثانية.'); return; }
    setBusy(true); setCancelBuyingError('');
    const { error } = await supabase.rpc('driver_cancel_order', { p_order_id: orderId, p_reason: reason });
    setBusy(false);
    if (error && isNetworkError(error)) { setCancelBuyingError('الاتصال ضعيف وما وصلنا رد. اضغط تأكيد الإلغاء مرة ثانية؛ السبب اللي كتبته محفوظ.'); return; }
    setCancelBuying(null);
    // A retry after a lost answer can land here although the first try worked: the list is re-read either way.
    if (error) { setMessage('ما تأكدنا من الإلغاء. عم نحدّث طلباتك: إذا اختفى الطلب فهو انلغى، وإذا ضل موجود تواصل مع الإدارة.'); void refreshNow(); return; }
    setActiveOrders((current) => current.filter((order) => order.id !== orderId));
    setMessage('انلغى الطلب، وخبّرنا الزبون والإدارة.'); void refreshNow();
  };
  const startShopping = async (orderId: string) => {
    if (!supabase || !online || operationsAreStale) { setMessage('هالإجراء يحتاج اتصالاً بالخادم. تأكد من الإنترنت وحدّث الصفحة.'); return; }
    setBusy(true); setMessage('');
    const { error } = await supabase.rpc('start_order_shopping', { p_order_id: orderId });
    setBusy(false);
    if (error) { setMessage(storeFacts[orderId]?.storeId ? 'ما قدرنا نأكّد انطلاقك. حدّث حالة الطلب وحاول مرة ثانية.' : 'ما قدرنا نبدأ التسوق. حدّث حالة الطلب وحاول مرة ثانية.'); return; }
    patchOrder(orderId, { status: 'shopping' }); setMessage(storeFacts[orderId]?.storeId ? 'تم تأكيد انطلاقك للمحل.' : 'تم تأكيد بدء التسوق.'); void refreshNow();
  };
  const confirmPurchase = async (orderId: string) => {
    if (!supabase || !online || operationsAreStale) { setMessage('هالإجراء يحتاج اتصالاً بالخادم. تأكد من الإنترنت وحدّث الصفحة.'); return; }
    if (!shopsKnown.has(orderId)) { setMessage('عم نتحقق من مكان الشراء. حدّث القائمة بعد لحظة.'); return; }
    const existing = activeOrders.find((order) => order.id === orderId)?.purchase_amount_minor ?? null;
    const typed = purchaseDrafts[orderId];
    const fact = storeFacts[orderId]?.storeId ? storeFacts[orderId] : undefined;
    // What the field shows is what gets saved: untouched means the amount already recorded, emptied means nothing.
    const amount = typed === undefined ? existing : typed.trim() ? minorFromField(typed) : null;
    if (amount === null || !Number.isSafeInteger(amount) || amount < 0) { setMessage(fact ? `اكتب المبلغ اللي دفعته عند ${fact.storeName ?? 'المحل'} بالليرة الجديدة.` : 'أدخل قيمة المشتريات بالليرة الجديدة.'); return; }
    if (fact && amount === 0) { setMessage(`المبلغ ما بيصير صفر. اكتب اللي دفعته عند ${fact.storeName ?? 'المحل'}.`); return; }
    if (amount > 100000000) { setMessage('المبلغ أكبر من المسموح. تأكد من الرقم.'); return; }
    setBusy(true); setMessage('');
    // One call saves the amount and confirms the purchase together, so the amount confirmed is the one typed here.
    const client = supabase;
    // Safe to send twice (the server ignores a repeat with the same amount), so a busy server or a lost answer is retried.
    const purchase = await withRetry(() => client.rpc('complete_order_purchase', { p_order_id: orderId, p_purchase_amount_minor: amount }));
    let purchaseError = purchase.result.error;
    const purchaseKind = failureKind(purchase.result);
    if (purchaseError && (purchaseError.code === 'PGRST202' || /schema cache|Could not find the function/i.test(purchaseError.message))) {
      // A database that does not have the one-step call yet: the two older steps do the same work.
      purchaseError = null;
      if (amount !== existing) ({ error: purchaseError } = await supabase.rpc('record_order_purchase', { p_order_id: orderId, p_purchase_amount_minor: amount }));
      if (!purchaseError) ({ error: purchaseError } = fact?.storeId
        ? await supabase.rpc('store_mark_order_picked', { p_order_id: orderId })
        : await supabase.rpc('confirm_order_purchase', { p_order_id: orderId }));
    }
    setBusy(false);
    if (purchaseError) {
      setMessage(purchaseKind === 'busy' ? 'الخدمة مضغوطة هلأ وما تسجّل المبلغ بعد. اكبس مرة تانية بعد لحظات؛ المبلغ ما بيتسجّل مرتين.'
        : purchaseKind === 'offline' ? 'الاتصال ضعيف وما وصلنا رد. اكبس مرة تانية؛ إذا كان تسجّل ما رح يتكرر.'
        : 'ما قدرنا نسجل المشتريات. تأكد من حالة الطلب وجرّب مرة ثانية.');
      void refreshNow(); return;
    }
    patchOrder(orderId, { status: 'purchased', purchase_amount_minor: amount }); setMessage(fact?.storeId ? `تسجّل المبلغ واستلامك للطلب من ${fact.storeName ?? 'المحل'}. ابدأ التوصيل لما تكون جاهز.` : 'تم تأكيد الشراء. ابدأ التوصيل لما تكون جاهز.'); void refreshNow();
  };
  const startDelivery = async (orderId: string) => {
    if (!supabase || !online || operationsAreStale) { setMessage('هالإجراء يحتاج اتصالاً بالخادم. تأكد من الإنترنت وحدّث الصفحة.'); return; }
    setBusy(true); setMessage('');
    const { error } = await supabase.rpc('start_order_delivery', { p_order_id: orderId });
    setBusy(false);
    if (error) { setMessage('ما قدرنا نبدأ التوصيل. تأكد أن المشتريات مسجلة وموافق عليها.'); return; }
    patchOrder(orderId, { status: 'delivering' }); setMessage('بدأ التوصيل. عند التسليم سجّل المبلغ اللي استلمته من الزبون.'); void refreshNow();
  };
  const beginDeliveryUpload = (orderId: string, uri: string, mimeType: string): Promise<string | null> => {
    const run = ++deliveryUploadRun.current;
    const live = (update: Partial<NonNullable<typeof deliveryUpload>>) => { if (deliveryUploadRun.current === run) setDeliveryUpload((current) => current && current.uri === uri ? { ...current, ...update } : current); };
    setDeliveryUpload({ uri, status: 'uploading', progress: 0, attempt: 1 });
    const task = (async (): Promise<string | null> => {
      try {
        const body = await fetch(uri).then((response) => response.arrayBuffer());
        if (body.byteLength < 1024 || body.byteLength > 5 * 1024 * 1024) { live({ status: 'error' }); return null; }
        for (let attempt = 1; attempt <= 3; attempt += 1) {
          live({ status: 'uploading', progress: 0, attempt });
          const path = `${orderId}/${Date.now()}.jpg`;
          try {
            const { error } = await supabase!.storage.from('delivery-proofs').upload(path, body, { contentType: mimeType, cacheControl: '3600', upsert: false });
            if (error) throw error;
            const { data: uploaded, error: infoError } = await supabase!.storage.from('delivery-proofs').info(path);
            if (infoError || typeof uploaded?.size !== 'number' || uploaded.size < 1024) throw new Error('Uploaded delivery photo is invalid');
            forgetOrderImages('delivery-proofs', orderId);
            live({ status: 'done', progress: 1, path });
            return path;
          } catch {
            if (deliveryUploadRun.current !== run) return null;
            if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
          }
        }
      } catch { /* fall through to the error state */ }
      live({ status: 'error' });
      return null;
    })();
    deliveryUploadPromise.current = task;
    return task;
  };
  const closeDeliveryDraft = () => { deliveryUploadRun.current += 1; deliveryUploadPromise.current = null; setDeliveryUpload(null); setDeliveryDraft(null); setDeliveryProblem(''); };
  const fillDeliveryDraft = (orderId: string) => {
    const target = activeOrders.find((order) => order.id === orderId);
    setCollectDrafts((current) => ({ ...current, [orderId]: poundsField((target?.purchase_amount_minor ?? 0) + (target?.delivery_fee_minor ?? 0) - (target?.loyalty_discount_minor ?? 0)) }));
    setDeliveryNote('');
  };
  // «تسليم الطلب»: straight to the amount collected, no photo.
  const startDeliveryConfirm = (orderId: string) => {
    if (!supabase || !online || operationsAreStale) { setMessage('هالإجراء يحتاج اتصالاً بالخادم. تأكد من الإنترنت وحدّث الصفحة.'); return; }
    fillDeliveryDraft(orderId);
    setDeliveryUpload(null);
    setDeliveryDraft({ orderId, uri: null, mimeType: '' });
  };
  const startDeliveryPhoto = async (orderId: string) => {
    if (!supabase || !online || operationsAreStale) { setMessage('هالإجراء يحتاج اتصالاً بالخادم. تأكد من الإنترنت وحدّث الصفحة.'); return; }
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) { setMessage('نحتاج إذن الكاميرا حتى تصوّر تسليم الطلب. فعّله من إعدادات الجهاز.'); return; }
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.6, allowsEditing: false });
    if (result.canceled || !result.assets[0]) return;
    fillDeliveryDraft(orderId);
    // Proof of delivery does not need a large photo: a smaller one uploads quickly on a weak connection.
    const shrunk = await shrinkPhoto(result.assets[0], 1024, 0.6);
    const draft = { orderId, uri: shrunk?.uri ?? result.assets[0].uri, mimeType: shrunk?.mimeType ?? result.assets[0].mimeType ?? 'image/jpeg' };
    setDeliveryDraft(draft);
    if (online) void beginDeliveryUpload(draft.orderId, draft.uri, draft.mimeType);
  };
  const failDelivery = (text: string) => { setDeliveryProblem(text); setMessage(text); };
  const submitDelivery = async () => {
    if (!supabase || !deliveryDraft) return;
    if (!online || operationsAreStale) { failDelivery('هالإجراء يحتاج اتصالاً بالخادم. تأكد من الإنترنت وحدّث الصفحة.'); return; }
    const { orderId, uri, mimeType } = deliveryDraft;
    const typed = (collectDrafts[orderId] ?? '').trim();
    const collected = minorFromField(typed);
    // an empty field is not «zero»: the driver writes what he collected (0 for an order that cost the customer nothing)
    if (!typed || collected === null || collected < 0) { failDelivery('اكتب المبلغ اللي استلمته من الزبون بالليرة الجديدة.'); return; }
    setBusy(true); setMessage(''); setDeliveryProblem('');
    const finish = (path: string | null, note: string | null) => {
      const finished = activeOrders.find((order) => order.id === orderId);
      if (finished) setDeliveredReceipt({ storeName: storeFacts[finished.id]?.storeId ? storeFacts[finished.id].storeName ?? 'المحل' : undefined, id: finished.id, createdAt: finished.created_at, deliveredAt: new Date().toISOString(), deliveryProofPath: path, request: finished.request_text, address: finished.address ?? null, purchase: finished.purchase_amount_minor, fee: finished.delivery_fee_minor, feeDiscount: finished.loyalty_discount_minor, collected, note });
      setBusy(false); setPendingAction(''); closeDeliveryDraft(); setActiveOrders((current) => current.filter((order) => order.id !== orderId)); setActiveOrdersCount((count) => Math.max(0, count - 1)); setMessage(path ? 'تم تسليم الطلب وحُفظت صورة الإثبات.' : 'تم تسليم الطلب.'); void refreshNow();
    };
    if (!uri) {
      // No photo: the amount collected (and the note) is all the server needs.
      const note = deliveryNote.trim() || null;
      setPendingAction('delivery-confirm');
      const { error } = await Promise.resolve(supabase.rpc('confirm_order_delivered', { p_order_id: orderId, p_cash_collected_minor: collected, p_note: note })).then((result) => result, () => ({ error: { code: '', message: 'network' } }));
      if (error && /find the function|PGRST202/i.test(`${error.code ?? ''} ${error.message}`)) {
        // an older database: it still wants the photo
        setBusy(false); setPendingAction(''); closeDeliveryDraft(); setDeliveryPhotoRequired(true);
        setMessage('السيرفر لسا بيطلب صورة للتسليم. اكبس «تصوير التسليم» لتكمّل.');
        return;
      }
      if (error) { setBusy(false); setPendingAction(''); failDelivery('ما قدرنا نأكد التسليم. تأكد من الاتصال وجرّب مرة ثانية.'); return; }
      finish(null, note);
      return;
    }
    try {
      // Reuse the photo uploaded in the background; wait for it if it is still going, retry if it failed.
      let path: string | null = deliveryUpload?.uri === uri && deliveryUpload.status === 'done' ? deliveryUpload.path ?? null : null;
      if (!path) {
        setPendingAction('delivery-upload');
        path = deliveryUpload?.uri === uri && deliveryUpload.status === 'uploading' && deliveryUploadPromise.current ? await deliveryUploadPromise.current : null;
        if (!path) path = await beginDeliveryUpload(orderId, uri, mimeType);
      }
      if (!path) { setBusy(false); setPendingAction(''); failDelivery('ما قدرنا نرفع الصورة. تأكد من الإنترنت وجرّب مرة ثانية.'); return; }
      const missing = (error: { code?: string; message: string } | null) => !!error && /find the function|PGRST202/i.test(`${error.code ?? ''} ${error.message}`);
      const note = deliveryNote.trim() || null;
      setPendingAction('delivery-confirm');
      let { error } = await supabase.rpc('confirm_order_delivery_with_photo', { p_order_id: orderId, p_proof_path: path, p_cash_collected_minor: collected, p_note: note });
      if (missing(error)) ({ error } = await supabase.rpc('confirm_order_delivery_with_photo', { p_order_id: orderId, p_proof_path: path, p_cash_collected_minor: collected }));
      if (missing(error)) ({ error } = await supabase.rpc('confirm_order_delivery_with_photo', { p_order_id: orderId, p_proof_path: path }));
      if (error) throw error;
      finish(path, note);
    } catch {
      setBusy(false); setPendingAction(''); failDelivery('ما قدرنا نأكد التسليم. تأكد من الاتصال وجرّب مرة ثانية.');
    }
  };
  const renderHistory = () => {
    if (history === null && !online) return <View style={s.noOffers}><Text style={s.noOffersTitle}>السجل يحتاج اتصالاً</Text><Text style={s.noOffersCopy}>اتصل بالإنترنت حتى نحمّل طلباتك المنتهية.</Text></View>;
    if (history === null) return <View accessibilityRole="progressbar" accessibilityLabel="تحميل السجل" style={{ gap: 10, marginTop: 6 }}>{[0, 1, 2].map((item) => <SkeletonCard key={item} style={[skRow, { padding: 11 }]}>{sk(58, 58, { borderRadius: 14 })}<View style={skCol}>{sk('70%', 14)}{sk('50%', 11)}{sk('60%', 11)}</View>{sk(56, 20)}</SkeletonCard>)}</View>;
    const cutoff = historyCutoff(historyPeriod);
    const rows = history.filter((order) => order.delivered_at && new Date(order.delivered_at).getTime() >= cutoff);
    // Server totals cover every order, not only the pages loaded so far (they are dropped after midnight).
    const serverTotals = historySummary && historySummary.todayStart === historyCutoff('today') ? historySummary[historyPeriod] : null;
    const knownCash = rows.filter((order) => historyExtra[order.id]?.cash != null);
    const totalCount = serverTotals?.count ?? rows.length;
    const fees = serverTotals?.fees ?? rows.reduce((sum, order) => sum + order.delivery_fee_minor, 0);
    const cashCount = serverTotals?.cashCount ?? knownCash.length;
    const cashTotal = serverTotals?.cash ?? knownCash.reduce((sum, order) => sum + (historyExtra[order.id]?.cash ?? 0), 0);
    // While older pages are not loaded yet, cancelled orders older than the last loaded order wait
    // for them (otherwise they would show up at the end, out of date order).
    const loadedFrom = historyMore && oldestLoaded ? new Date(oldestLoaded).getTime() : 0;
    const entries = [...rows.map((order) => ({ order, cancelled: null as DriverCancelledOrder | null, at: order.delivered_at as string })), ...historyCancelled.map((cancelled) => ({ order: null as HistoryOrder | null, cancelled, at: cancelled.cancelled_at ?? cancelled.created_at })).filter((entry) => { const at = new Date(entry.at).getTime(); return at >= cutoff && at >= loadedFrom; })].sort((x, y) => new Date(y.at).getTime() - new Date(x.at).getTime());
    const groups: { label: string; items: typeof entries }[] = [];
    // Render 20 at a time (each row loads a proof thumbnail); scrolling down shows the next 20.
    for (const entry of entries.slice(0, historyVisible)) { const label = dayLabel(entry.at); const last = groups[groups.length - 1]; if (last && last.label === label) last.items.push(entry); else groups.push({ label, items: [entry] }); }
    return <View style={{ gap: 10, marginTop: 4 }}>
      <View style={{ backgroundColor: c.surface, borderColor: '#3F6A2E', borderWidth: 1, borderRadius: 20, padding: 12, gap: 9 }}>
        <Text style={{ color: c.muted, fontSize: 13, fontWeight: '800', textAlign: 'right' }}>{historyPeriod === 'today' ? '📅 اليوم' : historyPeriod === 'week' ? '📅 آخر 7 أيام' : '📅 كل الطلبات'}</Text>
        <View style={{ flexDirection: 'row' }}>
          {([['طلبات', String(totalCount), false], ['أجرة التوصيل', poundsText(fees), true], ...(cashCount ? [['المحصَّل', poundsText(cashTotal), false]] as const : [])] as const).map(([label, value, strong], index) => <View key={label} style={{ flex: 1, alignItems: 'center', borderLeftWidth: index ? 1 : 0, borderLeftColor: c.border }}><Text style={{ color: c.muted, fontSize: 11 }}>{label}</Text><Text style={{ color: strong ? c.primary : c.text, fontSize: 16.5, fontWeight: '900' }}>{value}</Text></View>)}
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 7 }}>
        {([['today', 'اليوم'], ['week', 'هذا الأسبوع'], ['all', 'الكل']] as const).map(([key, label]) => { const on = historyPeriod === key; return <Pressable key={key} onPress={() => { setHistoryPeriod(key); setHistoryVisible(20); }} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ minHeight: 36, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: on ? '#B7FF30' : c.border, backgroundColor: on ? '#B7FF30' : c.surface, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: on ? '#0B1411' : c.muted, fontSize: 12.5, fontWeight: '800' }}>{label}</Text></Pressable>; })}
      </View>
      {!entries.length ? <View style={s.noOffers}><View style={s.emptyIconWrap}><SymbolView name={{ ios: 'clock.arrow.circlepath', android: 'history', web: 'history' }} tintColor={c.primary} size={26}/></View><Text style={s.noOffersTitle}>ما في طلبات منتهية</Text><Text style={s.noOffersCopy}>{historyPeriod === 'all' ? 'لما تنهي أول طلب بيظهر هون.' : 'جرّب فترة أطول من الأزرار فوق.'}</Text></View> : groups.map((group) => <View key={group.label} style={{ gap: 9 }}>
        <View style={{ flexDirection: 'row-reverse', justifyContent: 'space-between', marginHorizontal: 2, marginTop: 4 }}><Text style={{ color: c.muted, fontSize: 12.5, fontWeight: '800' }}>{group.label}</Text><Text style={{ color: c.muted, fontSize: 12.5 }}>{group.items.length} طلب</Text></View>
        {group.items.map((entry) => { if (entry.cancelled) { const gone = entry.cancelled; return <View key={'x' + gone.id} style={{ backgroundColor: c.surface, borderColor: c.border, borderWidth: 1, borderRadius: 20, padding: 11, flexDirection: 'row-reverse', alignItems: 'center', gap: 11 }}>
          <View style={{ flex: 1, minWidth: 0 }}><Text numberOfLines={1} style={{ color: c.text, fontSize: 14.5, fontWeight: '900', textAlign: 'right' }}>{splitPickup(gone.request_text).body}</Text><Text numberOfLines={1} style={{ color: c.muted, fontSize: 12, textAlign: 'right', marginTop: 1 }}>{notificationTimeFormatter.format(new Date(entry.at))} · #{gone.id.slice(0, 6)}</Text></View>
          <View style={{ backgroundColor: '#451E21', borderRadius: 11, paddingHorizontal: 10, minHeight: 26, justifyContent: 'center' }}><Text style={{ color: '#FF8A8A', fontSize: 12, fontWeight: '900' }}>🚫 ملغي</Text></View>
        </View>; } const order = entry.order as HistoryOrder; const open = historyOpen === order.id; const extra = historyExtra[order.id]; const addr = order.address_id ? historyAddresses[order.address_id] : undefined; const { body } = splitPickup(order.request_text); return <View key={order.id} style={{ backgroundColor: c.surface, borderColor: open ? c.primary : c.border, borderWidth: 1, borderRadius: 20, padding: 11, gap: 10 }}>
          <Pressable onPress={() => setHistoryOpen(open ? null : order.id)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={{ color: c.text, fontSize: 14.5, fontWeight: '900', textAlign: 'right' }}>{body}</Text>
              <Text numberOfLines={1} style={{ color: c.muted, fontSize: 12, textAlign: 'right', marginTop: 1 }}>{addr ? addr.neighborhood : ''} · {order.delivered_at ? notificationTimeFormatter.format(new Date(order.delivered_at)) : ''}</Text>
              <Text numberOfLines={1} style={{ color: c.muted, fontSize: 11.5, textAlign: 'right', marginTop: 3 }}>مشتريات <Text style={{ color: c.text, fontWeight: '800' }}>{order.purchase_amount_minor !== null ? poundsText(order.purchase_amount_minor) : '—'}</Text>{extra?.cash != null ? '  ·  استلمت ' : ''}<Text style={{ color: c.text, fontWeight: '800' }}>{extra?.cash != null ? poundsText(extra.cash) : ''}</Text></Text>
            </View>
            <View style={{ alignItems: 'flex-start' }}><Text style={{ color: c.primary, fontSize: 15.5, fontWeight: '900' }}>{poundsText(order.delivery_fee_minor)}</Text><Text style={{ color: c.accent, fontSize: 11, fontWeight: '800', marginTop: 2 }}>{order.status === 'settled' ? '✅ تمت التسوية' : '✅ تم التوصيل'}</Text></View>
          </Pressable>
          <Pressable onPress={() => setHistoryOpen(order.id)} accessibilityRole="button" accessibilityLabel={`شوف فاتورة الطلب ${order.id.slice(0, 6)}`} style={{ minHeight: 40, borderRadius: 13, borderWidth: 1.5, borderColor: '#3D5A45', backgroundColor: '#1F2E24', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#B7FF30', fontSize: 13, fontWeight: '900' }}>🧾 شوف الفاتورة</Text></Pressable>
          <ReceiptModal visible={open} onClose={() => setHistoryOpen(null)} data={{ storeName: historyStores[order.id], id: order.id, createdAt: order.created_at, deliveredAt: order.delivered_at, deliveryProofPath: order.delivery_proof_path, request: order.request_text, address: addr ?? null, purchase: order.purchase_amount_minor, fee: order.delivery_fee_minor, feeDiscount: order.loyalty_discount_minor, collected: extra?.cash ?? null, note: extra?.note ?? null }} />
        </View>; })}
      </View>)}
      {entries.length > historyVisible || historyPeriodHasMore ? <Pressable disabled={historyLoadingMore} onPress={showMoreHistory} accessibilityRole="button" accessibilityState={{ busy: historyLoadingMore }} style={{ minHeight: 44, borderRadius: 14, borderWidth: 1, borderColor: c.border, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 }}>{historyLoadingMore ? <><ActivityIndicator size="small" color={c.primary} /><Text style={{ color: c.muted, fontSize: 13.5, fontWeight: '800' }}>عم نحمّل الأقدم…</Text></> : <Text style={{ color: c.primary, fontSize: 13.5, fontWeight: '800' }}>{entries.length > historyVisible ? `عرض المزيد (${entries.length - historyVisible})` : 'عرض الأقدم'}</Text>}</Pressable> : null}
    </View>;
  };
  const activeLabels: Record<string, string> = { accepted: 'بانتظار بدء التسوق', assigned: 'بانتظار بدء التسوق', shopping: 'مرحلة التسوق', awaiting_approval: 'مرحلة التسوق', purchased: 'جاهز للتوصيل', delivering: 'قيد التوصيل', disputed: 'متوقف مؤقتاً' };
  const driverSteps = ['قبول', 'تسوق', 'توصيل', 'تسليم'];
  const renderActiveOrder = (order: DriverActiveOrder) => {
    const current = ['purchased', 'delivering'].includes(order.status) ? 2 : 1;
    const locked = busy || !online || operationsAreStale;
    const bigButton = { minHeight: 56, borderRadius: 18, backgroundColor: '#B7FF30', alignItems: 'center' as const, justifyContent: 'center' as const, opacity: locked ? 0.55 : 1 };
    const bigText = { color: '#0B1411', fontSize: 16.5, fontWeight: '900' as const };
    const purchasePaid = ['purchased', 'delivering'].includes(order.status) ? order.purchase_amount_minor : null; // what the driver paid at the shop, once the customer owes it
    const giftDelivery = isFreeDelivery(order.delivery_fee_minor, order.loyalty_discount_minor); // the welcome gift pays the whole fee: the driver is shown no fee to collect
    // Filled green is always the next step; the two call buttons (shop, customer) share one outlined look.
    const callButton = { minHeight: 46, borderRadius: 14, borderWidth: 1.5, borderColor: '#B7FF30', backgroundColor: 'rgba(183,255,48,0.08)', flexDirection: 'row-reverse' as const, alignItems: 'center' as const, justifyContent: 'center' as const, gap: 9 };
    const callText = { color: '#B7FF30', fontSize: 14.5, fontWeight: '900' as const };
    const shop = storeFacts[order.id]?.storeId ? storeFacts[order.id] : undefined;
    const shopLabel = shop ? `${shop.storeName ?? 'المحل'}${shop.storeArea ? ' · ' + shop.storeArea : ''}` : null;
    const shopPending = !shop && !shopsKnown.has(order.id);
    // the shop's owner accepted this order: the driver pays the shop's price and confirms with one press
    const shopFlow = ['accepted', 'assigned', 'shopping'].includes(order.status) && storeFlow[order.id]?.price != null ? storeFlow[order.id] : undefined;
    const addr = order.address;
    if (order.status === 'disputed') return <View key={order.id} style={{ backgroundColor: c.surface, borderColor: '#C98A2B', borderWidth: 1, borderRadius: 22, padding: 13, gap: 11, marginTop: 10, marginBottom: 6 }}>
      <View style={{ flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ backgroundColor: '#3A2D18', borderRadius: 12, paddingHorizontal: 11, minHeight: 28, justifyContent: 'center' }}><Text style={{ color: '#F0CC83', fontSize: 12.5, fontWeight: '900' }}>⏸ متوقف مؤقتاً</Text></View>
        <Text style={{ color: c.muted, fontSize: 12 }}>#{order.id.slice(0, 6)}</Text>
      </View>
      <View style={{ flexDirection: 'row-reverse', gap: 12, alignItems: 'flex-start', backgroundColor: 'rgba(240,204,131,0.12)', borderColor: '#C98A2B', borderWidth: 1.5, borderRadius: 18, padding: 13 }}>
        <View style={{ width: 46, height: 46, borderRadius: 15, backgroundColor: '#3A2D18', alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 22 }}>⏸</Text></View>
        <View style={{ flex: 1 }}><Text style={{ color: '#F0CC83', fontSize: 16, fontWeight: '900', textAlign: 'right', marginBottom: 3 }}>الطلب متوقف مؤقتاً</Text><Text style={{ color: c.text, fontSize: 13.5, lineHeight: 23, textAlign: 'right' }}>لا تكمل أي خطوة ولا تتواصل مع الزبون. تواصل مع إدارة لَبّيك.</Text></View>
      </View>
      <View style={{ gap: 7 }}>
        {support?.phone ? <Pressable onPress={() => void Linking.openURL(`tel:${support.phone}`)} accessibilityRole="button" accessibilityLabel="اتصال بالإدارة" style={{ minHeight: 54, borderRadius: 16, backgroundColor: '#B7FF30', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#0B1411', fontSize: 15.5, fontWeight: '900' }}>📞 اتصال بالإدارة</Text></Pressable> : null}
        {support?.whatsapp ? <Pressable onPress={() => void Linking.openURL(whatsappUrl(support.whatsapp as string))} accessibilityRole="button" accessibilityLabel="واتساب الإدارة" style={{ minHeight: 54, borderRadius: 16, backgroundColor: '#25D366', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#06210F', fontSize: 15.5, fontWeight: '900' }}>💬 واتساب الإدارة</Text></Pressable> : null}
        {!support?.phone && !support?.whatsapp ? <Pressable onPress={() => void Linking.openURL(`mailto:${SUPPORT_EMAIL}`)} accessibilityRole="button" accessibilityLabel="مراسلة الإدارة" style={{ minHeight: 54, borderRadius: 16, backgroundColor: '#B7FF30', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#0B1411', fontSize: 15.5, fontWeight: '900' }}>✉️ مراسلة الإدارة</Text></Pressable> : null}
        {support?.phone ? <Text selectable style={{ color: c.text, fontSize: 15, fontWeight: '900', textAlign: 'center' }}>{ltrPhone(prettyPhone(support.phone))}</Text> : null}
        <Text style={{ color: c.muted, fontSize: 12, textAlign: 'center' }}>الإدارة متاحة للرد على طلبك</Text>
      </View>
      <View style={{ backgroundColor: c.background, borderColor: c.border, borderWidth: 1, borderRadius: 16, padding: 12, gap: 11 }}>
        <BuyFromRow shop={shopLabel} pending={shopPending} />
        <View style={{ borderTopWidth: 1, borderTopColor: c.border, paddingTop: 10, gap: 2 }}>
          <Text style={{ color: c.muted, fontSize: 11.5, fontWeight: '800', textAlign: 'right' }}>المطلوب</Text>
          <OrderItemRows body={splitPickup(order.request_text).body} compact><Text style={{ color: c.text, fontSize: 15.5, fontWeight: '900', lineHeight: 25, textAlign: 'right' }}>{splitPickup(order.request_text).body}</Text></OrderItemRows>
        </View>
      </View>
      <View style={{ opacity: 0.45, flexDirection: 'row-reverse', alignItems: 'flex-start', justifyContent: 'space-between', marginHorizontal: 4 }}>
        <View style={{ position: 'absolute', top: 10, right: '12%', left: '12%', height: 3, backgroundColor: c.border }} />
        {driverSteps.map((label, index) => <View key={label} style={{ flex: 1, alignItems: 'center' }}>
          <View style={{ width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: index === 0 ? '#B7FF30' : c.raised, borderWidth: 2, borderColor: index === 1 ? '#F0CC83' : index === 0 ? '#B7FF30' : c.border }}>{index === 0 ? <Text style={{ color: '#0B1411', fontSize: 11, fontWeight: '900' }}>✓</Text> : null}</View>
          <Text style={{ color: c.muted, fontSize: 10.5, fontWeight: '800', marginTop: 4 }}>{label}</Text>
        </View>)}
      </View>
      <View style={{ backgroundColor: c.background, borderColor: c.border, borderWidth: 1, borderRadius: 16, padding: 11, gap: 3 }}>
        <Text style={{ color: c.muted, fontSize: 11.5, fontWeight: '800', textAlign: 'right' }}>📍 عنوان التوصيل</Text>
        {addr ? <><Text style={{ color: c.text, fontSize: 15, fontWeight: '900', textAlign: 'right' }}>{addr.label}</Text><Text style={{ color: c.muted, fontSize: 13, lineHeight: 21, textAlign: 'right' }}>{addr.neighborhood}، {addr.city} · {[addr.street, addr.building ? 'بناء ' + addr.building : '', addr.landmark].filter(Boolean).join(' · ')}</Text></> : <Text style={{ color: c.muted, fontSize: 13, textAlign: 'right' }}>—</Text>}
      </View>
      <View style={{ flexDirection: 'row-reverse', backgroundColor: c.raised, borderColor: c.border, borderWidth: 1, borderRadius: 14, paddingVertical: 7, paddingHorizontal: 6 }}>
        <View style={{ flex: 1, alignItems: 'center' }}><Text style={{ color: c.muted, fontSize: 10.5, fontWeight: '700' }}>أجرة التوصيل</Text><Text style={{ color: c.primary, fontSize: 13.5, fontWeight: '900', marginTop: 1 }}>{poundsText(order.delivery_fee_minor)}</Text></View>
      </View>
      <View style={{ minHeight: 54, borderRadius: 18, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.border, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: c.muted, fontSize: 15, fontWeight: '900' }}>⏳ بانتظار فريق لَبّيك</Text></View>
    </View>;
    return <View key={order.id} style={{ backgroundColor: c.surface, borderColor: c.border, borderWidth: 1, borderRadius: 22, padding: 13, gap: 11, marginTop: 10, marginBottom: 6 }}>
      <View style={{ flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ backgroundColor: '#26391C', borderRadius: 12, paddingHorizontal: 11, minHeight: 28, justifyContent: 'center' }}><Text style={{ color: '#B7FF30', fontSize: 12.5, fontWeight: '900' }}>{(storeFacts[order.id]?.storeId && ['accepted', 'assigned'].includes(order.status) ? 'بانتظار انطلاقك للمحل' : storeFacts[order.id]?.storeId && ['shopping', 'awaiting_approval'].includes(order.status) ? 'بالطريق للمحل' : activeLabels[order.status]) ?? orderStatus[order.status] ?? order.status}</Text></View>
        <Text style={{ color: c.muted, fontSize: 12 }}>#{order.id.slice(0, 6)}</Text>
      </View>
      <DeliveryCountdownChip acceptedAt={order.accepted_at} status={order.status} online={online} audience="driver" />
      <View style={{ backgroundColor: c.background, borderColor: c.border, borderWidth: 1, borderRadius: 16, padding: 12, gap: 11 }}>
        <BuyFromRow shop={shopLabel} pending={shopPending} />
        {shop?.phone && ['accepted', 'assigned', 'shopping', 'awaiting_approval'].includes(order.status) ? <Pressable onPress={() => void Linking.openURL(`tel:${shop.phone}`).catch(() => setMessage('ما قدرنا نفتح الاتصال.'))} accessibilityRole="button" accessibilityLabel={`اتصال بـ ${shop.storeName ?? 'المحل'}`} style={callButton}><Text style={callText}>📞 اتصال بالمحل</Text><Text style={[callText, { fontSize: 13.5, fontWeight: '800', writingDirection: 'ltr' }]}>{ltrPhone(shop.phone)}</Text></Pressable> : null}
        <View style={{ borderTopWidth: 1, borderTopColor: c.border, paddingTop: 10, gap: 2 }}>
          <Text style={{ color: c.muted, fontSize: 11.5, fontWeight: '800', textAlign: 'right' }}>المطلوب</Text>
          <OrderItemRows body={splitPickup(order.request_text).body} compact><Text selectable style={{ color: c.text, fontSize: 16, fontWeight: '900', lineHeight: 26, textAlign: 'right' }}>{splitPickup(order.request_text).body}</Text></OrderItemRows>
        </View>
      </View>
      <View style={{ flexDirection: 'row-reverse', alignItems: 'flex-start', justifyContent: 'space-between', marginHorizontal: 4 }}>
        <View style={{ position: 'absolute', top: 10, right: '12%', left: '12%', height: 3, backgroundColor: c.border }} />
        {driverSteps.map((label, index) => { const done = index < current; const now = index === current; return <View key={label} style={{ flex: 1, alignItems: 'center' }}>
          <View style={{ width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? '#B7FF30' : c.raised, borderWidth: 2, borderColor: done || now ? '#B7FF30' : c.border }}>{done ? <Text style={{ color: '#0B1411', fontSize: 11, fontWeight: '900' }}>✓</Text> : now ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#B7FF30' }} /> : null}</View>
          <Text style={{ color: done ? c.text : now ? c.primary : c.muted, fontSize: 10.5, fontWeight: '800', marginTop: 4 }}>{label}</Text>
        </View>; })}
      </View>
      <View style={{ backgroundColor: c.background, borderColor: c.border, borderWidth: 1, borderRadius: 16, padding: 11, gap: 3 }}>
        <Text style={{ color: c.muted, fontSize: 11.5, fontWeight: '800', textAlign: 'right' }}>📍 عنوان التوصيل</Text>
        {addr ? <>
          <Text style={{ color: c.text, fontSize: 15, fontWeight: '900', lineHeight: 24, textAlign: 'right' }}>{addr.label}</Text>
          <Text style={{ color: c.muted, fontSize: 13, lineHeight: 21, textAlign: 'right' }}>{addr.neighborhood}، {addr.city}{'\n'}{[addr.street, addr.building ? 'بناء ' + addr.building : '', addr.landmark].filter(Boolean).join(' · ')}</Text>
          <Pressable onPress={() => void Linking.openURL(`tel:${addr.contact_phone}`)} accessibilityRole="button" accessibilityLabel="اتصال بالزبون" style={[callButton, { marginTop: 8 }]}><Text style={callText}>📞 اتصال بالزبون</Text><Text style={[callText, { fontSize: 13.5, fontWeight: '800', writingDirection: 'ltr' }]}>{ltrPhone(addr.contact_phone)}</Text></Pressable>
        </> : <Text style={{ color: c.muted, fontSize: 13, textAlign: 'right' }}>{operationsAreStale ? 'يظهر العنوان عند رجوع الاتصال.' : 'عم نحمل العنوان…'}</Text>}
      </View>
      {purchasePaid !== null ? <View style={{ backgroundColor: c.raised, borderColor: c.border, borderWidth: 1, borderRadius: 18, paddingTop: 14, paddingBottom: 13, paddingHorizontal: 12, alignItems: 'center' }}>
        <Text style={{ color: c.muted, fontSize: 12.5, fontWeight: '800' }}>حصّل من الزبون</Text>
        <Text style={{ color: c.primary, fontSize: 34, fontWeight: '900', lineHeight: 48 }}>{poundsText(purchasePaid + order.delivery_fee_minor - (order.loyalty_discount_minor ?? 0))}<Text style={{ fontSize: 15 }}> ل.س</Text></Text>
        <Text style={{ color: c.muted, fontSize: 12.5, lineHeight: 21, textAlign: 'center' }}><Text style={{ color: c.text, fontWeight: '800' }}>{poundsText(purchasePaid)}</Text> مشتريات{giftDelivery ? ' · التوصيل ببلاش 🎁' : <> + <Text style={{ color: c.text, fontWeight: '800' }}>{poundsText(order.delivery_fee_minor)}</Text> توصيل{order.loyalty_discount_minor ? <> − <Text style={{ color: c.text, fontWeight: '800' }}>{poundsText(order.loyalty_discount_minor)}</Text> خصم</> : null}</>}</Text>
      </View> : <View style={{ backgroundColor: c.raised, borderColor: c.border, borderWidth: 1, borderRadius: 14, paddingVertical: 7, paddingHorizontal: 6, alignItems: 'center' }}><Text style={{ color: c.muted, fontSize: 10.5, fontWeight: '700' }}>{giftDelivery ? 'التوصيل' : 'أجرة التوصيل'}</Text><Text style={{ color: c.primary, fontSize: 13.5, fontWeight: '900', marginTop: 1 }}>{giftDelivery ? '🎁 ببلاش للزبون' : poundsText(order.delivery_fee_minor)}</Text></View>}
      {order.loyalty_discount_minor ? <Text style={{ color: c.muted, fontSize: 11.5, textAlign: 'right' }}>{giftDelivery ? 'السبب: هدية من لَبّيك للزبون. لا تاخد منه أجرة توصيل، بس ثمن المشتريات.' : 'خصم من لَبّيك للزبون على أجرة التوصيل.'}</Text> : null}
      <DriverImagesRow orderId={order.id} />
      {shopFlow ? <View style={{ gap: 9 }}>
        <StorePayRow flow={shopFlow} />
        <Text style={{ color: c.muted, fontSize: 12.5, lineHeight: 20, textAlign: 'right' }}>{shopFlow.status === 'ready' ? `الطلب جاهز عند ${shop?.storeName ?? 'المحل'}. استلمو وادفع، واكتب هون المبلغ اللي دفعته بالظبط.` : `${shop?.storeName ?? 'المحل'} عم يجهّز الطلب. روح لعندو، وبس تستلم وتدفع اكتب هون المبلغ اللي دفعته بالظبط.`}</Text>
        <Text style={{ color: c.text, fontSize: 14.5, fontWeight: '900', lineHeight: 23, textAlign: 'right' }}>{`💵 المبلغ اللي دفعته عند ${shop?.storeName ?? 'المحل'} · بالليرة الجديدة`}</Text>
        <TextInput value={purchaseDrafts[order.id] ?? ''} onChangeText={(value) => setPurchaseDrafts((current) => ({ ...current, [order.id]: amountFieldText(value) }))} maxLength={10} keyboardType="number-pad" inputMode="numeric" onFocus={() => revealFocusedField(84)} onBlur={() => { keyboardReveal.extra = 0; }} textAlign="right" placeholder="اكتب اللي دفعته بالظبط" placeholderTextColor="#839188" style={[s.field, { fontSize: 20, fontWeight: '900', color: c.primary, textAlign: 'right', writingDirection: 'rtl' }]} accessibilityLabel="المبلغ المدفوع للمحل" />
        <MoneyFieldHint text={purchaseDrafts[order.id] ?? ''} color={c.muted} />
        <Pressable disabled={locked} onPress={() => void collectFromStore(order.id)} accessibilityRole="button" style={bigButton}><Text style={bigText}>{busy ? 'لحظة…' : `دفعت واستلمت من ${shop?.storeName ?? 'المحل'} ←`}</Text></Pressable>
      </View> : null}
      {!shopFlow && ['accepted', 'assigned'].includes(order.status) && <Pressable disabled={locked || shopPending} onPress={() => void startShopping(order.id)} accessibilityRole="button" style={[bigButton, shopPending && { opacity: 0.55 }]}><Text style={bigText}>{storeFacts[order.id]?.storeId ? '🏪 عالطريق للمحل ←' : 'بدء التسوق ←'}</Text></Pressable>}
      {!shopFlow && order.status === 'shopping' && <View style={{ backgroundColor: c.background, borderColor: c.border, borderWidth: 1, borderRadius: 16, padding: 12, gap: 9 }}>
        <Text style={{ color: c.text, fontSize: 14.5, fontWeight: '900', lineHeight: 23, textAlign: 'right' }}>{shop?.storeId ? `💵 المبلغ اللي دفعته عند ${shop.storeName ?? 'المحل'} · بالليرة الجديدة` : '💵 المبلغ اللي دفعته عند الصندوق · بالليرة الجديدة'}</Text>
        {shop?.storeId ? <Text style={{ color: c.muted, fontSize: 12.5, lineHeight: 20, textAlign: 'right' }}>{`اشترِ الطلب من ${shop.storeName ?? 'المحل'} وادفع ثمنه، واكتب هون المبلغ اللي دفعته بالظبط، بعدين أكّد الاستلام.`}</Text> : null}
        <TextInput value={purchaseDrafts[order.id] ?? poundsField(order.purchase_amount_minor)} onChangeText={(value) => setPurchaseDrafts((current) => ({ ...current, [order.id]: amountFieldText(value) }))} maxLength={10} keyboardType="number-pad" inputMode="numeric" onFocus={() => revealFocusedField(84)} onBlur={() => { keyboardReveal.extra = 0; }} textAlign="right" placeholder="مثال: 250" placeholderTextColor="#839188" style={[s.field, { fontSize: 20, fontWeight: '900', color: c.primary, textAlign: 'right', writingDirection: 'rtl' }]} accessibilityLabel="قيمة المشتريات" />
        <MoneyFieldHint text={purchaseDrafts[order.id] ?? poundsField(order.purchase_amount_minor)} color={c.muted} />
        <Pressable disabled={locked || shopPending} onPress={() => void confirmPurchase(order.id)} accessibilityRole="button" style={[bigButton, shopPending && { opacity: 0.55 }]}><Text style={bigText}>{busy ? 'لحظة…' : storeFacts[order.id]?.storeId ? `دفعت واستلمت من ${storeFacts[order.id].storeName ?? 'المحل'} ←` : 'تأكيد الشراء ←'}</Text></Pressable>
      </View>}
      {!operationsAreStale && order.status === 'shopping' && order.purchase_amount_minor === null && <Pressable disabled={locked} onPress={() => { setCancelBuyingError(''); setCancelBuying({ id: order.id, label: `طلب #${order.id.slice(0, 6)}` }); }} accessibilityRole="button" accessibilityLabel="إلغاء الطلب بطلب الزبون" style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center', opacity: locked ? 0.55 : 1 }}><Text style={{ color: c.muted, fontSize: 13.5, fontWeight: '800', textDecorationLine: 'underline' }}>الزبون طلب يلغي؟ إلغاء الطلب</Text></Pressable>}
      {!operationsAreStale && order.status === 'purchased' && <Pressable disabled={locked} onPress={() => void startDelivery(order.id)} accessibilityRole="button" style={[bigButton, { marginTop: 6 }]}><Text style={bigText}>بدء التوصيل ←</Text></Pressable>}
      {order.status === 'delivering' && <Pressable disabled={locked} onPress={() => { if (deliveryPhotoRequired) void startDeliveryPhoto(order.id); else startDeliveryConfirm(order.id); }} accessibilityRole="button" style={[bigButton, { marginTop: 6 }]}><Text style={bigText}>{deliveryPhotoRequired ? '📷 تصوير التسليم' : '✅ تسليم الطلب'}</Text></Pressable>}
      <SupportIssueForm orderId={order.id} status={order.status} disabled={operationsAreStale} userId={userId} compactLink />
    </View>;
  };
  const live = offers.find((offer) => offer.id !== dismissedOfferId);
  const open = isActive && !!live && profile.is_online && online && !pageLoading;
  const can = !(busy || !profile.is_online || !online || operationsAreStale || !live?.order.address);
  const closeSheet = () => setDismissedOfferId(live?.id ?? null);
  return <View style={[s.driverPanel,s.driverHomePanel]}>{false&&<View style={s.driverPanelTop}><View><Text style={s.driverApplyTitle}>{screen==='home'?'استقبال الطلبات':'قائمة التوصيل'}</Text><Text style={s.driverApplyCopy}>{screen==='home'?'بدّل حالتك من هون لتبدأ أو توقف استقبال العروض.':'شوف العروض الجديدة أو تابع طلباتك النشطة.'}</Text></View><Pressable disabled={busy || refreshing} onPress={() => void manualRefresh()} style={s.driverRefresh} accessibilityRole="button" accessibilityLabel="تحديث طلبات السائق"><Text style={s.driverRefreshGlyph}>↻</Text></Pressable></View>}
      {operationsAreStale && !pageLoading && <Text style={s.driverAvailabilityOffline}>{ordersSyncedAt ? 'عم نعرض آخر نسخة محفوظة (' + shortDateTimeFormatter.format(new Date(ordersSyncedAt)) + '). العناوين والمبالغ بتظهر لما يرجع النت.' : 'عم نحاول نوصل للخدمة. العروض الجديدة رح توصلك أول ما يرجع الاتصال.'}</Text>}
    {pageLoading ? <DriverOperationsSkeleton screen={screen}/> : <StaggeredSections transitionKey={`${screen}-ready`}><>
    {screen==='home'&&<View style={s.radarStage}>
      <RadarRings active={profile.is_online && isActive && screen === 'home'}/>
      <Pressable disabled={busy||!online||operationsAreStale} onPress={()=>void setAvailability(!profile.is_online)} style={[s.radarButton,profile.is_online?s.radarButtonOn:s.radarButtonOff,(busy||!online||operationsAreStale)&&s.disabled]} accessibilityRole="switch" accessibilityLabel={profile.is_online?'إيقاف استقبال الطلبات':'بدء استقبال الطلبات'} accessibilityState={{checked:profile.is_online,disabled:busy||!online||operationsAreStale}} aria-checked={profile.is_online}>
        <SymbolView name={profile.is_online?{ios:'dot.radiowaves.left.and.right',android:'sensors',web:'sensors'}:{ios:'power',android:'power_settings_new',web:'power_settings_new'}} tintColor={profile.is_online?'#0B1411':c.muted} size={42}/>
        <Text style={[s.radarButtonText,profile.is_online&&s.radarButtonTextOn]}>{busy?'لحظة…':profile.is_online?'متصل':profileComplete?'اضغط للبدء':'أكمل ملفك'}</Text>
      </Pressable>
    </View>}
    {screen==='home'&&<View style={s.radarState}><Text style={s.radarStateTitle}>{profile.is_online?'أنت متاح الآن':'متوقف عن الاستقبال'}</Text><Text style={s.radarStateHint}>{operationsAreStale?'لتغيير حالة التوفر لازم يرجع النت.':profile.is_online?'اضغط الدائرة لإيقاف الاستقبال':'فعّل التوفر وقت ما تكون جاهز للشغل'}</Text></View>}
    {screen==='home'&&<View style={s.homePills}>
      <Pressable onPress={()=>{setOrderSection('offers');onOpenOrders()}} accessibilityRole="button" accessibilityLabel={`عروض جديدة، ${offersCount}`} style={[s.homePill,offersCount>0&&s.homePillHot]}><Text style={s.homePillValue}>{offersCount}</Text><Text style={s.homePillLabel}>عروض جديدة</Text></Pressable>
      <Pressable onPress={()=>{setOrderSection('active');onOpenOrders()}} accessibilityRole="button" accessibilityLabel={`طلبات نشطة، ${activeOrdersCount}`} style={s.homePill}><Text style={[s.homePillValue,activeOrdersCount===0&&{color:c.text}]}>{activeOrdersCount}</Text><Text style={s.homePillLabel}>طلبات نشطة</Text></Pressable>
    </View>}
    {screen==='home'&&offers[0]&&profile.is_online&&<Pressable onPress={()=>{setOrderSection('offers');onOpenOrders()}} accessibilityRole="button" style={s.homeLive}>
      <View style={s.homeLiveHead}><Text style={s.homeLiveKicker}>⚡ عرض بانتظارك</Text></View>
      <View style={s.homeLiveMain}><View style={{flex:1}}><Text numberOfLines={1} style={s.homeLiveTitle}>{orderTextInPounds(offers[0].order.request_text)}</Text><Text style={s.homeLiveSub}>{offers[0].order.address?`${offers[0].order.address.neighborhood}، ${offers[0].order.address.city}`:orderTextInPounds(offers[0].order.request_text)}</Text></View><Text style={s.homeLiveFee}>{poundsText(offers[0].order.delivery_fee_minor)} <Text style={s.homeLiveFeeUnit}>ل.س</Text></Text></View>
      <OfferCountdown expiresAt={offers[0].expires_at}/>
      <View style={s.homeLiveCta}><Text style={s.homeLiveCtaText}>عرض التفاصيل ←</Text></View>
    </Pressable>}
    {screen==='home'&&!(offers[0]&&profile.is_online)&&activeOrders[0]&&<Pressable onPress={()=>{setOrderSection('active');onOpenOrders()}} accessibilityRole="button" style={s.homeActive}>
      <View style={s.homeActiveIcon}><SymbolView name={{ios:'shippingbox.fill',android:'local_shipping',web:'local_shipping'}} tintColor={c.primary} size={22}/></View>
      <View style={{flex:1}}><Text style={s.homeActiveTitle}>طلب قيد التنفيذ</Text><Text numberOfLines={1} style={s.homeActiveSub}>{orderStatus[activeOrders[0].status] ?? activeOrders[0].status}</Text></View>
      <SymbolView name={{ios:'chevron.left',android:'chevron_left',web:'chevron_left'}} tintColor={c.muted} size={16}/>
    </Pressable>}
    {screen === 'orders' && <>
      <View style={s.driverOrderTabs}>
        {([{ key: 'offers', label: 'عروض', count: offersCount }, { key: 'active', label: 'نشطة', count: activeOrdersCount }, { key: 'history', label: 'السجل', count: historySummary?.all.count ?? history?.length ?? 0 }] as const).map((item) => { const on = orderSection === item.key; return <Pressable key={item.key} onPress={() => setOrderSection(item.key)} accessibilityRole="button" accessibilityLabel={`${item.label}، ${item.count}`} accessibilityState={{ selected: on }} style={[s.oTab, on && s.oTabOn]}><Text style={[s.oTabText, on && s.oTabTextOn]}>{item.label}</Text><View style={[s.oTabCount, on && s.oTabCountOn, !on && item.key !== 'history' && item.count > 0 && s.oTabCountHot]}><Text style={[s.oTabCountText, on && s.oTabCountTextOn, !on && item.key !== 'history' && item.count > 0 && s.oTabCountTextHot]}>{item.count}</Text></View></Pressable>; })}
      </View>
      
      <View style={orderSection === 'offers' ? undefined : s.hidden}>{!profile.is_online && <View style={s.driverOrdersHint}><SymbolView name={{ios:'pause.circle.fill',android:'pause_circle',web:'pause_circle'}} tintColor={c.accent} size={19}/><Text style={s.driverOrdersHintText}>الاستقبال متوقف. فعّله من الرئيسية حتى تقدر تقبل عرضاً.</Text></View>}
    {offers.length ? offers.map((offer) => <View key={offer.id} style={s.driverIncomingCard}><View style={s.driverIncomingTop}><View style={s.driverFeeHighlight}><Text style={s.driverFeeLabel}>أجرة التوصيل</Text><Text style={s.driverFeeValue}>{poundsText(offer.order.delivery_fee_minor)} ل.س</Text></View></View><BuyFromRow shop={offerShops[offer.order.id]} pending={!shopsKnown.has(offer.order.id)} /><StorePayRow flow={storeFlow[offer.order.id]} /><OrderItemRows body={offer.order.request_text} compact><Text style={s.driverOfferRequest}>{orderTextInPounds(offer.order.request_text)}</Text></OrderItemRows><OrderImageGallery orderId={offer.order.id} defaultOpen hideWhenEmpty/><View style={s.driverOfferDestination}><View style={s.driverOfferSectionTitle}><SymbolView name={{ios:'mappin.and.ellipse',android:'location_on',web:'location_on'}} tintColor={c.primary} size={17}/><Text style={s.dropoffTitle}>مكان التوصيل</Text></View>{offer.order.address?<>{offer.order.address.label ? <Text style={[s.dropoffText, { color: c.text, fontSize: 14.5, fontWeight: '900' }]}>{offer.order.address.label}</Text> : null}{offer.order.address.street || offer.order.address.building ? <Text style={s.dropoffText}>{[offer.order.address.street, offer.order.address.building ? 'بناء ' + offer.order.address.building : ''].filter(Boolean).join('، ')}</Text> : null}<Text style={s.dropoffText}>{offer.order.address.neighborhood}، {offer.order.address.city}{offer.order.address.landmark?' · '+offer.order.address.landmark:''}</Text></>:<Text style={s.dropoffText}>عم نحمل عنوان التوصيل…</Text>}</View><OfferCountdown expiresAt={offer.expires_at}/><View style={s.offerActions}><Pressable disabled={busy || !profile.is_online || !online || operationsAreStale || !offer.order.address} onPress={() => void accept(offer.id)} style={[s.acceptOffer,(busy || !online || operationsAreStale || !offer.order.address)&&s.disabled]} accessibilityRole="button"><Text style={s.acceptOfferText}>{pendingAction===`accept-${offer.id}`?'لحظة…':'قبول العرض'}</Text></Pressable><Pressable disabled={busy || !online || operationsAreStale} onPress={() => void decline(offer.id)} style={[s.declineOffer,(busy || !online || operationsAreStale)&&s.disabled]} accessibilityRole="button"><Text style={s.declineOfferText}>رفض</Text></Pressable></View></View>) : <View style={s.noOffers}><View style={s.emptyIconWrap}><SymbolView name={{ios:'sparkles',android:'new_releases',web:'new_releases'}} tintColor={c.primary} size={26}/></View><Text style={s.noOffersTitle}>ما في عروض حالياً</Text><Text style={s.noOffersCopy}>لما يوصلك عرض جديد بيظهر هون. فيك تحدّث القائمة بأي وقت.</Text></View>}
    </View><View style={orderSection === 'active' ? undefined : s.hidden}>{!!activeOrders.length && <>{activeOrders.map(renderActiveOrder)}</>}
    {!activeOrders.length && <View style={s.noOffers}><View style={s.emptyIconWrap}><SymbolView name={{ios:'shippingbox.fill',android:'local_shipping',web:'local_shipping'}} tintColor={c.primary} size={26}/></View><Text style={s.noOffersTitle}>ما عندك طلبات نشطة</Text><Text style={s.noOffersCopy}>بعد قبول عرض، تفاصيله وخطوات التوصيل بتظهر هون.</Text></View>}</View><View style={orderSection === 'history' ? undefined : s.hidden}>{renderHistory()}</View></>}
    </></StaggeredSections>}
    {screen==='home'&&<Modal visible={open} transparent animationType="slide" onRequestClose={closeSheet}>
      <Pressable style={s.sheetBackdrop} onPress={closeSheet} accessibilityLabel="إغلاق"><Pressable style={s.sheet} onPress={()=>{}}>
        {live&&<>
        <View style={s.sheetHandle}/>
        <View style={s.sheetHead}>
          <View style={{flex:1,minWidth:0}}><Text style={s.sheetKicker}>مركز الطلبات المباشر</Text><Text style={s.sheetTitle}>طلباتك وعروضك</Text></View>
          <Pressable onPress={closeSheet} style={s.sheetClose} accessibilityRole="button" accessibilityLabel="إغلاق"><SymbolView name={{ios:'xmark',android:'close',web:'close'}} tintColor={c.muted} size={16}/></Pressable>
        </View>
        <View style={s.liveCard}>
          <View style={s.liveCardTop}><LiveOfferBadge expiresAt={live.expires_at}/><Text style={s.liveCardCode}>{'#'+live.id.slice(0,8)}</Text></View>
          {/* The items scroll in their own box; on a short screen this whole part scrolls too, so the fee and the accept button never leave the screen. */}
          <ScrollView style={{ maxHeight: offerBodyHeight, flexGrow: 0 }} contentContainerStyle={{ gap: 10 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <BuyFromRow shop={offerShops[live.order.id]} pending={!shopsKnown.has(live.order.id)} />
          <StorePayRow flow={storeFlow[live.order.id]} />
          <OrderItemRows body={splitPickup(live.order.request_text).body} compact scrollHeight={offerItemsHeight}>
            {/* An ordinary order is shown in full: the driver reads all of it before accepting, and a long one scrolls in place. */}
            <OrderRequestText text={splitPickup(live.order.request_text).body} height={offerItemsHeight + 30} />
          </OrderItemRows>
          <View style={s.liveDivider}/>
          <DeliverToRow address={live.order.address} />
          <OrderImageGallery orderId={live.order.id} defaultOpen hideWhenEmpty/>
          </ScrollView>
          <View style={s.liveDivider}/>
          <View style={s.liveStats}><Text style={s.liveStat}>الأجرة: <Text style={s.liveStatValue}>{poundsText(live.order.delivery_fee_minor)} ل.س</Text></Text></View>
          <Pressable disabled={!can} onPress={() => void accept(live.id)} style={[s.liveAccept,!can&&s.disabled]} accessibilityRole="button"><Text style={s.liveAcceptText}>{pendingAction===`accept-${live.id}`?'لحظة… عم نثبّت القبول':'قبول العرض الآن'}</Text></Pressable>
        </View>
        <View style={s.offerActions}>
          <Pressable onPress={()=>{setDismissedOfferId(live.id);setOrderSection('offers');onOpenOrders()}} style={s.liveSecondary} accessibilityRole="button"><Text style={s.liveSecondaryText}>عرض كل الطلبات</Text></Pressable>
          <Pressable disabled={busy||!online||operationsAreStale} onPress={()=>void decline(live.id)} style={[s.liveClose,(busy||!online||operationsAreStale)&&s.disabled]} accessibilityRole="button"><Text style={s.liveCloseText}>رفض</Text></Pressable>
        </View>
        </>}
      </Pressable></Pressable>
    </Modal>}
    {isActive&&<CancelReasonSheet quickReasons={['الزبون طلب الإلغاء']} ask="ليش عم تلغيه؟ (بيوصل للإدارة)" target={cancelBuying} busy={busy} warning={cancelBuyingError || 'الغي بس إذا الزبون طلب منك. الإلغاء بيوصل للزبون وللإدارة باسمك.'} onClose={() => { setCancelBuying(null); setCancelBuyingError(''); }} onConfirm={(reason) => cancelBuying && void cancelWhileBuying(cancelBuying.id, reason)} />}
    {isActive&&<Modal visible={!!deliveredReceipt} animationType="slide" onRequestClose={()=>setDeliveredReceipt(null)}>
      <SafeAreaView style={[s.safe,{flex:1}]}>
        <ScrollView contentContainerStyle={{padding:16,gap:14,paddingBottom:28}}>
          <View style={{alignItems:'center',gap:6,paddingVertical:8}}><View style={{width:58,height:58,borderRadius:29,backgroundColor:c.primary,alignItems:'center',justifyContent:'center'}}><Text style={{color:'#0B1411',fontSize:30,fontWeight:'900'}}>✓</Text></View><Text style={{color:c.text,fontSize:19,fontWeight:'900'}}>صار! الطلب انسلّم</Text><Text style={{color:c.muted,fontSize:13}}>هاد إيصال الطلب</Text></View>
          {deliveredReceipt&&<OrderReceipt data={deliveredReceipt}/>}
          <Pressable onPress={()=>setDeliveredReceipt(null)} accessibilityRole="button" style={{minHeight:52,borderRadius:16,backgroundColor:c.primary,alignItems:'center',justifyContent:'center'}}><Text style={{color:'#0B1411',fontSize:16,fontWeight:'900'}}>تمام</Text></Pressable>
        </ScrollView>
      </SafeAreaView>
    </Modal>}
    {isActive&&<Modal visible={!!deliveryDraft} animationType="slide" onRequestClose={()=>{if(!busy)closeDeliveryDraft()}}>
      <SafeAreaView style={[s.safe,{flex:1}]}><KeyboardAvoidingView style={{flex:1}} behavior={Platform.OS==='ios'?'padding':Platform.OS==='android'?'height':undefined}>
        <View style={{flexDirection:'row-reverse',alignItems:'center',justifyContent:'space-between',gap:12,paddingHorizontal:22,paddingTop:20,paddingBottom:16,borderBottomWidth:1,borderBottomColor:c.border}}>
          <Text style={{color:c.text,fontSize:20,fontWeight:'900'}}>تأكيد تسليم الطلب</Text>
          <Pressable disabled={busy} onPress={closeDeliveryDraft} accessibilityRole="button" accessibilityLabel="إغلاق" style={{width:40,height:40,borderRadius:20,borderWidth:1,borderColor:c.border,alignItems:'center',justifyContent:'center'}}><SymbolView name={{ios:'xmark',android:'close',web:'close'}} tintColor={c.muted} size={16}/></Pressable>
        </View>
        <ScrollView style={{flex:1}} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{paddingHorizontal:22,paddingTop:24,paddingBottom:deliveryFooterRoom+14,gap:24}}>
          {deliveryDraft?.uri?<Image source={{uri:deliveryDraft.uri}} contentFit="cover" style={{width:'100%',height:230,borderRadius:18,backgroundColor:c.raised}} accessibilityLabel="صورة التسليم"/>:null}
          {deliveryDraft?.uri&&deliveryUpload&&deliveryUpload.uri===deliveryDraft.uri&&<View style={{gap:6}} accessibilityRole="progressbar" accessibilityLabel="رفع صورة الإثبات">
            <View style={{flexDirection:'row-reverse',justifyContent:'space-between',alignItems:'center'}}>
              <Text style={{color:deliveryUpload.status==='error'?c.danger:deliveryUpload.status==='done'?c.accent:c.muted,fontSize:12.5,fontWeight:'800'}}>{deliveryUpload.status==='done'?'✓ انرفعت الصورة':deliveryUpload.status==='error'?'ما انرفعت الصورة، رح نعيد المحاولة عند التأكيد':`عم نرفع الصورة… ${Math.round(deliveryUpload.progress*100)}%${deliveryUpload.attempt>1?` · محاولة ${deliveryUpload.attempt}/3`:''}`}</Text>
              {deliveryUpload.status==='error'&&online?<Pressable onPress={()=>{if(deliveryDraft.uri)void beginDeliveryUpload(deliveryDraft.orderId,deliveryDraft.uri,deliveryDraft.mimeType)}} accessibilityRole="button" hitSlop={8}><Text style={{color:c.primary,fontSize:12.5,fontWeight:'900'}}>إعادة المحاولة</Text></Pressable>:null}
            </View>
            <View style={{height:6,borderRadius:3,backgroundColor:c.raised,overflow:'hidden',flexDirection:'row-reverse'}}><View style={{width:`${Math.round((deliveryUpload.status==='done'?1:deliveryUpload.progress)*100)}%`,backgroundColor:deliveryUpload.status==='error'?c.danger:'#B7FF30',borderRadius:3}}/></View>
          </View>}
          {deliveryDraft?.uri?<Pressable disabled={busy} onPress={()=>{const id=deliveryDraft?.orderId;closeDeliveryDraft();if(id)setTimeout(()=>void startDeliveryPhoto(id),450)}} accessibilityRole="button" style={{minHeight:44,borderRadius:14,borderWidth:1,borderColor:c.border,alignItems:'center',justifyContent:'center'}}><Text style={{color:c.primary,fontSize:13.5,fontWeight:'800'}}>📷 إعادة التصوير</Text></Pressable>:null}
          <View style={{gap:10}}><Text style={{color:c.text,fontSize:14.5,fontWeight:'800',textAlign:'right',paddingHorizontal:4}}>المبلغ اللي استلمته من الزبون · بالليرة الجديدة</Text>
            <TextInput value={deliveryDraft?collectDrafts[deliveryDraft.orderId]??'':''} onChangeText={(value)=>{setDeliveryProblem('');if(deliveryDraft)setCollectDrafts((current)=>({...current,[deliveryDraft.orderId]:amountFieldText(value)}))}} keyboardType="number-pad" inputMode="numeric" textAlign="right" placeholder="مثال: 130" placeholderTextColor="#839188" style={[s.field,{fontSize:23,fontWeight:'900',color:c.primary,textAlign:'right',writingDirection:'rtl',minHeight:66,borderRadius:16,paddingHorizontal:20,paddingVertical:14,marginBottom:0}]} accessibilityLabel="المبلغ المستلم من الزبون"/>
            <MoneyFieldHint text={deliveryDraft?collectDrafts[deliveryDraft.orderId]??'':''} color={c.muted} />
            <Text style={{color:c.muted,fontSize:12.5,textAlign:'right',lineHeight:21,paddingHorizontal:4}}>معبّأ بالمبلغ المطلوب: المشتريات + أجرة التوصيل بعد أي خصم أو هدية ترحيب. عدّله إذا أعطاك الزبون زيادة أو أقل.</Text></View>
          <View style={{gap:10}}><Text style={{color:c.text,fontSize:14.5,fontWeight:'800',textAlign:'right',paddingHorizontal:4}}>ملاحظة <Text style={{color:c.muted,fontWeight:'500'}}>(اختياري)</Text></Text>
            <TextInput value={deliveryNote} onChangeText={(value)=>setDeliveryNote(value.slice(0,300))} multiline maxLength={300} textAlign="right" textAlignVertical="top" placeholder="مثال: الزبون أعطاني إكرامية، أو سلّمته للجار" placeholderTextColor="#839188" style={[s.field,{minHeight:116,borderRadius:16,paddingHorizontal:18,paddingTop:16,paddingBottom:16,fontSize:15,lineHeight:23,marginBottom:0}]} accessibilityLabel="ملاحظة التسليم"/></View>
          <View style={{gap:10,marginTop:6}}>
            {deliveryProblem?<Text accessibilityLiveRegion="polite" style={{color:c.danger,fontSize:13,fontWeight:'800',lineHeight:20,textAlign:'right'}}>{deliveryProblem}</Text>:null}
            <Pressable disabled={busy||!online} onPress={()=>void submitDelivery()} accessibilityRole="button" style={{minHeight:56,borderRadius:18,backgroundColor:'#B7FF30',alignItems:'center',justifyContent:'center',opacity:busy||!online?0.55:1}}><Text style={{color:'#0B1411',fontSize:17,fontWeight:'900'}}>{pendingAction==='delivery-upload'?`عم نرفع صورة الإثبات…${deliveryUpload&&deliveryUpload.status==='uploading'?' '+Math.round(deliveryUpload.progress*100)+'%':''}`:pendingAction==='delivery-confirm'?'عم نأكد التسليم…':busy?'عم نحفظ…':'✅ تم تسليم الطلب'}</Text></Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView></SafeAreaView>
    </Modal>}
  </View>;
}

function DriverApplicationFlow({ userId, initialToken, knownStatus }: { userId: string; initialToken?: string; knownStatus?: string | null }) {
  const { styles: s } = useMobileTheme();
  const online = useInternetAvailable();
  // Start from the status SignedInHome already loaded (or cached), so the card renders at once and
  // also works offline; the server check below only confirms it.
  const [status, setStatus] = useState<string | null>(knownStatus ?? null);
  const [inviteCode, setInviteCode] = useState(initialToken ?? '');
  const [vehicle, setVehicle] = useState('');
  const [busy, setBusy] = useState(false);
  const [, setMessage] = useToastMessage();
  const [checked, setChecked] = useState(knownStatus !== undefined);
  useEffect(() => {
    if (!supabase || !online) return;
    supabase.from('driver_profiles').select('review_status').eq('user_id', userId).maybeSingle().then(({ data }) => { setStatus(data?.review_status ?? null); setChecked(true); });
  }, [online, userId]);
  const autoTried = useRef(false);
  const apply = async () => {
    if (!supabase) return;
    const token = inviteCode.replace(/\s/g, '').toLowerCase();
    if (token.length !== 64 || !/^[a-f0-9]{64}$/.test(token)) { setMessage('رمز الدعوة لازم يكون كامل وصالح.'); return; }
    setBusy(true); setMessage('');
    const { data, error } = await supabase.rpc('redeem_driver_invite', { p_token: token, p_vehicle_description: vehicle.trim() || undefined });
    setBusy(false);
    if (error) { setMessage('الدعوة غير صالحة أو منتهية أو مستخدمة من قبل. راجع الرمز مع فريق لَبّيك.'); return; }
    setStatus(data); setInviteCode(''); setMessage(data === 'approved' ? 'أهلاً فيك بفريق لَبّيك! صرت سائق.' : 'وصل طلب انضمامك لفريق لَبّيك. رح نراجع معلوماتك.');
  };
  useEffect(() => {
    if (autoTried.current || !checked || status !== null || !online) return;
    if (!/^[a-f0-9]{64}$/i.test(initialToken ?? '')) return;
    autoTried.current = true; void apply();
  }, [checked, status, online, initialToken]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!checked) return <View accessibilityRole="progressbar" accessibilityLabel="تحميل حالة طلب الانضمام" style={[s.driverApplyCard, { minHeight: 166, justifyContent: 'center', gap: 14 }]}><SkeletonBlock width="46%" height={18} /><SkeletonBlock width="82%" height={12} /><SkeletonBlock width="66%" height={12} /></View>;
  if (status === 'approved') return <DriverOperations userId={userId}/>;
  return <View style={s.driverApplyCard}><View style={s.driverApplyMark}><Text style={s.driverApplyIcon}>♙</Text></View><Text style={s.driverApplyTitle}>انضم لفريق السائقين</Text>{status ? <><Text style={s.driverApplyCopy}>{status === 'pending' ? 'طلبك قيد المراجعة. رح يتواصل معك الفريق بعد التحقق.' : status === 'approved' ? 'تم اعتماد حسابك. واجهة السائق قيد التجهيز.' : status === 'suspended' ? 'حساب السائق موقوف حالياً. تواصل مع فريق لَبّيك.' : 'تمت مراجعة الطلب. تواصل مع الفريق إذا بدك تعرف التفاصيل.'}</Text><Text style={s.driverStatus}>{status === 'pending' ? 'بانتظار المراجعة' : status === 'approved' ? 'سائق معتمد' : status === 'suspended' ? 'موقوف' : 'مرفوض'}</Text></> : <><Text style={s.driverApplyCopy}>إذا وصلك رمز دعوة من فريق لَبّيك، دخّله حتى نبدأ مراجعة طلبك.</Text><Text style={s.label}>رمز الدعوة</Text><TextInput value={inviteCode} onChangeText={setInviteCode} autoCapitalize="none" autoCorrect={false} textAlign="right" placeholder="64 حرفاً" placeholderTextColor="#839188" style={[s.field,{textAlign:'right',writingDirection:'ltr'}]} accessibilityLabel="رمز دعوة السائق"/><Text style={s.label}>نوع المركبة <Text style={s.optional}>اختياري</Text></Text><TextInput value={vehicle} onChangeText={setVehicle} placeholder="دراجة، سيارة..." placeholderTextColor="#839188" style={s.field} accessibilityLabel="نوع المركبة" maxLength={160}/><Pressable disabled={busy} onPress={() => void apply()} style={[s.saveAddress,busy&&s.disabled]} accessibilityRole="button"><Text style={s.saveAddressText}>{busy?'عم نتحقق…':'إرسال طلب الانضمام'} <Text style={s.submitArrow}>←</Text></Text></Pressable></>}</View>;
}

type DriverProfileDraft = { name: string; phone: string; age: string; avatarPath: string | null; avatarUrl: string | null; avatarDraft: ProfileAvatarDraft | null };
function DriverWorkspace({ userId, email, onSignOut, theme, onToggleTheme, onShowGuide }: { userId: string; email: string; onSignOut: () => void; theme: 'dark' | 'light'; onToggleTheme: () => void; onShowGuide?: () => void }) {
  const { colors: c, styles: s } = useMobileTheme();
  const network = useNetworkState();
  const online = useInternetAvailable();
  // Offline for sure (not merely "connection type still unknown"). Fixed at false while online, so the
  // profile below is not loaded a second time when the connection type resolves a moment after opening.
  const offlineConfirmed = !online && typeof network.isConnected === 'boolean';
  const [startTab] = useState(() => resumeTab('driver', ['home', 'orders', 'notifications', 'profile'] as const, 'home'));
  const [tab, setTab] = useState<'home' | 'orders' | 'notifications' | 'profile'>(startTab);
  useEffect(() => { noteScreen('driver', tab); }, [tab]);
  const [visitedTabs, setVisitedTabs] = useState({ home: true, orders: startTab === 'orders', notifications: startTab === 'notifications', profile: true });
  const [operationsScreen, setOperationsScreen] = useState<'home' | 'orders'>(startTab === 'orders' ? 'orders' : 'home');
  const [notificationCount,setNotificationCount]=useState(0);
  const [profile, setProfile] = useState<DriverProfileDraft>({ name: '', phone: '', age: '', avatarPath: null, avatarUrl: null, avatarDraft: null });
  const [editingProfile, setEditingProfile] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [age, setAge] = useState('');
  const [avatarDraft, setAvatarDraft] = useState<ProfileAvatarDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [profileLoadError, setProfileLoadError] = useState('');
  const profileLoaded = useRef(false);
  const [profileRefreshKey, setProfileRefreshKey] = useState(0);
  // Pull down to reload: work screens (offers/orders/history), profile and unread count together.
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const operationsRefresh = useRef<((forceNetwork?: boolean) => Promise<void>) | null>(null);
  const registerRefresh = useCallback((refresh: (forceNetwork?: boolean) => Promise<void>) => { operationsRefresh.current = refresh; }, []);
  const pullRefresh = async () => {
    if (pullRefreshing) return;
    setPullRefreshing(true);
    let probeTimeout: ReturnType<typeof setTimeout> | undefined;
    try {
      let forceNetwork = false;
      if (!online) {
        if (!supabase) { setMessage('ما قدرنا نوصل للخدمة. جرّب التحديث مرة ثانية.'); return; }
        const reachable = await Promise.race([
          supabase.auth.getUser().then(() => ['reachable', 'degraded'].includes(getBackendHealth())).catch(() => false),
          new Promise<boolean>((resolve) => { probeTimeout = setTimeout(() => resolve(false), 8000); }),
        ]);
        if (!reachable) { setMessage('ما قدرنا نوصل للخدمة. تأكد من الإنترنت وحاول التحديث.'); return; }
        forceNetwork = true;
      }
      setProfileRefreshKey((value) => value + 1);
      await operationsRefresh.current?.(forceNetwork);
    } finally { if (probeTimeout) clearTimeout(probeTimeout); setPullRefreshing(false); }
  };
  const [, setMessage] = useToastMessage();
  const [tabScale] = useState(() => new Animated.Value(1));
  const [activeTabAnimation, setActiveTabAnimation] = useState<'home' | 'orders' | 'notifications' | 'profile'>(startTab);
  // The driver's own profile is cached on the device so the workspace opens without waiting for it.
  useEffect(() => {
    let active = true;
    void readPersisted<DriverProfileDraft>(cacheKey(userId, 'driver-profile'), 30 * 24 * 60 * 60 * 1000).then((entry) => {
      if (!active || !entry || profileLoaded.current) return;
      const cached = { ...entry.value, avatarUrl: entry.value.avatarPath ? peekSignedImageUrl('profile-avatars', entry.value.avatarPath) : null, avatarDraft: null };
      setProfile(cached); setName(cached.name); setPhone(cached.phone); setAge(cached.age);
      profileLoaded.current = true; setLoading(false);
    });
    return () => { active = false; };
  }, [userId]);
  useEffect(() => {
    if (!supabase || !online) return;
    let active = true;
    let latest = 0;
    const refreshUnreadCount = async (atOpen = false) => {
      const turn = ++latest;
      // At open the count comes with the request the app already made; afterwards it is read on its own.
      const boot = atOpen ? await sharedAppBoot(userId) : null;
      if (boot?.ok) { if (active && turn === latest) setNotificationCount(boot.boot.unread); return; }
      const { count, error } = await supabase!.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null);
      if (active && !error && turn === latest) setNotificationCount(count ?? 0);
    };
    void refreshUnreadCount(true);
    const countScheduler = createRefreshScheduler(async () => { await refreshUnreadCount(); }, 400);
    const channel = supabase.channel(`driver-notification-count-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${userId}` }, () => countScheduler.schedule())
      .subscribe();
    return () => { active = false; countScheduler.cancel(); void supabase?.removeChannel(channel); };
  }, [online, userId]);
  useEffect(() => {
    if (!supabase) { setLoading(false); setProfileLoadError('تعذر الاتصال بالخادم.'); return; }
    if (!online) {
      // Network state starts unknown on mobile. Keep the page skeleton until it
      // resolves so an empty profile is never mistaken for an incomplete one.
      if (!offlineConfirmed) return;
      if (!profileLoaded.current) {
        setLoading(false);
        setProfileLoadError('تعذر تحميل ملف السائق. تحقق من اتصال الإنترنت؛ ستظهر بياناتك عند عودته.');
      }
      return;
    }
    let active = true;
    // Only the very first load shows the skeleton. Later reloads (reconnects, a flapping
    // "internet reachable" flag) happen quietly so the operations screen is never unmounted.
    if (!profileLoaded.current) setLoading(true);
    setProfileLoadError('');
    void Promise.all([
      supabase.from('profiles').select('display_name,avatar_path').eq('id', userId).maybeSingle(),
      supabase.from('driver_profiles').select('phone_e164,age').eq('user_id', userId).maybeSingle(),
    ]).then(async ([account, driver]) => {
      if (!active) return;
      if (account.error || driver.error) throw account.error ?? driver.error;
      const avatarPath = account.data?.avatar_path ?? null;
      const loaded: DriverProfileDraft = {
        name: account.data?.display_name ?? '',
        phone: (driver.data?.phone_e164 ?? '').replace(/^\+963/, ''),
        age: driver.data?.age == null ? '' : String(driver.data.age),
        avatarPath,
        avatarUrl: avatarPath ? peekSignedImageUrl('profile-avatars', avatarPath) : null,
        avatarDraft: null,
      };
      // Show the profile now; the avatar link is signed afterwards instead of holding up the screen.
      setProfile(loaded); setName(loaded.name); setPhone(loaded.phone); setAge(loaded.age);
      profileLoaded.current = true;
      writePersisted(cacheKey(userId, 'driver-profile'), { ...loaded, avatarUrl: null });
      setLoading(false);
      if (avatarPath && !loaded.avatarUrl) {
        const avatar = await signedImageUrl('profile-avatars', avatarPath);
        if (active && avatar) setProfile((current) => current.avatarPath === avatarPath ? { ...current, avatarUrl: avatar } : current);
      }
    }).catch(() => { if (active && !profileLoaded.current) setProfileLoadError('ما قدرنا نحمّل بيانات الملف. أعد المحاولة.'); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [online, offlineConfirmed, profileRefreshKey, userId]);
  useRetryWhile(online && !!profileLoadError, () => setProfileRefreshKey((value) => value + 1));
  const profileComplete = profile.name.trim().length >= 2 && /^9\d{8}$/.test(profile.phone) && Number(profile.age) >= 18 && Number(profile.age) <= 80;
  const goTab = (next: 'home' | 'orders' | 'notifications' | 'profile') => {
    setVisitedTabs((current) => ({ ...current, [next]: true }));
    if (next === 'home' || next === 'orders') setOperationsScreen(next);
    setTab(next); setActiveTabAnimation(next); tabScale.setValue(0.84);
    Animated.spring(tabScale, { toValue: 1, useNativeDriver: true, speed: 22, bounciness: 7 }).start();
  };
  const choosePhoto = async () => {
    const result = await launchPhotoPicker({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.78, exif: false });
    if (!result) return;
    if (result.canceled || !result.assets[0]) return;
    const picked = result.assets[0];
    // A profile photo is shown at most ~120 px wide: 512 px keeps it sharp at a fraction of the size.
    const shrunk = await shrinkPhoto(picked, 512, 0.8);
    const asset = shrunk ? { ...picked, uri: shrunk.uri, mimeType: shrunk.mimeType, fileSize: undefined } : picked;
    if (asset.fileSize && asset.fileSize > 5 * 1024 * 1024) { setMessage('حجم الصورة أكبر من 5 ميغابايت. اختار صورة أصغر.'); return; }
    const mimeType = asset.mimeType?.toLowerCase() ?? 'image/jpeg';
    const extension = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif' } as Record<string, string>)[mimeType];
    if (!extension) { setMessage('اختار صورة JPEG أو PNG أو WebP أو HEIC.'); return; }
    setAvatarDraft({ uri: asset.uri, mimeType, extension }); setMessage('اختيرت الصورة. احفظ الملف الشخصي لتثبيتها.');
  };
  const phoneIsValid = /^9\d{8}$/.test(normalizeSyrianMobile(phone));
  const save = async () => {
    const normalizedPhone = normalizeSyrianMobile(phone);
    const parsedAge = Number(normalizeDigits(age));
    if (name.trim().length < 2) { setMessage('اكتب اسمك الكامل حتى يتعرف عليك الزبون.'); return; }
    if (!phoneIsValid) { setMessage('أدخل رقم موبايل سوري من 9 أرقام يبدأ بـ 9.'); return; }
    if (!Number.isInteger(parsedAge) || parsedAge < 18 || parsedAge > 80) { setMessage('العمر لازم يكون بين 18 و80 سنة.'); return; }
    if (!supabase || !online) { setMessage('حفظ الملف يحتاج اتصالاً بالإنترنت.'); return; }
    setBusy(true); setMessage('');
    let uploadedAvatarPath: string | null = null;
    if (avatarDraft) {
      try {
        const body = await fetch(avatarDraft.uri).then((response) => response.arrayBuffer());
        const path = `${userId}/${newRequestKey()}.${avatarDraft.extension}`;
        const { error } = await supabase.storage.from('profile-avatars').upload(path, body, { contentType: avatarDraft.mimeType, cacheControl: '3600', upsert: false });
        if (error) throw error;
        uploadedAvatarPath = path;
      } catch { setBusy(false); setMessage('ما قدرنا نرفع الصورة. جرّب صورة ثانية.'); return; }
    }
    const { error: accountError } = await supabase.from('profiles').update({ display_name: name.trim(), ...(uploadedAvatarPath ? { avatar_path: uploadedAvatarPath } : {}) }).eq('id', userId);
    if (accountError) {
      if (uploadedAvatarPath) await supabase.storage.from('profile-avatars').remove([uploadedAvatarPath]);
      setBusy(false); setMessage('ما قدرنا نحفظ الاسم والصورة. حاول مرة ثانية.'); return;
    }
    const { error: driverError } = await supabase.from('driver_profiles').update({ phone_e164: `+963${normalizedPhone}`, age: parsedAge }).eq('user_id', userId);
    if (driverError) { setBusy(false); setMessage('انحفظ الاسم والصورة، بس ما قدرنا نحفظ رقم الهاتف والعمر. أعد المحاولة.'); return; }
    let avatarUrl = profile.avatarUrl;
    if (uploadedAvatarPath) {
      avatarUrl = await signedImageUrl('profile-avatars', uploadedAvatarPath);
      if (profile.avatarPath) await supabase.storage.from('profile-avatars').remove([profile.avatarPath]);
    }
    const saved = { name: name.trim(), phone: normalizedPhone, age: String(parsedAge), avatarPath: uploadedAvatarPath ?? profile.avatarPath, avatarUrl, avatarDraft: null };
    writePersisted(cacheKey(userId, 'driver-profile'), { ...saved, avatarUrl: null });
    setProfile(saved); setPhone(normalizedPhone); setAge(String(parsedAge)); setAvatarDraft(null); setBusy(false); setMessage('تم حفظ تعديلات ملفك.'); setEditingProfile(false);
  };
  const avatar = avatarDraft?.uri ?? profile.avatarUrl;
  const avatarImage = avatar ? avatarSource(avatar, avatarDraft ? null : profile.avatarPath) : null;
  const initial = (profile.name.trim()[0] ?? email[0] ?? 'س').toLocaleUpperCase('ar');
  return <SafeAreaView style={s.safe}>
    <View accessibilityRole="main" style={{ flex: 1 }}>
      <View style={s.header}>
        <Pressable onPress={() => goTab('profile')} accessibilityRole="button" accessibilityLabel="فتح الملف الشخصي للسائق" style={s.driverHeaderProfile}>
          <View style={s.driverHeaderAvatar}>{avatarImage ? <Image source={avatarImage} cachePolicy="memory-disk" style={s.avatarImage} contentFit="cover"/> : <Text style={s.accountAvatarLargeText}>{initial}</Text>}</View>
        </Pressable>
        <View style={s.brand}><View style={s.brandMark}><Image source={require('../../assets/images/labbayk-delivery-logo.png')} style={s.brandLogo} contentFit="contain" accessibilityLabel="شعار لَبّيك"/></View><View><Text style={s.brandName}>لَبّيك</Text><Text style={s.brandTag}>مساحة السائق</Text></View></View>
      </View>
      <KeyboardScroll style={s.bodyScroll} contentContainerStyle={s.driverContent} refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={() => void pullRefresh()} tintColor={c.primary} colors={[c.primary]} progressBackgroundColor={c.surface} />}>
        <StaggeredSections transitionKey={`${tab}-${loading ? 'loading' : 'ready'}`} animateSingle>
        {tab === 'home' ? <>
          {loading ? <DriverOperationsSkeleton screen="home"/> : profileLoadError ? <View style={s.driverOnboardingCard}><Text style={s.driverOnboardingTitle}>ما قدرنا نحمّل ملفك</Text><Text style={s.driverOnboardingCopy}>{profileLoadError}</Text><Pressable disabled={!online} onPress={() => { setLoading(true); setProfileRefreshKey((value) => value + 1); }} style={[s.driverOnboardingButton,!online&&s.disabled]} accessibilityRole="button"><Text style={s.driverOnboardingButtonText}>{online?'إعادة المحاولة':'بانتظار الاتصال'}</Text></Pressable></View> : !profileComplete ? <View style={s.driverOnboardingCard}>
            <View style={s.driverOnboardingIcon}><SymbolView name={{ ios: 'person.text.rectangle.fill', android: 'badge', web: 'badge' }} tintColor="#0B1411" size={27}/></View>
            <Text style={s.driverOnboardingStep}>الخطوة الأولى · قبل استقبال الطلبات</Text>
            <Text style={s.driverOnboardingTitle}>كمّل ملف السائق</Text>
            <Text style={s.driverOnboardingCopy}>ضيف اسمك، رقم موبايل سوري، وعمرك. بعدها منفعّل خيار التوفر وبتوصلك طلبات دمشق وريفها.</Text>
            <View style={s.driverOnboardingList}><Text style={s.driverOnboardingListItem}>١  الاسم والبريد الإلكتروني</Text><Text style={s.driverOnboardingListItem}>٢  رقم الموبايل مع نداء سوريا ‎+963</Text><Text style={s.driverOnboardingListItem}>٣  العمر · لازم يكون 18 سنة أو أكثر</Text><Text style={s.driverOnboardingListItem}>٤  صورة شخصية · فيك تضيفها من حسابك</Text></View>
            <Pressable onPress={() => goTab('profile')} style={s.driverOnboardingButton} accessibilityRole="button"><Text style={s.driverOnboardingButtonText}>إكمال ملفي الآن <Text style={s.submitArrow}>←</Text></Text></Pressable>
          </View> : <>
            <View style={s.homeGreeting}><Text style={s.homeGreetingTitle}>مرحباً {profile.name.trim().split(/\s+/)[0] || 'بالسائق'} 👋</Text><Text style={s.homeGreetingSub}>الرادار بيشتغل بس تكون متاح، وبنفتش لك على طلب.</Text></View>
          </>}
        </> : tab === 'orders' ? <>
          <View style={[s.driverPageIntro,{flexDirection:'row',alignItems:'center',justifyContent:'space-between'}]}><Text style={[s.accountPageTitle,{color:c.primary}]}>الطلبات</Text><Pressable disabled={pullRefreshing} onPress={() => void pullRefresh()} style={[s.driverToolbarRefresh, pullRefreshing && s.disabled]} accessibilityRole="button" accessibilityLabel="تحديث طلبات السائق"><SymbolView name={{ ios: 'arrow.clockwise', android: 'refresh', web: 'refresh' }} tintColor={c.primary} size={15}/><Text style={s.driverToolbarRefreshText}>{pullRefreshing ? 'لحظة…' : 'تحديث'}</Text></Pressable></View>
          {loading && <DriverOperationsSkeleton screen="orders"/>}
          {profileLoadError && <View style={[s.driverOnboardingCard,{marginTop:12}]}><Text style={s.driverOnboardingTitle}>ما قدرنا نحمّل بياناتك</Text><Text style={s.driverOnboardingCopy}>{profileLoadError}</Text><Pressable disabled={!online} onPress={() => { setLoading(true); setProfileRefreshKey((value) => value + 1); }} style={[s.driverOnboardingButton,!online&&s.disabled]} accessibilityRole="button"><Text style={s.driverOnboardingButtonText}>{online?'إعادة المحاولة':'بانتظار الاتصال'}</Text></Pressable></View>}
        </> : tab === 'profile' ? <>
          <View style={[s.driverPageIntro,editingProfile&&{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12}]}><View style={{flex:1,minWidth:0}}><Text style={s.accountPageTitle}>ملف السائق</Text><Text style={s.accountPageSubtitle}>الزبون وفريق لَبّيك بيستخدموا هالمعلومات للتواصل.</Text></View>{editingProfile&&<Pressable onPress={() => { setName(profile.name); setPhone(profile.phone); setAge(profile.age); setAvatarDraft(null); setEditingProfile(false); }} style={[s.backNavigation,{alignSelf:'auto',marginBottom:0}]} accessibilityRole="button" accessibilityLabel="العودة إلى الملف الشخصي"><Text style={s.backNavigationText}>رجوع</Text></Pressable>}</View>
          <View style={s.driverProfileCard}>
            {loading ? <View accessibilityRole="progressbar" accessibilityLabel="تحميل الملف الشخصي" style={{gap:15,paddingVertical:8}}><SkeletonBlock width={94} height={94} style={{alignSelf:'center',borderRadius:47}}/><SkeletonBlock width="37%" height={13}/><SkeletonBlock width="100%" height={48} style={{alignSelf:'auto',borderRadius:12}}/><SkeletonBlock width="31%" height={13}/><SkeletonBlock width="100%" height={48} style={{alignSelf:'auto',borderRadius:12}}/><SkeletonBlock width="100%" height={48} style={{alignSelf:'auto',borderRadius:12}}/></View> : profileLoadError ? <View><Text style={s.driverIdentityName}>ما قدرنا نحمّل ملفك</Text><Text style={[s.driverOnboardingCopy,{marginTop:8}]}>{profileLoadError}</Text><Pressable disabled={!online} onPress={() => { setLoading(true); setProfileRefreshKey((value) => value + 1); }} style={[s.driverOnboardingButton,{marginTop:14},!online&&s.disabled]} accessibilityRole="button"><Text style={s.driverOnboardingButtonText}>{online?'إعادة المحاولة':'بانتظار الاتصال'}</Text></Pressable></View> : editingProfile ? <>
              <View style={s.driverPhotoRing}>{avatarImage ? <Image source={avatarImage} cachePolicy="memory-disk" style={s.driverPhotoImage} contentFit="cover" accessibilityLabel="صورة السائق"/> : <Text style={s.driverPhotoInitial}>{initial}</Text>}</View>
              <Pressable onPress={() => void choosePhoto()} disabled={busy} style={s.driverPhotoButton} accessibilityRole="button"><SymbolView name={{ ios: 'camera.fill', android: 'photo_camera', web: 'photo_camera' }} tintColor={c.primary} size={16}/><Text style={s.driverPhotoButtonText}>{avatar ? 'تغيير الصورة' : 'إضافة صورة شخصية'}</Text></Pressable>
              <Text style={[s.label,s.driverRightText]}>الاسم الكامل</Text><TextInput value={name} onChangeText={setName} maxLength={120} textAlign="right" placeholder="الاسم كما يظهر للزبائن" placeholderTextColor={c.muted} style={s.driverInput} accessibilityLabel="الاسم الكامل للسائق"/>
              {email.includes('@') ? <><Text style={[s.label,s.driverRightText]}>البريد الإلكتروني</Text><View style={[s.driverReadOnlyField,s.driverRightContent]}><Text selectable style={s.driverEmailText}>{email}</Text><Text style={s.driverFieldHint}>بريد تسجيل الدخول · غير قابل للتعديل</Text></View></> : null}<View style={{ marginTop: 12 }}><LoginPhoneCard palette={c} /></View>
              <Text style={[s.label,s.driverRightText]}>رقم الموبايل السوري <Text style={s.driverRequired}>إلزامي</Text></Text><View style={s.driverPhoneRow}><TextInput value={formatSyrianMobile(phone)} onChangeText={(value) => setPhone(normalizeSyrianMobile(value))} keyboardType="phone-pad" maxLength={12} textAlign="right" placeholder="0944 123 456" placeholderTextColor={c.muted} style={s.driverPhoneInput} accessibilityLabel="رقم الموبايل السوري"/></View>
              <Text style={s.label}>العمر <Text style={s.driverRequired}>إلزامي · 18 سنة أو أكثر</Text></Text><TextInput value={age} onChangeText={(value) => setAge(normalizeDigits(value).slice(0, 2))} keyboardType="number-pad" maxLength={2} textAlign="right" placeholder="العمر بالسنوات" placeholderTextColor={c.muted} style={s.driverInput} accessibilityLabel="عمر السائق"/>
              <Pressable disabled={busy || loading || !phoneIsValid} onPress={() => void save()} style={[s.driverSaveButton, (busy || loading || !phoneIsValid) && s.disabled]} accessibilityRole="button"><Text style={s.driverSaveButtonText}>{busy ? 'عم نحفظ بياناتك…' : 'حفظ التعديلات'}</Text></Pressable>
            </> : <>
              <View style={s.driverIdentityRow}>
                <View style={s.driverIdentityAvatar}>{avatarImage ? <Image source={avatarImage} cachePolicy="memory-disk" style={s.driverPhotoImage} contentFit="cover" accessibilityLabel="صورة السائق"/> : <Text style={s.driverPhotoInitial}>{initial}</Text>}</View>
                <View style={s.driverIdentityCopy}><Text style={s.driverIdentityName} numberOfLines={2}>{profile.name || 'أضف اسمك'}</Text><Text selectable style={[s.driverIdentityEmail,{writingDirection:'ltr',textAlign:Platform.OS==='android'?'left':'right'}]}>{ltrText(email)}</Text><Text selectable style={[s.driverIdentityEmail,{writingDirection:'ltr',textAlign:Platform.OS==='android'?'left':'right'}]}>{profile.phone ? ltrPhone(formatSyrianMobile(profile.phone)) : 'غير مضاف'}</Text></View>
              </View>
              <Pressable onPress={() => { setName(profile.name); setPhone(profile.phone); setAge(profile.age); setAvatarDraft(null); setEditingProfile(true); }} style={[s.profileSectionAction,s.profileSectionActionPrimary]} accessibilityRole="button"><Text style={[s.profileSectionActionText,s.profileSectionActionTextPrimary]}>تعديل الملف الشخصي</Text><SymbolView name={{ ios: 'pencil', android: 'edit', web: 'edit' }} tintColor={theme === 'light' ? '#17210F' : c.background} size={17}/></Pressable>
            </>}
          </View>
          {!editingProfile&&<>
            <View style={s.profileSectionCard}><View style={[s.profileSectionHeading,{flexDirection:'row'}]}><Text style={[s.profileSectionTitle,{flex:0}]}>المظهر</Text><View style={s.profileHeadingIcon}><SymbolView name={{ ios: 'circle.lefthalf.filled', android: 'contrast', web: 'contrast' }} tintColor={c.primary} size={21}/></View></View><Pressable onPress={onToggleTheme} accessibilityRole="switch" accessibilityState={{ checked: theme === 'dark' }} accessibilityLabel={theme === 'dark' ? 'تفعيل الوضع الفاتح' : 'تفعيل الوضع الداكن'} style={{ minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8 }}><View style={s.profileThemeCopy}><Text style={s.profileThemeTitle}>الوضع {theme === 'dark' ? 'الداكن' : 'الفاتح'}</Text><Text style={s.profileThemeHint}>التبديل إلى الوضع {theme === 'dark' ? 'الفاتح' : 'الداكن'}</Text></View><View style={{ width: 52, height: 30, borderRadius: 15, backgroundColor: theme === 'dark' ? '#779C38' : c.border, justifyContent: 'center' }}><View style={{ position: 'absolute', left: theme === 'dark' ? 25 : 3, top: 3, width: 24, height: 24, borderRadius: 12, backgroundColor: '#F5F5F5' }}/></View></Pressable></View>
            <View style={{ height: 12 }} />
            <PushStatusCard userId={userId} />
            <AppExtrasSection theme={theme} role="driver" onShowGuide={onShowGuide}/>
            <LegalLinksSection theme={theme}/>
            <Pressable onPress={onSignOut} style={[s.profileLogout,{marginTop:64}]} accessibilityRole="button"><SymbolView name={{ ios: 'rectangle.portrait.and.arrow.right', android: 'logout', web: 'logout' }} tintColor={c.danger} size={18}/><Text style={s.profileLogoutText}>تسجيل الخروج</Text></Pressable>
            <Text style={s.versionStamp}>{buildStamp}</Text>
          </>}
        </> : null}
        </StaggeredSections>
        {(visitedTabs.home || visitedTabs.orders) && !loading && !profileLoadError && (operationsScreen === 'orders' || profileComplete) && <View style={tab === 'home' || tab === 'orders' ? undefined : s.hidden}>
          {tab === 'home' && <PushWarning userId={userId} onOpen={() => goTab('profile')} />}
          <DriverOperations key={userId} onRegisterRefresh={registerRefresh} userId={userId} screen={operationsScreen} isActive={tab === 'home' || tab === 'orders'} profileComplete={profileComplete} onCompleteProfile={() => goTab('profile')} onOpenOrders={() => goTab('orders')}/>
        </View>}
        {tab === 'notifications' && <View style={s.driverPageIntro}><Text style={s.accountPageTitle}>التنبيهات</Text><Text style={s.accountPageSubtitle}>اضغط عليه لتفتح الطلب.</Text></View>}
        {visitedTabs.notifications && <View style={tab === 'notifications' ? undefined : s.hidden}><EntranceSection transitionKey="notifications"><NotificationBoundary><NotificationInbox userId={userId} standalone active={tab === 'notifications'} onUnreadCountChange={setNotificationCount} onOpenOrder={() => goTab('orders')}/></NotificationBoundary></EntranceSection></View>}
      </KeyboardScroll>
      <View style={s.driverFooter}>{([{ key: 'home', label: 'الرئيسية', ios: 'house.fill', android: 'home' }, { key: 'orders', label: 'الطلبات', ios: 'shippingbox.fill', android: 'local_shipping' }, { key: 'notifications', label: 'التنبيهات', ios: 'bell.fill', android: 'notifications' }, { key: 'profile', label: 'حسابي', ios: 'person.crop.circle.fill', android: 'person' }] as const).map(({ key, label, ios, android }) => <Pressable key={key} accessibilityRole="button" accessibilityLabel={key === 'notifications' && notificationCount > 0 ? `${label}، ${notificationCount} تنبيه غير مقروء` : label} accessibilityState={{ selected: tab === key }} onPress={() => goTab(key)} style={[s.driverFooterButton, tab === key && s.driverFooterButtonActive]}><View style={s.driverFooterIconWrap}><Animated.View style={[s.footerIcon, { transform: [{ scale: activeTabAnimation === key ? tabScale : 1 }] }]}><SymbolView name={{ ios, android, web: android }} tintColor={tab === key ? (theme === 'light' ? '#17210F' : c.background) : c.muted} size={20}/></Animated.View>{key==='notifications'&&notificationCount>0?<View style={s.driverTabBadge}><Text style={s.driverTabBadgeText}>{notificationCount>99?'99+':notificationCount}</Text></View>:null}</View><Text style={[s.driverFooterLabel, tab === key && s.driverFooterLabelActive]}>{label}</Text></Pressable>)}</View>
    </View>
  </SafeAreaView>;
}

function SignedInHome({ bootShell, userId, email, accountCreatedAt, inviteToken, openOrderId, onSignOut, theme, onToggleTheme, onRegisterBackAction }: { bootShell: BootShell; userId: string; email: string; accountCreatedAt?: string; inviteToken?: string; openOrderId?: string; onSignOut: () => void; theme: 'dark' | 'light'; onToggleTheme: () => void; onRegisterBackAction: (action: (() => boolean) | null) => void }) {
  const online = useInternetAvailable();
  const [reviewStatus, setReviewStatus] = useState<string | null>(null);
  const [roles, setRoles] = useState<string[]>([]);
  const [roleTick, setRoleTick] = useState(0);
  useEffect(() => onRoleRefresh(() => setRoleTick((tick) => tick + 1)), []);
  const [checked, setChecked] = useState(false);
  const serverChecked = useRef(false);
  // The server could not confirm the role (weak connection, busy server): ask again by itself. Without this a
  // driver opening the app for the first time on this phone during an outage stayed on the customer screens.
  const [roleCheckFailed, setRoleCheckFailed] = useState(false);
  useRetryWhile(online && roleCheckFailed, () => setRoleTick((tick) => tick + 1));
  // The role this account had on this device before this launch (null = first sign-in here). Used only to
  // decide whether the role intro is new for this person; people who already used the app don't get it.
  const [priorRole, setPriorRole] = useState<{ loaded: boolean; role: OnboardingRole | 'admin' | null }>({ loaded: false, role: null });
  const [guideRole, setGuideRole] = useState<OnboardingRole | null>(null);
  // Route instantly from the last known role, then confirm with the server in the background.
  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(`labbayk-role-${userId}`).then((raw) => {
      let previous: OnboardingRole | 'admin' | null = null;
      try {
        const cached = raw ? JSON.parse(raw) as { reviewStatus?: string | null; roles?: string[] } : null;
        if (cached && Array.isArray(cached.roles)) {
          previous = cached.roles.includes('super_admin') ? 'admin' : cached.reviewStatus === 'approved' ? 'driver' : 'customer';
          if (active && !serverChecked.current) { setReviewStatus(cached.reviewStatus ?? null); setRoles(cached.roles); setChecked(true); }
        }
      } catch { /* ignore a corrupt cache */ }
      if (active) setPriorRole({ loaded: true, role: previous });
    }).catch(() => { if (active) setPriorRole({ loaded: true, role: null }); });
    return () => { active = false; };
  }, [userId]);
  const currentRole: OnboardingRole | 'admin' | null = !checked ? null : roles.includes('super_admin') ? 'admin' : reviewStatus === 'approved' ? 'driver' : 'customer';
  const openedShell: BootShell | null = checked ? (roles.includes('super_admin') ? 'admin' : 'app') : null;
  useEffect(() => { if (openedShell) void AsyncStorage.setItem(bootShellKey, openedShell).catch(() => undefined); }, [openedShell]);
  // The intro shows once, right after sign-in, to people it is new for:
  // - customers whose account was just created (within ACCOUNT_IS_NEW_DAYS), not existing customers on a new phone;
  // - drivers the first time they open the driver space after approval.
  // Admin accounts never get it. Anyone can replay it from «كيفية استخدام التطبيق».
  useEffect(() => {
    if (!priorRole.loaded || !currentRole || currentRole === 'admin') return;
    // Driver applicants (invite link or a pending review) use the customer screens for now; the customer
    // intro is not about them, and they get the driver intro once approved.
    if (currentRole === 'customer' && (inviteToken || reviewStatus)) return;
    const role = currentRole;
    let active = true;
    void isOnboardingDone(role).then((done) => {
      if (!active || done) return;
      const alreadyKnowsApp = role === 'customer' ? !isNewAccount(accountCreatedAt, Date.now()) : priorRole.role === role;
      if (alreadyKnowsApp) { void markOnboardingDone(role); return; }
      setGuideRole(role);
    });
    return () => { active = false; };
  }, [currentRole, priorRole, inviteToken, reviewStatus, accountCreatedAt]);
  const closeGuide = () => {
    if (guideRole) void markOnboardingDone(guideRole);
    setGuideRole(null);
  };
  useEffect(() => { void ensureAndroidAlertChannels(); }, []);
  useEffect(() => {
    let active = true;
    // A web device that already allowed notifications renews itself once a day; a new one needs the button.
    if (Platform.OS === 'web') { void refreshPushRegistrationIfDue(userId); return; }
    void hasRegisteredPushToken(userId).then((registered) => {
      if (!active || registered) return;
      void enablePushNotifications(userId);
    });
    return () => { active = false; };
  }, [userId]);
  // A registration that failed (nearly always a weak connection) is tried again by itself, with longer waits each time.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const loop = createPushRetryLoop({ tryAgain: () => { void enablePushNotifications(userId, false); } });
    const unsubscribe = subscribePushStatus(userId, (status) => loop.onStatus(status));
    loop.onStatus(peekPushStatus(userId));
    const appState = AppState.addEventListener('change', (state) => { if (state === 'active') loop.onAppOpened(peekPushStatus(userId)); });
    return () => { loop.stop(); unsubscribe(); appState.remove(); };
  }, [userId]);
  useEffect(() => {
    if (!supabase || !online) return;
    let active = true;
    void (async () => {
      try {
        // One shared request answers this together with the name and the unread count.
        // A role change (roleTick) always asks the server again.
        const boot = await loadAppBoot(userId, roleTick > 0);
        let next: { reviewStatus: string | null; roles: string[] } | null = boot.ok ? { reviewStatus: boot.boot.reviewStatus, roles: boot.boot.roles } : null;
        if (!boot.ok && boot.missing) {
          // A database without the combined function yet: the two reads used before.
          const [{ data: driver, error: driverError }, { data: roleRows, error: rolesError }] = await Promise.all([
            supabase!.from('driver_profiles').select('review_status').eq('user_id', userId).maybeSingle(),
            supabase!.from('user_roles').select('role').eq('user_id', userId),
          ]);
          if (!driverError && !rolesError) next = { reviewStatus: driver?.review_status ?? null, roles: roleRows?.map((row) => row.role) ?? [] };
        }
        // A failed lookup must not demote anyone: it keeps what we knew, and is asked again shortly.
        if (active) setRoleCheckFailed(!next);
        if (active && next) {
          serverChecked.current = true;
          setReviewStatus(next.reviewStatus); setRoles(next.roles);
          void AsyncStorage.setItem(`labbayk-role-${userId}`, JSON.stringify(next)).catch(() => undefined);
        }
      } finally { if (active) setChecked(true); }
    })();
    return () => { active = false; };
  }, [online, userId, roleTick]);
  if (supabase && online && !checked) return <BootSkeleton shell={bootShell} />;
  if (roles.includes('super_admin')) return <AdminWorkspace userId={userId} email={email} onSignOut={onSignOut} theme={theme} onToggleTheme={onToggleTheme} onRegisterBackAction={onRegisterBackAction}/>;
  const guide = guideRole ? <OnboardingFlow key={guideRole} role={guideRole} visible theme={theme} onDone={closeGuide} /> : null;
  if (reviewStatus !== 'approved') return <><CustomerHome key={inviteToken ?? 'customer-home'} userId={userId} email={email} inviteToken={inviteToken} openOrderId={openOrderId} showDriverFlow={!!inviteToken || !!reviewStatus} driverStatus={reviewStatus} onDriverApplied={() => { setReviewStatus((current) => current ?? 'pending'); setRoleTick((tick) => tick + 1); }} onSignOut={onSignOut} theme={theme} onToggleTheme={onToggleTheme} onShowGuide={() => setGuideRole('customer')} onRegisterBackAction={onRegisterBackAction}/>{guide}</>;
  return <><DriverWorkspace userId={userId} email={email} onSignOut={onSignOut} theme={theme} onToggleTheme={onToggleTheme} onShowGuide={() => setGuideRole('driver')}/>{guide}</>;
}

type AdminMobileOrder = Pick<Database['public']['Tables']['orders']['Row'], 'accepted_at'|'id'|'customer_id'|'address_id'|'delivered_at'|'delivery_proof_path'|'purchase_amount_minor'|'request_text'|'status'|'delivery_fee_minor'|'delivery_quote_set_at'|'driver_id'|'created_at'|'cash_collected_minor'|'delivery_note'|'loyalty_discount_minor'|'shopping_admin_alerted_at'|'delivery_admin_alerted_at'> & { is_urgent?: boolean; archived?: boolean };
type AdminMobileDriver = Pick<Database['public']['Tables']['driver_profiles']['Row'], 'user_id'|'vehicle_description'>;

// Strip the old optional shop preference from historical orders without showing it again.
const splitPickup = (text: string) => { const match = text.match(/^الشراء من: .*\n([\s\S]*)$/); return { body: orderTextInPounds(match ? match[1].trim() : text) }; };
type AdminAddress = Pick<Database['public']['Tables']['addresses']['Row'], 'id' | 'label' | 'street' | 'city' | 'neighborhood' | 'building' | 'landmark' | 'contact_phone'>;
type CachedImage = { path: string; url: string; key: string };
/** Remote avatars get a stable cache key so the photo is downloaded once; local drafts don't. */
const avatarSource = (uri: string, path: string | null) => path && !uri.startsWith('file:') && !uri.startsWith('blob:') && !uri.startsWith('data:') ? { uri, cacheKey: imageCacheKey('profile-avatars', path) } : { uri };
/** Order photos with cached listing + signed URLs; renders instantly when this order was seen before. */
function useOrderImages(bucket: 'order-images' | 'delivery-proofs', orderId: string, enabled = true, proofPath?: string | null) {
  const online = useInternetAvailable();
  const fromCache = () => {
    const paths = bucket === 'delivery-proofs' && proofPath ? [proofPath] : peekOrderImagePaths(bucket, orderId);
    if (!paths) return null;
    const images = paths.flatMap((path) => { const url = peekSignedImageUrl(bucket, path); return url ? [{ path, url, key: imageCacheKey(bucket, path) }] : []; });
    return images.length === paths.length ? images : null;
  };
  const [images, setImages] = useState<CachedImage[] | null>(fromCache);
  useEffect(() => {
    if (!enabled || !online) return;
    let active = true;
    void (async () => {
      const paths = bucket === 'delivery-proofs' && proofPath ? [proofPath] : await listOrderImagePaths(bucket, orderId);
      if (!active) return;
      if (!paths) { setImages((current) => current ?? []); return; }
      const urls = paths.length ? await signedImageUrls(bucket, paths) : {};
      if (active) setImages(paths.flatMap((path) => urls[path] ? [{ path, url: urls[path], key: imageCacheKey(bucket, path) }] : []));
    })().catch(() => { if (active) setImages((current) => current ?? []); });
    return () => { active = false; };
  }, [bucket, enabled, online, orderId, proofPath]);
  return images;
}

type ReceiptData = { storeName?: string; id: string; createdAt: string | null; deliveredAt: string | null; deliveryProofPath?: string | null; request: string; address: Pick<Address, 'label' | 'contact_phone' | 'neighborhood' | 'city'> | null; purchase: number | null; fee: number; feeDiscount?: number; collected: number | null; note: string | null; driverName?: string; customerName?: string };
// A paper-style receipt for a finished order. Commission is read here (admins from the settlement, drivers from their own wallet).
function CustomerHomeSkeleton() {
  return <View style={{ gap: 14, marginTop: 4 }} accessibilityLabel="عم نحمّل الصفحة">
    <SkeletonBlock width="100%" height={84} style={{ borderRadius: 20, alignSelf: 'stretch' }} />
    <SkeletonBlock width="100%" height={380} style={{ borderRadius: 20, alignSelf: 'stretch' }} />
    <SkeletonBlock width="100%" height={200} style={{ borderRadius: 24, alignSelf: 'stretch' }} />
  </View>;
}

function FilterSheet({ title, options, value, onSelect, onClose }: { title: string; options: { key: string; label: string; sub?: string; initial?: string }[]; value: string; onSelect: (key: string) => void; onClose: () => void }) {
  const { colors: color } = useMobileTheme();
  const insets = useSafeAreaInsets();
  return <Modal visible transparent statusBarTranslucent navigationBarTranslucent animationType="slide" onRequestClose={onClose}>
    <Pressable style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' }} onPress={onClose} accessibilityLabel="إغلاق">
      <Pressable onPress={() => {}} style={{ backgroundColor: color.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderTopWidth: 1, borderColor: color.border, paddingHorizontal: 18, paddingTop: 12, paddingBottom: 26 + insets.bottom, maxHeight: '75%' }}>
        <View style={{ alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: color.border, marginBottom: 8 }} />
        <Text style={{ color: color.text, fontSize: 20, fontWeight: '900', textAlign: 'left', marginBottom: 6 }}>{title}</Text>
        <ScrollView>
          {options.map((option, index) => { const on = option.key === value; return <Pressable key={option.key} onPress={() => { onSelect(option.key); onClose(); }} accessibilityRole="radio" accessibilityState={{ selected: on }} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, borderTopWidth: index ? 1 : 0, borderTopColor: color.border }}>
            <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: on ? color.primary : color.border, alignItems: 'center', justifyContent: 'center' }}>{on ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color.primary }} /> : null}</View>
            {option.initial ? <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: color.raised, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: color.primary, fontSize: 14, fontWeight: '900' }}>{option.initial}</Text></View> : null}
            <Text numberOfLines={1} style={{ flex: 1, color: on ? color.primary : color.text, fontSize: 16, fontWeight: on ? '900' : '700', textAlign: 'left' }}>{option.label}</Text>
            {option.sub ? <Text style={{ color: color.muted, fontSize: 13, fontWeight: '700' }}>{option.sub}</Text> : null}
          </Pressable>; })}
        </ScrollView>
      </Pressable>
    </Pressable>
  </Modal>;
}

function CancelReasonSheet({ target, busy, warning, quickReasons, ask, onClose, onConfirm }: { target: { id: string; label: string } | null; busy: boolean; warning?: string; quickReasons?: string[]; ask?: string; onClose: () => void; onConfirm: (reason: string) => void }) {
  const { colors: color } = useMobileTheme();
  const insets = useSafeAreaInsets();
  const light = color.primary === '#343A32';
  const [reason, setReason] = useState('');
  const [focused, setFocused] = useState(false);
  const targetId = target?.id;
  useEffect(() => { if (targetId) setReason(''); }, [targetId]);
  const ready = reason.trim().length >= 5;
  const danger = light ? '#B42318' : '#FF8A8A';
  return <Modal visible={!!target} transparent statusBarTranslucent navigationBarTranslucent animationType="slide" onRequestClose={() => { if (!busy) onClose(); }}>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}>
      <Pressable style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' }} onPress={() => { if (!busy) onClose(); }} accessibilityLabel="إغلاق">
        <Pressable onPress={() => {}} style={{ backgroundColor: color.surface, borderTopLeftRadius: 30, borderTopRightRadius: 30, borderWidth: 1, borderColor: color.border, paddingHorizontal: 18, paddingTop: 12, paddingBottom: 26 + insets.bottom, maxHeight: '90%' }}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 8 }}>
          <View style={{ width: 44, height: 5, borderRadius: 3, backgroundColor: color.border, alignSelf: 'center', marginBottom: 6 }} />
          <Text style={{ color: quickReasons ? danger : color.text, fontSize: 23, fontWeight: '900', textAlign: 'right' }}>إلغاء الطلب</Text>
          <Text numberOfLines={1} style={{ color: color.muted, fontSize: 14, textAlign: 'right' }}>{target?.label}</Text>
          <Text style={{ color: color.text, fontSize: 14, fontWeight: '900', textAlign: 'right', marginTop: 4 }}>{ask ?? (quickReasons ? 'ليش عم تلغيه؟ (بيوصل للزبون)' : 'اكتب سبب الإلغاء')} <Text style={{ color: danger }}>*</Text></Text>
          {quickReasons ? <View style={{ direction: 'rtl', flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{quickReasons.map((item) => { const on = reason.trim() === item; return <Pressable key={item} disabled={busy} onPress={() => setReason(item)} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ minHeight: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: on ? color.primary : color.border, backgroundColor: on ? color.primary : color.raised, justifyContent: 'center' }}><Text style={{ color: on ? color.background : color.text, fontSize: 13, fontWeight: '800' }}>{item}</Text></Pressable>; })}</View> : null}
          <TextInput value={reason} onChangeText={setReason} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} multiline editable={!busy} maxLength={300} placeholder={quickReasons ? 'اكتب السبب هون… (5 أحرف عالأقل)' : 'اكتب السبب هون…'} placeholderTextColor={color.muted} style={{ minHeight: 96, borderRadius: 16, borderWidth: 1, borderColor: ready || focused ? color.primary : color.border, backgroundColor: color.raised, color: color.text, paddingHorizontal: 12, paddingTop: 12, paddingBottom: 12, textAlign: 'right', textAlignVertical: 'top', fontSize: 15 }} accessibilityLabel="سبب الإلغاء" />
          <Text style={{ color: color.muted, fontSize: 12, textAlign: 'right' }}>{ready ? ' ' : 'السبب إجباري (5 أحرف على الأقل)'}</Text>
          {warning ? <View style={{ backgroundColor: light ? '#FFF3D6' : '#2A2216', borderColor: light ? '#E9C77A' : '#5A4620', borderWidth: 1, borderRadius: 14, padding: 10 }}><Text style={{ color: light ? '#7A5200' : '#F5C062', fontSize: 13, textAlign: 'right', lineHeight: 20 }}>{warning}</Text></View> : null}
          <Pressable disabled={!ready || busy} onPress={() => onConfirm(reason.trim())} accessibilityRole="button" accessibilityState={{ disabled: !ready || busy, busy }} style={{ minHeight: 52, borderRadius: 18, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E5484D', opacity: ready ? 1 : 0.4, marginTop: 4 }}>{busy ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}<Text style={{ color: '#FFFFFF', fontSize: 18, fontWeight: '900' }}>{busy ? 'لحظة…' : 'تأكيد الإلغاء'}</Text></Pressable>
          <Pressable disabled={busy} onPress={onClose} accessibilityRole="button" style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: light ? '#365600' : '#B7FF30', fontSize: 16, fontWeight: '900' }}>رجوع، لا تلغي</Text></Pressable>
          </ScrollView>
        </Pressable>
      </Pressable>
    </KeyboardAvoidingView>
  </Modal>;
}

function OrderReceipt({ data, admin = false, customer = false }: { data: ReceiptData; admin?: boolean; customer?: boolean }) {
  const ink = '#1B241E'; const muted = '#6B756D'; const line = '#DAD8CC'; const good = '#0F7A52'; const bad = '#B3341F';
  const rowDirection = 'row' as const;
  const textSide = 'right' as const;
  const { body } = splitPickup(data.request);
  const feeDiscount = Math.min(data.fee, data.feeDiscount ?? 0);
  const expected = (data.purchase ?? 0) + data.fee - feeDiscount;
  const diff = data.collected === null ? 0 : data.collected - expected;
  const minutes = data.createdAt && data.deliveredAt ? Math.max(1, Math.round((Date.parse(data.deliveredAt) - Date.parse(data.createdAt)) / 60000)) : null;
  const row = (label: string, value: string, opts: { big?: boolean; tint?: string } = {}) => <View key={label} style={{ ...(admin ? { direction: 'rtl' as const } : {}), flexDirection: rowDirection, justifyContent: 'space-between', gap: 10, paddingVertical: opts.big ? 4 : 2 }}><Text style={{ color: opts.big ? ink : muted, fontSize: opts.big ? 15.5 : 13.5, fontWeight: opts.big ? '900' : '500', textAlign: textSide, writingDirection: 'rtl' }}>{label}</Text><Text style={{ color: opts.tint ?? ink, fontSize: opts.big ? 15.5 : 13.5, fontWeight: '800', ...(admin ? { textAlign: 'left' as const, writingDirection: 'ltr' as const } : {}) }}>{value}</Text></View>;
  const money = moneyText;
  const section = { borderTopWidth: 1, borderTopColor: line, paddingTop: 10, marginTop: 10, gap: 2 } as const;
  const recipientLabel = data.address?.label.trim();
  const recipientPhone = data.address?.contact_phone.trim();
  return <View accessibilityLabel={`إيصال الطلب ${data.id.slice(0, 6)}`} style={{ backgroundColor: '#F6F4EC', borderRadius: 18, padding: 16 }}>
    <View style={{ ...(admin ? { direction: 'rtl' as const } : {}), flexDirection: rowDirection, justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: ink, fontSize: 16, fontWeight: '900', textAlign: textSide }}>طلب #{data.id.slice(0, 6)}</Text>
        {data.deliveredAt ? <Text style={{ color: muted, fontSize: 13, fontWeight: '700', lineHeight: 20, textAlign: textSide, writingDirection: 'rtl' }}>{shortDateTimeFormatter.format(new Date(data.deliveredAt))}</Text> : null}
        {minutes !== null ? <Text style={{ color: muted, fontSize: 12, lineHeight: 19, textAlign: textSide, writingDirection: 'rtl' }}>استغرق {minutes} د من الطلب للتسليم</Text> : null}
      </View>
      <View style={{ borderWidth: 1.5, borderColor: good, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 }}><Text style={{ color: good, fontSize: 11.5, fontWeight: '900' }}>تم التسليم</Text></View>
    </View>
    {!admin && (recipientLabel || recipientPhone) ? <View style={{ backgroundColor: '#E9F3E8', borderColor: '#C8DDC5', borderWidth: 1, borderRadius: 12, padding: 11, marginTop: 11, gap: 3 }}>
      <Text style={{ color: good, fontSize: 12.5, fontWeight: '800', textAlign: 'right' }}>صاحب الطلب</Text>
      {recipientLabel ? <Text style={{ color: ink, fontSize: 15, fontWeight: '900', textAlign: 'right' }}>{recipientLabel}</Text> : null}
      {recipientPhone ? <Text style={{ color: muted, fontSize: 13, fontWeight: '700', textAlign: 'right' }}>رقم التواصل: <Text style={{ writingDirection: 'ltr' }}>{ltrPhone(recipientPhone)}</Text></Text> : null}
    </View> : null}
    <View style={section}>
      <Text style={{ color: ink, fontSize: 14.5, fontWeight: '800', lineHeight: 22, textAlign: textSide }}>{body}</Text>
      {data.storeName ? <Text style={{ color: muted, fontSize: 12.5, textAlign: textSide }}>المتجر: 🏪 {data.storeName}</Text> : null}
      {!customer ? <Text style={{ color: muted, fontSize: 12.5, textAlign: textSide }}>إلى: {data.address ? `${data.address.neighborhood}، ${data.address.city}` : '—'}</Text> : null}
      {customer && data.driverName ? <Text style={{ color: muted, fontSize: 12.5, textAlign: textSide }}>السائق: {data.driverName}</Text> : null}
      {admin && (data.driverName || data.customerName) ? <View style={{ direction: 'rtl', flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginTop: 4 }}><Text style={{ color: muted, fontSize: 12.5, textAlign: 'right', writingDirection: 'rtl' }}>الزبون: <Text style={{ color: good, fontWeight: '900' }}>{data.customerName ?? '—'}</Text></Text><Text style={{ color: muted, fontSize: 12.5, textAlign: 'left', writingDirection: 'rtl' }}>السائق: {data.driverName ?? '—'}</Text></View> : null}
    </View>
    <View style={section}>
      {row(customer ? 'قيمة المشتريات' : 'المشتريات (دفعها السائق)', data.purchase === null ? '—' : poundsText(data.purchase))}
      {row('أجرة التوصيل قبل الخصم', poundsText(data.fee))}
      {feeDiscount > 0 ? row(isFreeDelivery(data.fee, feeDiscount) ? 'هدية لَبّيك: توصيل ببلاش' : 'خصم على التوصيل', '− ' + poundsText(feeDiscount), { tint: good }) : null}
      {feeDiscount > 0 ? row('أجرة التوصيل بعد الخصم', poundsText(data.fee - feeDiscount)) : null}
      {row(customer ? 'المجموع' : 'المطلوب من الزبون', money(expected), { big: true })}
      {!customer ? row('المستلم فعلياً', data.collected === null ? 'لم يُسجَّل' : money(data.collected)) : null}
      {!customer && data.collected !== null && diff > 0 ? row('إكرامية', '+ ' + money(diff), { tint: good }) : null}
      {!customer && data.collected !== null && diff < 0 ? row('نقص عن المطلوب', '− ' + money(-diff), { tint: bad }) : null}
    </View>
    {data.deliveryProofPath === null && !data.note ? null : <View style={section}>
      {data.deliveryProofPath === null ? null : <AdminImageStrip orderId={data.id} bucket="delivery-proofs" proofPath={data.deliveryProofPath} size={84} emptyText="ما في صورة تسليم لهذا الطلب." />}
      {data.note ? <Text style={{ color: muted, fontSize: 12.5, lineHeight: 20, textAlign: 'right' }}>ملاحظة: {data.note}</Text> : null}
    </View>}
  </View>;
}
/** The full paper receipt of an order in a sheet. One look for every role; each passes its own data. */
function ReceiptModal({ visible, onClose, data, admin = false, customer = false }: { visible: boolean; onClose: () => void; data: ReceiptData; admin?: boolean; customer?: boolean }) {
  const insets = useSafeAreaInsets();
  if (!visible) return null;
  return <Modal transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
    <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(5,12,8,0.72)' }}>
      <Pressable onPress={onClose} accessibilityLabel="إغلاق الفاتورة" style={{ flex: 1 }} />
      <View style={{ maxHeight: '92%', backgroundColor: '#0F1A13', borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 18 + insets.bottom }}>
        <View style={{ alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: '#2C4034', marginBottom: 10 }} />
        <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 6 }}>
          <OrderReceipt data={data} admin={admin} customer={customer} />
          <Pressable onPress={onClose} accessibilityRole="button" style={{ minHeight: 50, borderRadius: 16, backgroundColor: '#B7FF30', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#0B1411', fontSize: 15.5, fontWeight: '900' }}>تمام</Text></Pressable>
        </ScrollView>
      </View>
    </View>
  </Modal>;
}
/** «🧾 شوف الفاتورة»: opens the receipt sheet. */
function ReceiptButton({ data, admin = false, customer = false, compact = false }: { data: ReceiptData; admin?: boolean; customer?: boolean; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  return <>
    <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={`شوف فاتورة الطلب ${data.id.slice(0, 6)}`} style={{ minHeight: compact ? 40 : 50, borderRadius: compact ? 13 : 15, borderWidth: 1.5, borderColor: '#3D5A45', backgroundColor: '#1F2E24', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 }}><Text style={{ color: '#B7FF30', fontSize: compact ? 13 : 14.5, fontWeight: '900' }}>🧾 شوف الفاتورة</Text></Pressable>
    <ReceiptModal visible={open} onClose={() => setOpen(false)} data={data} admin={admin} customer={customer} />
  </>;
}
function AdminOrderThumb({ orderId, bucket = 'order-images', proofPath }: { orderId: string; bucket?: 'order-images' | 'delivery-proofs'; proofPath?: string | null }) {
  const { colors: c } = useMobileTheme();
  const images = useOrderImages(bucket, orderId, true, proofPath);
  if (!images?.length) return null;
  return <View style={{ width: 68, height: 68 }}>
    <Image source={{ uri: images[0].url, cacheKey: images[0].key }} style={{ width: 68, height: 68, borderRadius: 15, backgroundColor: c.raised }} contentFit="cover" cachePolicy="memory-disk" recyclingKey={images[0].key} transition={120} />
    {images.length > 1 && <View style={{ position: 'absolute', bottom: -5, left: -5, backgroundColor: c.primary, borderRadius: 9, paddingHorizontal: 6, minHeight: 18, justifyContent: 'center' }}><Text style={{ color: c.background, fontSize: 10.5, fontWeight: '900' }}>{images.length}</Text></View>}
  </View>;
}

function AdminImageStrip({ orderId, bucket = 'order-images', proofPath, size = 64, emptyText, compact = false }: { orderId: string; bucket?: 'order-images' | 'delivery-proofs'; proofPath?: string | null; size?: number; emptyText?: string; compact?: boolean }) {
  const { colors: c } = useMobileTheme();
  const images = useOrderImages(bucket, orderId, true, proofPath);
  const [open, setOpen] = useState<CachedImage | null>(null);
  if (images === null) return <View style={{ flexDirection: 'row-reverse' }}><SkeletonBlock width={compact ? '100%' : size} height={compact ? 76 : size} style={{ alignSelf: 'auto', borderRadius: 12 }} /></View>;
  if (!images.length) return emptyText ? <Text style={{ color: c.muted, fontSize: 12.5, textAlign: 'right' }}>{emptyText}</Text> : null;
  if (compact) return <>
    <Pressable onPress={() => setOpen(images[0])} accessibilityRole="button" accessibilityLabel="عرض صورة التسليم" style={{ flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 76, padding: 8, borderWidth: 1, borderColor: '#375F50', borderRadius: 15, backgroundColor: c.background }}>
      <Image source={{ uri: images[0].url, cacheKey: images[0].key }} cachePolicy="memory-disk" transition={120} style={{ width: 58, height: 58, borderRadius: 10, backgroundColor: c.raised }} contentFit="cover" />
      <View style={{ flex: 1 }}><Text style={{ color: c.text, fontSize: 15, fontWeight: '900', textAlign: 'right' }}>صورة التسليم</Text><Text style={{ color: '#8CC9B6', fontSize: 12, textAlign: 'right', marginTop: 4 }}>اضغط لعرض الصورة</Text></View>
      <Text style={{ color: '#67DDBA', fontSize: 22, paddingHorizontal: 4 }}>‹</Text>
    </Pressable>
    <Modal visible={open !== null} transparent animationType="fade" onRequestClose={() => setOpen(null)}><Pressable onPress={() => setOpen(null)} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 18, backgroundColor: 'rgba(0,0,0,0.94)' }}>{open ? <Image source={{ uri: open.url, cacheKey: open.key }} cachePolicy="memory-disk" style={{ width: '100%', height: '80%' }} contentFit="contain" /> : null}</Pressable></Modal>
  </>;
  return <View style={{ flexDirection: 'row', gap: 7 }}>
    {images.map((image) => <Pressable key={image.key} onPress={() => setOpen(image)} accessibilityRole="button" accessibilityLabel="تكبير الصورة"><Image source={{ uri: image.url, cacheKey: image.key }} cachePolicy="memory-disk" transition={120} style={{ width: size, height: size, borderRadius: 12, backgroundColor: c.raised }} contentFit="cover" /></Pressable>)}
    <Modal visible={open !== null} transparent animationType="fade" onRequestClose={() => setOpen(null)}><Pressable onPress={() => setOpen(null)} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 18, backgroundColor: 'rgba(0,0,0,0.94)' }}>{open ? <Image source={{ uri: open.url, cacheKey: open.key }} cachePolicy="memory-disk" style={{ width: '100%', height: '80%' }} contentFit="contain" /> : null}</Pressable></Modal>
  </View>;
}

const trackSteps = ['تم الطلب', 'سائق', 'تسوق', 'بالطريق', 'تسليم'];
const trackIndex = (status: string) => ['requested', 'quoted', 'searching'].includes(status) ? 1 : ['accepted', 'assigned', 'shopping', 'awaiting_approval'].includes(status) ? 2 : ['purchased', 'delivering'].includes(status) ? 3 : ['delivered', 'settled'].includes(status) ? 5 : -1;
const customerGroup = (status: string) => ['delivered', 'settled'].includes(status) ? 'done' : status === 'cancelled' ? 'cancelled' : 'live';
function OrderTrack({ status }: { status: string }) {
  const { colors: c } = useMobileTheme();
  const current = trackIndex(status);
  if (current < 0) return null;
  return <View accessibilityRole="progressbar" accessibilityLabel={`مرحلة الطلب: ${orderStatus[status] ?? status}`} style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginHorizontal: 2 }}>
    <View style={{ position: 'absolute', top: 10, right: '10%', left: '10%', height: 3, borderRadius: 2, backgroundColor: c.border }} />
    {trackSteps.map((label, index) => { const done = index < current; const now = index === current && status !== 'requested'; /* waiting for its fee: nobody is looking for a driver yet */ return <View key={label} style={{ flex: 1, alignItems: 'center' }}>
      <View style={{ width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? '#B7FF30' : c.raised, borderWidth: 2, borderColor: done || now ? '#B7FF30' : c.border }}>{done ? <Text style={{ color: '#0B1411', fontSize: 11, fontWeight: '900' }}>✓</Text> : now ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#B7FF30' }} /> : null}</View>
      <Text style={{ color: done ? c.text : now ? c.primary : c.muted, fontSize: 10.5, fontWeight: '800', marginTop: 5 }}>{label}</Text>
    </View>; })}
  </View>;
}
// The driver of an order doesn't change once assigned: one request per order per session, not per visit.
const driverContactCache = new Map<string, { display_name: string; phone: string | null }>();
// Where the driver buys the order: the shop it was ordered from, or the nearest one for an ordinary order.
// Where the order goes, in full: area first (what a driver decides on), then street, building and landmark.
function DeliverToRow({ address }: { address: Pick<Address, 'label' | 'street' | 'city' | 'neighborhood' | 'building' | 'landmark'> | null }) {
  const { colors: c } = useMobileTheme();
  const detail = address ? [address.street, address.building ? 'بناء ' + address.building : '', address.landmark].filter(Boolean).join(' · ') : '';
  return <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 11 }}>
    <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: c.raised, borderWidth: 1, borderColor: c.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 20 }}>📍</Text></View>
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ color: c.muted, fontSize: 11.5, fontWeight: '800', textAlign: 'right' }}>{address?.label ? `التوصيل إلى · ${address.label}` : 'التوصيل إلى'}</Text>
      {address ? <>
        <Text selectable style={{ color: c.text, fontSize: 15.5, fontWeight: '900', lineHeight: 25, textAlign: 'right' }}>{address.neighborhood}، {address.city}</Text>
        {detail ? <Text selectable style={{ color: c.text, fontSize: 13.5, fontWeight: '700', lineHeight: 22, textAlign: 'right' }}>{detail}</Text> : null}
      </> : <Text style={{ color: c.muted, fontSize: 14.5, fontWeight: '800', lineHeight: 25, textAlign: 'right' }}>عم نحمل عنوان التوصيل…</Text>}
    </View>
  </View>;
}
/** A shop's number as WhatsApp wants it: local Syrian numbers (09…, 9…) get the country code. */
const syrianInternational = (phone: string) => { const digits = normalizeDigits(phone).replace(/\D/g, '').replace(/^00/, ''); return digits.startsWith('0') ? `963${digits.slice(1)}` : /^9\d{8}$/.test(digits) ? `963${digits}` : digits; };
type DriverStoreFlow = { status: string; prep: number | null; price: number | null; respondedAt: string | null };
/** How many minutes the shop still needs, from the time it gave when it accepted. */
const storePrepLeft = (flow: DriverStoreFlow) => flow.respondedAt && flow.prep ? Math.ceil((Date.parse(flow.respondedAt) + flow.prep * 60_000 - Date.now()) / 60_000) : null;
/** A shop whose owner accepted the order: what the driver pays there, and when it is ready. */
function StorePayRow({ flow }: { flow?: DriverStoreFlow }) {
  const { colors: c } = useMobileTheme();
  if (!flow || flow.price === null) return null;
  const left = storePrepLeft(flow);
  return <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 12, minHeight: 46, borderRadius: 14, borderWidth: 1, borderColor: c.border, backgroundColor: c.raised }}>
    <Text style={{ color: c.text, fontSize: 14, fontWeight: '900', textAlign: 'right' }}>💵 بتدفع للمحل {poundsText(flow.price)} ل.س</Text>
    <Text style={{ color: flow.status === 'ready' ? c.accent : c.muted, fontSize: 12.5, fontWeight: '800' }}>{flow.status === 'ready' ? '✅ جاهز' : left !== null && left > 0 ? `⏳ جاهز خلال ${left} د` : '⏳ عم يتجهّز'}</Text>
  </View>;
}
// a database without the shop-owner flow is asked once, not on every refresh
let driverStoreFlowOff = false;
function BuyFromRow({ shop, pending = false }: { shop?: string | null; pending?: boolean }) {
  const { colors: c } = useMobileTheme();
  // Not known yet whether this is a shop order: never show «nearest shop» on a guess.
  if (pending && !shop) return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}>
    <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: c.raised, borderWidth: 1, borderColor: c.border, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={c.muted} /></View>
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ color: c.muted, fontSize: 11.5, fontWeight: '800', textAlign: 'right' }}>الشراء من</Text>
      <Text style={{ color: c.muted, fontSize: 14.5, fontWeight: '800', lineHeight: 25, textAlign: 'right' }}>عم نتحقق من مكان الشراء…</Text>
    </View>
  </View>;
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}>
    <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: c.raised, borderWidth: 1, borderColor: c.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 20 }}>{shop ? '🏪' : '🛒'}</Text></View>
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ color: c.muted, fontSize: 11.5, fontWeight: '800', textAlign: 'right' }}>الشراء من</Text>
      <Text style={{ color: c.text, fontSize: 16, fontWeight: '900', lineHeight: 25, textAlign: 'right' }}>{shop || 'أقرب محل'}</Text>
    </View>
  </View>;
}
// A shop order's items as rows (quantity, name, price, note for the shop) so each one reads on its own.
// An ordinary order has no item lines: it shows as the text passed in `children`.
// An order typed in the customer's own words, in a box of its own so it is the first thing read; a long one scrolls inside `height` and says so.
function OrderRequestText({ text, height }: { text: string; height: number }) {
  const { colors: c } = useMobileTheme();
  const [overflows, setOverflows] = useState(false);
  const room = Math.max(60, height - 50); // the box's own label and padding come out of the height
  return <View style={{ backgroundColor: 'rgba(183,255,48,0.08)', borderColor: 'rgba(183,255,48,0.3)', borderWidth: 1, borderRadius: 16, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 11, gap: 2 }}>
    <Text style={{ color: c.primary, fontSize: 12, fontWeight: '900', textAlign: 'right' }}>🧾 المطلوب</Text>
    <ScrollView style={{ maxHeight: room, flexGrow: 0 }} nestedScrollEnabled persistentScrollbar keyboardShouldPersistTaps="handled" onContentSizeChange={(_, contentHeight) => setOverflows(contentHeight > room + 1)}>
      <Text selectable style={{ color: c.text, fontSize: 17, fontWeight: '900', lineHeight: 29, textAlign: 'right' }}>{text}</Text>
    </ScrollView>
    {overflows ? <Text style={{ color: c.primary, fontSize: 11.5, fontWeight: '800', textAlign: 'center', paddingTop: 3 }}>↕ الطلب طويل · اسحب لتقراه كامل</Text> : null}
  </View>;
}
// scrollHeight: every item is listed, and a long order scrolls inside that height so what sits under it stays in place.
// `expandAfter` (the customer's own card): the first lines, then a row that opens the rest. `plainTotal` leaves the total out when it would only repeat the one line above it.
function OrderItemRows({ body, max, compact = false, scrollHeight, expandAfter, plainTotal = false, extraLabel = 'ملاحظة الزبون', children }: { body: string; max?: number; compact?: boolean; scrollHeight?: number; expandAfter?: number; plainTotal?: boolean; extraLabel?: string; children: ReactNode }) {
  const { colors: c } = useMobileTheme();
  const [overflows, setOverflows] = useState(false);
  const [open, setOpen] = useState(false);
  const { items, extra } = parseOrderText(body);
  if (!items.length) return <>{children}</>;
  const folds = !!expandAfter && items.length > expandAfter;
  const shown = folds ? (open ? items : items.slice(0, expandAfter)) : max && !scrollHeight ? items.slice(0, max) : items;
  const rest = items.length - (expandAfter ?? 0);
  const total = orderTextTotal(items);
  const sum = plainTotal && items.length === 1 && Number(items[0].qty || 1) === 1 ? null : total;
  const rows = shown.map((item, index) => <View key={index} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: compact ? 5 : 9, borderTopWidth: index ? 1 : 0, borderTopColor: c.border }}>
    <View style={{ minWidth: compact ? 34 : 36, height: compact ? 26 : 30, borderRadius: compact ? 9 : 10, paddingHorizontal: 6, backgroundColor: c.raised, borderWidth: 1, borderColor: c.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: c.primary, fontSize: compact ? 12.5 : 13.5, fontWeight: '900' }}>{item.qty ? `×${item.qty}` : '•'}</Text></View>
    <View style={{ flex: 1, minWidth: 0, gap: compact ? 0 : 2 }}>
      <Text selectable style={{ color: c.text, fontSize: compact ? 15 : 15.5, fontWeight: '900', lineHeight: compact ? 22 : 24, textAlign: 'right' }}>{item.name}</Text>
      {item.detail ? <Text style={{ color: c.muted, fontSize: compact ? 12 : 12.5, lineHeight: compact ? 18 : 20, textAlign: 'right' }}>{lineDetailLabel(item.detail, item.qty)}</Text> : null}
      {item.note ? <Text selectable style={{ color: c.warning, fontSize: 13, fontWeight: '800', lineHeight: compact ? 19 : 21, textAlign: 'right' }}>📝 {item.note}</Text> : null}
    </View>
  </View>);
  return <View>
    {scrollHeight ? <>
      <ScrollView style={{ maxHeight: scrollHeight, flexGrow: 0 }} nestedScrollEnabled persistentScrollbar keyboardShouldPersistTaps="handled" onContentSizeChange={(_, height) => setOverflows(height > scrollHeight + 1)}>{rows}</ScrollView>
      {overflows ? <Text style={{ color: c.primary, fontSize: 11.5, fontWeight: '800', textAlign: 'center', paddingTop: 5 }}>↕ {items.length} {items.length <= 10 ? 'أصناف' : 'صنف'} · اسحب لتشوف الباقي</Text> : null}
    </> : rows}
    {folds ? <Pressable onPress={() => setOpen((value) => !value)} hitSlop={4} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={open ? 'إخفاء باقي الأصناف' : 'عرض كل الأصناف'} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40, marginTop: 2, paddingTop: 6, borderTopWidth: 1, borderTopColor: c.border }}>
      <Text style={{ flex: 1, color: c.primary, fontSize: 12.5, fontWeight: '900', textAlign: 'right' }}>{open ? 'إخفاء الباقي' : `${rest === 1 ? 'وصنف واحد غيرو' : rest === 2 ? 'وصنفين غيرهن' : `و${rest} ${rest <= 10 ? 'أصناف' : 'صنف'} غيرها`} · اكبس لتشوف الكل`}</Text>
      <View style={{ width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: '#3D5A45', backgroundColor: '#1F2E24', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#B7FF30', fontSize: 14, fontWeight: '900', transform: [{ rotate: open ? '180deg' : '0deg' }] }}>⌄</Text></View>
    </Pressable> : null}
    {!folds && items.length > shown.length ? <Text style={{ color: c.muted, fontSize: 12.5, fontWeight: '800', textAlign: 'right', paddingTop: 6 }}>و{items.length - shown.length} غيرها، بتشوفها كاملة بعد القبول</Text> : null}
    {sum ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4, paddingTop: 10, paddingBottom: 2, borderTopWidth: 1, borderTopColor: c.border }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: c.muted, fontSize: 12.5, fontWeight: '800', textAlign: 'right' }}>{sum.complete ? 'مجموع الأصناف' : 'مجموع الأصناف المسعّرة'}</Text>
        {sum.complete ? null : <Text style={{ color: c.muted, fontSize: 11, lineHeight: 17, textAlign: 'right' }}>الباقي سعره بيتحدد عند المحل</Text>}
      </View>
      <Text style={{ color: c.text, fontSize: 14.5, fontWeight: '900' }}>{poundsText(sum.total)} ل.س</Text>
    </View> : null}
    {extra ? <View style={{ marginTop: 6, paddingTop: 9, borderTopWidth: 1, borderTopColor: c.border, gap: 2 }}><Text style={{ color: c.muted, fontSize: 11.5, fontWeight: '800', textAlign: 'right' }}>{extraLabel}</Text><Text selectable style={{ color: c.text, fontSize: 14, fontWeight: '800', lineHeight: 23, textAlign: 'right' }}>{extra}</Text></View> : null}
  </View>;
}
// Long orders: one summary row (count + first items) that opens/closes the full item list.
function CollapsibleOrderText({ body }: { body: string }) {
  const { colors: c } = useMobileTheme();
  const [open, setOpen] = useState(false);
  const lines = body.split('\n').map((l) => l.trim()).filter(Boolean);
  const items = lines.map((l) => { const t = l.replace(/^•\s*/, ''); const m = /^(\d+)\s*×\s*(.+?)(?:\s+—\s+(.+))?$/.exec(t); return m ? { qty: m[1], name: m[2], detail: m[3] ?? '' } : { qty: '', name: t, detail: '' }; });
  const names = items.map((i) => i.name);
  return <View style={{ gap: 8 }}>
    <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={open ? 'طيّ الطلب' : 'عرض الطلب كامل'} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.raised, borderColor: c.border, borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10 }}>
      <Text style={{ fontSize: 20 }}>🧾</Text>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: c.text, fontSize: 14.5, fontWeight: '900', textAlign: 'right' }}>طلبك · {items.length} أصناف</Text>
        <Text numberOfLines={1} style={{ color: c.muted, fontSize: 12, textAlign: 'right' }}>{open ? 'كل التفاصيل' : `${names.slice(0, 3).join('، ')}${names.length > 3 ? '…' : ''}`}</Text>
      </View>
      <View style={{ width: 30, height: 30, borderRadius: 15, borderWidth: 1, borderColor: '#3D5A45', backgroundColor: '#1F2E24', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#B7FF30', fontSize: 15, fontWeight: '900', transform: [{ rotate: open ? '180deg' : '0deg' }] }}>⌄</Text></View>
    </Pressable>
    {open ? <View style={{ backgroundColor: c.raised, borderColor: c.border, borderWidth: 1, borderRadius: 16, overflow: 'hidden' }}>
      {items.map((it, i) => <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: i ? 1 : 0, borderTopColor: c.border }}>
        {it.qty ? <View style={{ minWidth: 30, height: 30, borderRadius: 10, backgroundColor: c.surface, borderColor: c.border, borderWidth: 1, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#B7FF30', fontSize: 13, fontWeight: '900' }}>×{it.qty}</Text></View> : null}
        <View style={{ flex: 1, minWidth: 0 }}><Text style={{ color: c.text, fontSize: 14.5, fontWeight: '800', textAlign: 'right' }}>{it.name}</Text>{it.detail ? <Text style={{ color: c.muted, fontSize: 12, textAlign: 'right' }}>{lineDetailLabel(it.detail, it.qty)}</Text> : null}</View>
      </View>)}
    </View> : null}
  </View>;
}
function CustomerDriverRow({ orderId, status, userId }: { orderId: string; status: string; userId: string }) {
  const { colors: c } = useMobileTheme();
  const online = useInternetAvailable();
  const [contact, setContact] = useState<{ display_name: string; phone: string | null } | null>(() => driverContactCache.get(orderId) ?? null);
  const [settled, setSettled] = useState(() => driverContactCache.has(orderId));
  // Also kept on the device (per account, cleared at sign-out) so the driver can be called with no connection.
  useEffect(() => {
    if (driverContactCache.has(orderId)) return;
    let active = true;
    void readPersisted<{ display_name: string; phone: string | null }>(cacheKey(userId, `driver-contact:${orderId}`), 14 * 24 * 60 * 60 * 1000).then((saved) => {
      if (!active || !saved || driverContactCache.has(orderId)) return;
      driverContactCache.set(orderId, saved.value); setContact(saved.value); setSettled(true);
    });
    return () => { active = false; };
  }, [orderId, userId]);
  useEffect(() => {
    if (!supabase || !online || driverContactCache.has(orderId)) return;
    let active = true;
    void supabase.rpc('get_order_driver_contact', { p_order_id: orderId }).then(({ data, error }) => { if (!error && data?.[0]) { driverContactCache.set(orderId, data[0]); writePersisted(cacheKey(userId, `driver-contact:${orderId}`), data[0]); if (active) setContact(data[0]); } if (active) setSettled(true); });
    return () => { active = false; };
  }, [online, orderId, userId]);
  // Keep the row's space while the driver's details load so the card does not jump.
  if (!contact && !settled && online) return <SkeletonBlock width="100%" height={58} style={{ borderRadius: 16, alignSelf: 'stretch' }} />;
  if (!contact) return null;
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: c.background, borderColor: c.border, borderWidth: 1, borderRadius: 16, paddingHorizontal: 11, paddingVertical: 9 }}>
    <View style={{ flexShrink: 1, minWidth: 0 }}><Text numberOfLines={1} style={{ color: c.text, fontSize: 14, fontWeight: '900', textAlign: 'right' }}>{contact.display_name}</Text><Text style={{ color: c.muted, fontSize: 11.5, textAlign: 'right' }}>{['delivered', 'settled'].includes(status) ? 'سلّم طلبك' : 'سائقك'}</Text></View>
    <View style={{ width: 38, height: 38, borderRadius: 19, borderWidth: 2, borderColor: '#B7FF30', backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 17 }}>🛵</Text></View>
    {contact.phone && !['delivered', 'settled'].includes(status) ? <View style={{ flex: 1 }} /> : null}
    {contact.phone && !['delivered', 'settled'].includes(status) ? <Pressable onPress={() => void Linking.openURL(`tel:${contact.phone}`)} accessibilityRole="button" accessibilityLabel="اتصال بالسائق" style={{ minHeight: 40, borderRadius: 12, backgroundColor: '#B7FF30', paddingHorizontal: 13, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#0B1411', fontSize: 13, fontWeight: '900' }}>📞 اتصال</Text></Pressable> : null}
  </View>;
}

type DriverCancelledOrder = { id: string; request_text: string; delivery_fee_minor: number; created_at: string; cancelled_at: string | null };
type HistoryOrder = Pick<Database['public']['Tables']['orders']['Row'], 'id'  | 'request_text' | 'status' | 'delivery_fee_minor' | 'purchase_amount_minor'  | 'delivered_at' | 'delivery_proof_path' | 'created_at' | 'address_id'|'loyalty_discount_minor'>;
type HistoryPeriod = 'today' | 'week' | 'all';
type HistoryTotals = { count: number; fees: number; cash: number; cashCount: number };
type DriverHistorySummary = { todayStart: number } & Record<HistoryPeriod, HistoryTotals>;
const DRIVER_HISTORY_PAGE = 30;
const DRIVER_HISTORY_COLUMNS = 'id,request_text,status,delivery_fee_minor,purchase_amount_minor,delivered_at,delivery_proof_path,created_at,address_id,cash_collected_minor,delivery_note,loyalty_discount_minor';
// Set once the database answers that driver_history_summary is missing (migration not applied yet).
let driverSummaryMissing = false;
function historyCutoff(period: HistoryPeriod) {
  if (period === 'all') return 0;
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return period === 'today' ? start : start - 6 * 86400000;
}
function dayLabel(iso: string) {
  const date = new Date(iso); const now = new Date();
  const day = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const diff = Math.round((day(now) - day(date)) / 86400000);
  return diff <= 0 ? 'اليوم' : diff === 1 ? 'أمس' : notificationDateFormatter.format(date);
}

const eventLabels: Record<string, string> = { order_requested: 'أُرسل الطلب', delivery_quote_set: 'حُددت الأجرة', offers_dispatched: 'أُرسل للسائقين', driver_assigned: 'عُيّن سائق', order_accepted: 'قبل السائق الطلب', driver_accepted: 'قبل السائق الطلب', no_driver_response: 'ما رد أي سائق', order_waiting_price: 'تذكير: الطلب ناطر تسعير', store_order_sent: 'انبعت لصاحب المحل', store_order_continued: 'كمّل كطلب عادي', store_accepted: 'قبل المحل الطلب', store_rejected: 'رفض المحل الطلب', store_unanswered: 'المحل ما رد', store_ready: 'الطلب جاهز بالمحل', store_picked: 'استلم السائق من المحل', delivery_quote_approved: 'وافق الزبون على الأجرة', delivery_quote_rejected: 'رفض الزبون الأجرة', delivery_code_issued: 'انبعت رمز التسليم', delivery_code_rejected: 'رمز التسليم غلط', customer_wait_notice: 'انبعت تنبيه انتظار للزبون', driver_declined_offer: 'اعتذر سائق', shopping_started: 'بدأ التسوق', purchase_amount_proposed_within_budget: 'سُجل مبلغ المشتريات', purchase_completed: 'تأكد الشراء', delivery_started: 'بدأ التوصيل', delivery_confirmed: 'تم تأكيد التسليم', order_disputed: 'وصل بلاغ', dispute_resolved: 'حُل البلاغ', order_driver_transferred: 'تحوّل لسائق تاني', order_paused_by_admin: 'أوقفه الأدمن مؤقتاً', admin_cancelled: 'ألغاه الأدمن', customer_cancelled: 'ألغاه العميل', driver_cancelled: 'ألغاه السائق بطلب الزبون', cash_settled: 'تمت التسوية' };

const ADMIN_OPEN_STATUSES = ['requested', 'quoted', 'searching', 'accepted', 'assigned', 'shopping', 'awaiting_approval', 'purchased', 'delivering', 'disputed'] as const;
const ADMIN_FINISHED_STATUSES = ['delivered', 'settled', 'cancelled'] as const;
const ADMIN_FINISHED_PAGE = 100;
const adminStatusGroup = (status: string) => ['requested', 'quoted', 'disputed'].includes(status) ? 'action' : status === 'searching' ? 'searching' : ['accepted', 'assigned', 'shopping', 'awaiting_approval', 'purchased', 'delivering'].includes(status) ? 'active' : ['delivered', 'settled'].includes(status) ? 'done' : 'other';
type AdminFilter = 'action' | 'active' | 'done' | 'cancelled' | 'all';
type AdminPeriod = 'all' | 'today' | 'yesterday' | 'week' | 'month';
const adminPeriodLabels: Record<AdminPeriod, string> = { all: 'كل الفترات', today: 'اليوم', yesterday: 'أمس', week: 'آخر 7 أيام', month: 'هذا الشهر' };
function inAdminPeriod(iso: string, period: AdminPeriod) {
  if (period === 'all') return true;
  const now = new Date(); const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(); const at = new Date(iso).getTime();
  if (period === 'today') return at >= startOfDay;
  if (period === 'yesterday') return at >= startOfDay - 86400000 && at < startOfDay;
  if (period === 'week') return at >= startOfDay - 6 * 86400000;
  return at >= new Date(now.getFullYear(), now.getMonth(), 1).getTime();
}
const adminStages = ['تسعير', 'سائق', 'شراء', 'توصيل', 'تسليم'];
const adminDoneSteps: Record<string, number> = { requested: 0, quoted: 1, searching: 1, accepted: 2, assigned: 2, shopping: 2, awaiting_approval: 2, purchased: 3, delivering: 3, delivered: 5, settled: 5, disputed: 3 };
function timeAgo(iso: string) {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return 'الآن';
  if (minutes < 60) return `منذ ${minutes} د`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `منذ ${hours} ساعة` : `منذ ${Math.floor(hours / 24)} يوم`;
}

type AdminTabKey = 'orders' | 'drivers' | 'money' | 'stores';
type AdminBadgeKey = AdminTabKey | 'account';
type AdminBadgeSetter = (key: AdminBadgeKey, count: number) => void;
type AdminPage = 'account' | 'accountEdit' | 'feedback' | 'reports' | 'offers' | 'announce' | 'blocks' | 'hours' | 'team' | 'activity' | 'analytics' | 'downloads' | 'votes';
// What every admin screen needs from the workspace: whether the bottom bar covers the bottom of the screen.
type AdminChrome = { tabBar: boolean };
const AdminChromeContext = createContext<AdminChrome | null>(null);
const adminTone = { ok: { bg: 'rgba(82,213,160,0.16)', fg: '#52D5A0' }, warn: { bg: '#3A2D18', fg: '#F0CC83' }, bad: { bg: '#451E21', fg: '#FF8A8A' }, info: { bg: '#1C2F3A', fg: '#80CAFF' } } as const;
const adminToneLight = { ok: { bg: '#E3F1DD', fg: '#2F6B21' }, warn: { bg: '#FFF1D1', fg: '#7A5200' }, bad: { bg: '#FCE4E2', fg: '#A3261F' }, info: { bg: '#E1EEF8', fg: '#1E5A85' } } as const;
/** adminTone for the current theme: the dark set is too pale on the light background. */
function useAdminTone() { const { colors } = useMobileTheme(); return colors.primary === '#343A32' ? adminToneLight : adminTone; }

// Account names for the admin tabs. Each tab asks only for the ids it shows (admin_user_names, at most
// 500 per request), so the cost follows the screen and not the number of accounts. All tabs share one
// cache: a name is reused for 10 minutes, then shown as is while it is looked up again in the background.
// Concurrent callers share the lookups already in flight. Before the admin_user_names migration this
// falls back to admin_list_users (the newest 500 accounts) once per 5 minutes.
const ADMIN_NAME_TTL_MS = 10 * 60 * 1000;
const adminNames = new Map<string, { name: string; at: number }>();
const adminNameRequests = new Map<string, Promise<void>>();
let adminNamesFunction: 'present' | 'missing' | null = null;
let adminNamesForcedAt = 0;
let adminDirectory: { at: number; request: Promise<void> | null } = { at: 0, request: null };
type AdminFeedbackRow = Pick<Database['public']['Tables']['app_feedback']['Row'], 'id' | 'user_id' | 'category' | 'message' | 'user_role' | 'app_version' | 'platform' | 'created_at'>;
const feedbackRoleLabels: Record<string, string> = { customer: 'زبون', driver: 'سائق', admin: 'إدارة' };
// Feedback sent from «اقتراح أو الإبلاغ عن مشكلة». Loaded only when the admin opens it (no background requests),
// or when the admin taps a «ملاحظة جديدة» push (openSignal). Messages the admin has not seen yet are tagged «جديد».
function AdminFeedbackPage({ onBack, onSeen }: { onBack: () => void; onSeen?: () => void }) {
  const { colors: color } = useMobileTheme();
  const online = useInternetAvailable();
  const [rows, setRows] = useState<AdminFeedbackRow[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [newIds, setNewIds] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const loadingRef = useRef(false);
  const load = useCallback(async () => {
    if (!supabase || loadingRef.current) return;
    loadingRef.current = true; setLoading(true); setFailed(false);
    const [{ data, error }, unread] = await Promise.all([
      supabase.from('app_feedback').select('id,user_id,category,message,user_role,app_version,platform,created_at').order('created_at', { ascending: false }).limit(30),
      supabase.from('notifications').select('source_feedback_id').eq('event_type', 'app_feedback').is('read_at', null).limit(100),
    ]);
    // Names only for the senders on screen; usually already known from another tab, so no extra wait.
    const nameMap = error ? {} : await loadAdminNames((data ?? []).map((row) => row.user_id));
    loadingRef.current = false; setLoading(false);
    if (error) { setFailed(true); return; }
    setRows(data ?? []); setNames(nameMap);
    setNewIds(new Set((unread.data ?? []).flatMap((row) => row.source_feedback_id ? [row.source_feedback_id] : [])));
    // Seen now: clear the badge and the unread alerts in one request. A failure only leaves the badge for next time.
    if (!unread.error && (unread.data?.length ?? 0) > 0) {
      const { error: markError } = await supabase.rpc('mark_app_feedback_alerts_read');
      if (!markError) onSeen?.();
    } else if (!unread.error) onSeen?.();
  }, [onSeen]);
  // Loaded when the page opens (from the account screen or a «ملاحظة جديدة» push), never in the background.
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  return <AdminTabShell title="ملاحظات المستخدمين" subtitle="آخر 30 · بتتحمّل لما تفتح الصفحة" onBack={onBack} onRefresh={() => void load()} refreshing={loading && rows !== null}>
    {rows === null || failed ? (loading ? <ActivityIndicator color={color.primary} style={{ margin: 24 }} />
      : <Pressable disabled={!online} onPress={() => void load()} accessibilityRole="button" style={{ minHeight: 46, borderRadius: 14, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface, alignItems: 'center', justifyContent: 'center', opacity: online ? 1 : 0.5 }}><Text style={{ color: color.primary, fontSize: 14, fontWeight: '900' }}>{online ? 'ما قدرنا نحمّلها · جرّب مرة ثانية' : 'تحتاج اتصال لعرض الملاحظات'}</Text></Pressable>)
      : rows.length === 0 ? <AdminEmpty title="ما وصلت ملاحظات لسه" hint="الاقتراحات والمشاكل اللي بيبعتها الزبائن والسائقين من التطبيق بتطلع هون." />
      : rows.map((row) => <View key={row.id} style={{ gap: 6, padding: 13, borderRadius: 18, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface }}>
        <View style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {newIds.has(row.id) ? <AdminPill label="جديد" tone="info" /> : null}
          <AdminPill label={row.category === 'problem' ? 'مشكلة' : 'اقتراح'} tone={row.category === 'problem' ? 'warn' : 'ok'} />
          <AdminPill label={feedbackRoleLabels[row.user_role] ?? row.user_role} tone="mute" />
          <Text style={{ flex: 1, color: color.muted, fontSize: 12, textAlign: 'left' }}>{timeAgo(row.created_at)}</Text>
        </View>
        <Text selectable style={{ color: color.text, fontSize: 14, lineHeight: 22, textAlign: 'right', writingDirection: 'rtl' }}>{row.message}</Text>
        <Text style={{ color: color.muted, fontSize: 12, textAlign: 'right', writingDirection: 'rtl' }}>{names[row.user_id] ?? 'مستخدم'} · {row.platform ?? '—'} · {row.app_version ?? '—'}</Text>
      </View>)}
  </AdminTabShell>;
}

function knownAdminNames(): Record<string, string> {
  const names: Record<string, string> = {};
  for (const [id, entry] of adminNames) if (entry.name) names[id] = entry.name;
  return names;
}

/** Manual refresh: names already loaded are looked up again (and waited for) on the next loadAdminNames. */
function invalidateAdminNames() { adminNamesForcedAt = Date.now(); }

// Names read straight from profiles (an admin can read every profile). Used when the name functions
// fail, so lists show people's names instead of «#cc9c02». Accounts without a display name stay unnamed.
async function namesFromProfiles(ids: string[]): Promise<void> {
  if (!supabase || !ids.length) return;
  const chunks: string[][] = [];
  for (let index = 0; index < ids.length; index += 100) chunks.push(ids.slice(index, index + 100));
  const results = await Promise.all(chunks.map((chunk) => supabase!.from('profiles').select('id,display_name').in('id', chunk)));
  if (results.some((result) => result.error)) return;
  const at = Date.now();
  for (const id of ids) adminNames.set(id, { name: '', at });
  for (const result of results) for (const row of result.data ?? []) adminNames.set(row.id, { name: row.display_name?.trim() ?? '', at });
}

async function lookUpAdminNames(ids: string[]): Promise<void> {
  if (!supabase || !ids.length) return;
  if (adminNamesFunction !== 'missing') {
    const chunks: string[][] = [];
    for (let index = 0; index < ids.length; index += 500) chunks.push(ids.slice(index, index + 500));
    const results = await Promise.all(chunks.map((chunk) => supabase!.rpc('admin_user_names', { p_ids: chunk })));
    const failure = results.find((result) => result.error)?.error;
    if (!failure) {
      adminNamesFunction = 'present';
      const at = Date.now();
      // Ids without an account (deleted) are remembered as '' so they are not asked for again and again.
      for (const id of ids) adminNames.set(id, { name: '', at });
      for (const result of results) for (const row of result.data ?? []) adminNames.set(row.user_id, { name: row.name, at });
      return;
    }
    // Any other failure (permission, timeout): names from profiles instead; only a missing function switches paths.
    if (!isSchemaError(failure)) { console.warn('admin names: admin_user_names failed', failure); await namesFromProfiles(ids); return; }
    adminNamesFunction = 'missing';
  }
  if (Date.now() - adminDirectory.at < 5 * 60 * 1000 && adminDirectory.at > adminNamesForcedAt) {
    // The directory was read recently: ids that were not in it are not in it now either.
    const at = adminDirectory.at;
    for (const id of ids) if (!adminNames.has(id)) adminNames.set(id, { name: '', at });
    return;
  }
  adminDirectory.request ??= (async () => {
    try {
      const { data, error } = await supabase!.rpc('admin_list_users');
      if (error) return;
      const at = Date.now();
      for (const user of data ?? []) adminNames.set(user.user_id, { name: user.display_name || user.email, at });
      adminDirectory = { at, request: adminDirectory.request };
    } finally { adminDirectory.request = null; }
  })();
  const directoryAt = adminDirectory.at;
  await adminDirectory.request;
  // The directory did not load: fall back to profiles rather than marking everyone as unnamed.
  if (adminDirectory.at === directoryAt) { await namesFromProfiles(ids); return; }
  const at = Date.now();
  for (const id of ids) if (!adminNames.has(id)) adminNames.set(id, { name: '', at });
}

/**
 * Names for the given account ids. Waits only for ids never seen before (or after a manual refresh);
 * names older than 10 minutes are returned as they are and refreshed in the background.
 * Returns every name known so far, so a tab can keep showing names it loaded earlier.
 */
async function loadAdminNames(ids: Iterable<string | null | undefined>): Promise<Record<string, string>> {
  if (!supabase) return {};
  const now = Date.now();
  const wanted = [...new Set([...ids].filter((id): id is string => !!id))];
  const waitFor: string[] = [];
  const refreshLater: string[] = [];
  for (const id of wanted) {
    const entry = adminNames.get(id);
    if (adminNameRequests.has(id)) { if (!entry || entry.at < adminNamesForcedAt) waitFor.push(id); continue; }
    if (!entry || entry.at < adminNamesForcedAt) waitFor.push(id);
    else if (now - entry.at > ADMIN_NAME_TTL_MS) refreshLater.push(id);
  }
  const start = (list: string[]) => {
    const fresh = list.filter((id) => !adminNameRequests.has(id));
    if (!fresh.length) return;
    const request = lookUpAdminNames(fresh).catch(() => undefined).finally(() => { for (const id of fresh) if (adminNameRequests.get(id) === request) adminNameRequests.delete(id); });
    for (const id of fresh) adminNameRequests.set(id, request);
  };
  start(waitFor);
  start(refreshLater);
  await Promise.all([...new Set(waitFor.map((id) => adminNameRequests.get(id)).filter((request): request is Promise<void> => !!request))]);
  return knownAdminNames();
}

/**
 * Refresh policy for an admin tab: load on first open, refresh again on return only when the data
 * is older than 30 s or something changed meanwhile, and collapse realtime bursts into one request.
 * Realtime events while the tab is hidden only mark it dirty instead of downloading in the background.
 */
function useAdminTabRefresh(active: boolean, refresh: () => Promise<void>, memoryKey: string) {
  const online = useInternetAvailable();
  const scheduler = useMemo(() => createRefreshScheduler(refresh, 700), [refresh]);
  const activeRef = useRef(active);
  const dirty = useRef(false);
  useEffect(() => { activeRef.current = active; }, [active]);
  useEffect(() => () => scheduler.cancel(), [scheduler]);
  useEffect(() => {
    if (!active || !online) return;
    if (dirty.current || !isFresh(memoryKey, 30 * 1000)) { dirty.current = false; void scheduler.now(); }
  }, [active, online, memoryKey, scheduler]);
  const onRealtime = useCallback(() => { if (activeRef.current) scheduler.schedule(); else dirty.current = true; }, [scheduler]);
  return { onRealtime, refreshNow: scheduler.now };
}

function AdminIconButton({ label, symbol, onPress, disabled = false, tint }: { label: string; symbol: { ios: SFSymbol; android: AndroidSymbol; web: AndroidSymbol }; onPress: () => void; disabled?: boolean; tint?: string }) {
  const { colors: color } = useMobileTheme();
  return <Pressable disabled={disabled} onPress={onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} hitSlop={4} style={{ width: 42, height: 42, borderRadius: 14, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.55 : 1 }}><SymbolView name={symbol} tintColor={tint ?? color.text} size={20} /></Pressable>;
}
const ADMIN_BACK_SYMBOL = { ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' } as const;
function AdminBackButton({ onPress, label = 'رجوع' }: { onPress: () => void; label?: string }) {
  return <AdminIconButton label={label} symbol={ADMIN_BACK_SYMBOL} onPress={onPress} />;
}

/** Screen title row: back button (sub pages) on the right, then the title, then the actions. */
function AdminHeader({ title, subtitle, back, actions }: { title: string; subtitle?: string; back?: ReactNode; actions?: ReactNode }) {
  const { colors: color } = useMobileTheme();
  return <View style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10 }}>
    {back}
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text numberOfLines={1} style={{ color: color.text, fontSize: 24, lineHeight: 30, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl' }}>{title}</Text>
      {subtitle ? <Text numberOfLines={1} style={{ color: color.muted, fontSize: 12.5, textAlign: 'right', writingDirection: 'rtl', marginTop: 1 }}>{subtitle}</Text> : null}
    </View>
    {actions}
  </View>;
}

function AdminSegment<T extends string>({ items, value, onChange }: { items: { key: T; label: string }[]; value: T; onChange: (key: T) => void }) {
  const { colors: color } = useMobileTheme();
  return <View style={{ flexDirection: 'row', gap: 4, padding: 4, borderRadius: 16, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface }}>
    {items.map((item) => { const on = item.key === value; return <Pressable key={item.key} onPress={() => onChange(item.key)} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ flex: 1, minHeight: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? color.primary : 'transparent' }}><Text numberOfLines={1} style={{ color: on ? color.background : color.muted, fontSize: items.length > 3 ? 12.5 : 14, fontWeight: '800' }}>{item.label}</Text></Pressable>; })}
  </View>;
}

function AdminPill({ label, tone }: { label: string; tone: keyof typeof adminTone | 'mute' }) {
  const { colors: color } = useMobileTheme();
  const palette = tone === 'mute' ? { bg: color.raised, fg: color.muted } : color.primary === '#343A32' ? adminToneLight[tone] : adminTone[tone];
  return <View style={{ backgroundColor: palette.bg, borderRadius: 13, paddingHorizontal: 10, minHeight: 26, justifyContent: 'center' }}><Text style={{ color: palette.fg, fontSize: 12, fontWeight: '900' }}>{label}</Text></View>;
}

// Shop names, areas and phone numbers for the admin orders tab. They change rarely, so they are read
// once per 5 minutes (or after a manual refresh) instead of on every orders refresh.
type AdminStoreMeta = { names: Record<string, string> | null; areas: Record<string, string> | null; phones: Record<string, string> | null };
let adminStoreMeta: { value: AdminStoreMeta; at: number } | null = null;
let adminStoreMetaRequest: Promise<AdminStoreMeta> | null = null;
function invalidateAdminStoreMeta() { adminStoreMeta = null; }
type AdminShopChoice = { id: string; name: string; area: string; open: boolean; owner_answers: boolean };
async function loadAdminStoreMeta(): Promise<AdminStoreMeta> {
  if (!supabase) return { names: null, areas: null, phones: null };
  if (adminStoreMeta && Date.now() - adminStoreMeta.at < 5 * 60 * 1000) return adminStoreMeta.value;
  adminStoreMetaRequest ??= (async () => {
    try {
      const [storeResult, contactResult] = await Promise.all([
        supabase!.from('stores').select('id,name,area'),
        supabase!.from('store_contacts').select('store_id,phone'),
      ]);
      const previous = adminStoreMeta?.value;
      let phones = previous?.phones ?? null;
      if (!contactResult.error) phones = Object.fromEntries((contactResult.data ?? []).map((row) => [row.store_id, row.phone]));
      const value: AdminStoreMeta = storeResult.error
        ? { names: previous?.names ?? null, areas: previous?.areas ?? null, phones }
        : { names: Object.fromEntries((storeResult.data ?? []).map((row) => [row.id, row.name])), areas: Object.fromEntries((storeResult.data ?? []).map((row) => [row.id, row.area ?? ''])), phones };
      // Only a complete answer is kept for 5 minutes; after an error the next refresh asks again.
      if (!storeResult.error && !contactResult.error) adminStoreMeta = { value, at: Date.now() };
      return value;
    } finally { adminStoreMetaRequest = null; }
  })();
  return adminStoreMetaRequest;
}

// Admin screen frame. A back button (onBack, or the older headerActionLeft + headerAction pair) makes it a
// sub page: no room kept for the bottom bar, which is hidden there.
function AdminTabShell({ title, subtitle, onRefresh, refreshing, headerAction, headerActionLeft = false, onBack, actions, keyboard = false, children }: { title: string; subtitle: string; onRefresh?: () => void; refreshing?: boolean; headerAction?: ReactNode; headerActionLeft?: boolean; onBack?: () => void; actions?: ReactNode; /** the page has fields low on the screen: lift the focused one above the keyboard */ keyboard?: boolean; children: ReactNode }) {
  const PageScroll = keyboard ? KeyboardScroll : ScrollView;
  const { colors: color, styles: style } = useMobileTheme();
  const chrome = useContext(AdminChromeContext);
  const hub = useScrollEndHub();
  const back = onBack ? <AdminBackButton onPress={onBack} /> : headerActionLeft ? headerAction : undefined;
  const extra = <>{actions}{headerActionLeft ? null : headerAction}</>;
  return <SafeAreaView edges={['top']} style={[style.safe, { flex: 1 }]}>
    <AdminHeader title={title} subtitle={subtitle} back={back} actions={extra} />
    <PageScroll onScroll={hub.onScroll} scrollEventThrottle={100} contentContainerStyle={{ paddingHorizontal: 14, paddingTop: 2, paddingBottom: chrome?.tabBar && !back ? 112 : 40, gap: 12 }} keyboardShouldPersistTaps="handled" refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={color.primary} colors={[color.primary]} progressBackgroundColor={color.surface} /> : undefined}>
      <ScrollEndProvider hub={hub}>{children}</ScrollEndProvider>
    </PageScroll>
  </SafeAreaView>;
}

const ADMIN_TABS: { key: AdminTabKey; label: string; symbol: { ios: SFSymbol; android: AndroidSymbol; web: AndroidSymbol } }[] = [
  { key: 'orders', label: 'الطلبات', symbol: { ios: 'list.bullet', android: 'list', web: 'list' } },
  { key: 'drivers', label: 'السائقون', symbol: { ios: 'person.2', android: 'group', web: 'group' } },
  { key: 'money', label: 'المال', symbol: { ios: 'banknote', android: 'payments', web: 'payments' } },
  { key: 'stores', label: 'المتاجر', symbol: { ios: 'storefront', android: 'storefront', web: 'storefront' } },
];
type AdminBarKey = AdminTabKey | 'account';
// The bar's fifth entry is not a tab of its own: it opens the «حسابي والإعدادات» page over the tabs.
const ADMIN_BAR: { key: AdminBarKey; label: string; symbol: { ios: SFSymbol; android: AndroidSymbol; web: AndroidSymbol } }[] = [...ADMIN_TABS, { key: 'account', label: 'حسابي', symbol: { ios: 'person.crop.circle', android: 'person', web: 'person' } }];
// Loading rows of the admin orders list; the launch skeleton uses the same rows so it flows straight into the list.
function AdminOrderRowsSkeleton() {
  const { colors: color } = useMobileTheme();
  return <View style={{ backgroundColor: color.surface, borderColor: color.border, borderWidth: 1, borderRadius: 18, overflow: 'hidden' }}>{[0, 1, 2, 3].map((item) => <View key={item} style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 11, padding: 14, borderTopWidth: item ? 1 : 0, borderTopColor: color.border }}>{sk(10, 10, { borderRadius: 5 })}<View style={{ flex: 1, gap: 6 }}>{sk('70%', 13, { alignSelf: 'flex-start' })}{sk('45%', 11, { alignSelf: 'flex-start' })}</View>{sk(64, 30, { borderRadius: 12 })}</View>)}</View>;
}

// What an admin sees while the app opens: the orders screen itself, empty and pulsing.
function AdminShellSkeleton() {
  const { colors: color, styles: style } = useMobileTheme();
  const insets = useSafeAreaInsets();
  return <SafeAreaView edges={['top']} style={[style.safe, { flex: 1 }]}>
    <View accessibilityRole="progressbar" accessibilityLabel="جاري التحميل" style={{ flex: 1 }}>
      <View style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10 }}>
        <View style={{ flex: 1 }}>{sk(104, 26, { alignSelf: 'flex-start', marginVertical: 2 })}</View>
        {sk(42, 42, { borderRadius: 14 })}
      </View>
      <View style={{ paddingHorizontal: 14, paddingTop: 2, gap: 12 }}>
        <View style={{ direction: 'rtl', flexDirection: 'row', gap: 8 }}>{[0, 1, 2].map((item) => <View key={item} style={{ flex: 1, gap: 7, paddingHorizontal: 12, paddingVertical: 12, borderRadius: 18, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface }}>{sk('70%', 11, { alignSelf: 'flex-start' })}{sk(26, 18, { alignSelf: 'flex-start' })}</View>)}</View>
        <AdminOrderRowsSkeleton />
      </View>
      <View style={[style.footer, { position: 'absolute', left: 0, right: 0, bottom: 0, direction: 'rtl', paddingBottom: 6 + insets.bottom }]}>
        {[0, 1, 2, 3, 4].map((item) => <View key={item} style={[style.footerButton, { gap: 6 }, item === 0 && { backgroundColor: color.primary, opacity: 0.35 }]}><View style={{ width: 22, height: 22, borderRadius: 7, backgroundColor: '#93A69A', opacity: 0.3 }} />{sk(30, 7)}</View>)}
      </View>
    </View>
  </SafeAreaView>;
}

/** The launch skeleton: shaped like the screen this device opened last (admin or the others). */
function BootSkeleton({ shell }: { shell: BootShell }) {
  return shell === 'admin' ? <AdminShellSkeleton /> : <AppShellSkeleton />;
}

/** The admin's bottom bar, drawn like the customer's: icon over its name, the open one on lime. */
function AdminTabBar({ current, badges, theme, hideMoney, onOpen }: { current: AdminBarKey; badges: Record<string, number>; theme: 'dark' | 'light'; /** an admin without the money permission has no «المال» tab */ hideMoney?: boolean; onOpen: (key: AdminBarKey) => void }) {
  const { colors: c, styles: s } = useMobileTheme();
  const insets = useSafeAreaInsets();
  return <View testID="admin-tabbar" accessibilityRole="tablist" style={[s.footer, { position: 'absolute', left: 0, right: 0, bottom: 0, direction: 'rtl', paddingBottom: 6 + insets.bottom }]}>
    {ADMIN_BAR.filter((item) => !(hideMoney && item.key === 'money')).map((item) => {
      const on = current === item.key;
      const count = badges[item.key] ?? 0;
      return <Pressable key={item.key} onPress={() => onOpen(item.key)} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={count ? `${item.label}، ${count}` : item.label} style={[s.footerButton, on && s.footerButtonActive]}>
        <View style={s.footerIconWrap}>
          <View style={s.footerIcon}><SymbolView name={item.symbol} tintColor={on ? (theme === 'light' ? '#17210F' : c.background) : c.muted} size={21} /></View>
          {count ? <View style={[s.navigationNotificationBadge, { backgroundColor: '#F0CC83', borderColor: on ? c.primary : c.background }]}><Text style={[s.navigationNotificationBadgeText, { color: '#2A1D00' }]}>{count > 99 ? '99+' : count}</Text></View> : null}
        </View>
        <Text numberOfLines={1} style={[s.footerItem, on && s.footerActive]}>{item.label}</Text>
      </Pressable>;
    })}
  </View>;
}
function AdminEmpty({ title, hint }: { title: string; hint: string }) {
  const { colors: color } = useMobileTheme();
  return <View style={{ alignItems: 'center', padding: 32, gap: 6 }}><Text style={{ color: color.text, fontSize: 17, fontWeight: '900' }}>{title}</Text><Text style={{ color: color.muted, fontSize: 13.5, textAlign: 'center' }}>{hint}</Text></View>;
}

type AdminDriverRow = Pick<Database['public']['Tables']['driver_profiles']['Row'], 'user_id' | 'review_status' | 'vehicle_description' | 'created_at' | 'is_online'> & { first_name?: string | null; last_name?: string | null };
type AdminInviteRow = { id: string; expires_at: string; redeemed_at: string | null; revoked_at: string | null; created_at: string };
type AdminDriversData = { rows: AdminDriverRow[]; names: Record<string, string>; busyDrivers: Record<string, boolean>; avatarUrls?: Record<string, string>; avatarPaths?: Record<string, string> };
type AdminApplicantDetails = { first_name?: string | null; last_name?: string | null; age: number | null; phone_e164: string | null; vehicle_type?: string | null; vehicle_description: string | null; created_at: string; review_status: string };
const APPLICANT_VEHICLE: Record<string, string> = { none: 'ما عنده وسيلة توصيل', bicycle: 'بسكليت', motorcycle: 'موتور', car: 'سيارة' };
// One applicant's details, opened from «طلبات الانضمام». Loaded on open only (the list stays light).
function AdminApplicantSheet({ applicantId, name, avatar, working, online, canReview, onReview, onClose, onRemove }: { applicantId: string; name: string; avatar: ReactNode; working: boolean; online: boolean; /** false: the application is shown without «قبول» and «رفض» */ canReview: boolean; onReview: (approved: boolean) => Promise<boolean>; onClose: () => void; /** the owner only: takes an approved driver off the team; resolves true when done */ onRemove?: () => Promise<boolean> }) {
  const { colors: color } = useMobileTheme();
  const adminTone = useAdminTone();
  const insets = useSafeAreaInsets();
  const [details, setDetails] = useState<AdminApplicantDetails | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  // The account's email (and name) from the admin names function; undefined while loading.
  const [account, setAccount] = useState<{ email: string; name: string } | { error: string } | undefined>(undefined);
  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    let active = true;
    void client.rpc('admin_user_names', { p_ids: [applicantId] }).then(({ data, error }) => {
      if (!active) return;
      if (error) { console.warn('driver sheet: admin_user_names failed', error); setAccount({ error: error.code || 'net' }); return; }
      const row = data?.[0];
      setAccount({ email: row?.email ?? '', name: row?.display_name?.trim() ?? '' });
    });
    void (async () => {
      let result = await client.from('driver_profiles').select('first_name,last_name,age,phone_e164,vehicle_type,vehicle_description,created_at,review_status').eq('user_id', applicantId).maybeSingle();
      // Older database without the application columns: show what it has.
      if (result.error && isSchemaError(result.error)) result = await client.from('driver_profiles').select('age,phone_e164,vehicle_description,created_at,review_status').eq('user_id', applicantId).maybeSingle() as typeof result;
      if (!active) return;
      if (result.error || !result.data) { setState('error'); return; }
      setDetails(result.data as AdminApplicantDetails); setState('ready');
    })();
    return () => { active = false; };
  }, [applicantId, attempt]);
  const accountName = account && 'name' in account ? account.name : '';
  const fullName = [details?.first_name, details?.last_name].filter(Boolean).join(' ') || accountName || name;
  const statusLabel = details?.review_status === 'approved' ? 'سائق معتمد' : details?.review_status === 'suspended' ? 'سائق موقوف مؤقتاً' : details?.review_status === 'rejected' ? 'طلب مرفوض' : 'طلب انضمام كسائق';
  const emailValue: ReactNode = account === undefined ? '…' : 'error' in account ? `ما قدرنا نجيبه (${account.error})` : account.email ? <Text selectable numberOfLines={1} style={{ flexShrink: 1, color: color.text, fontSize: 14.5, fontWeight: '800', writingDirection: 'ltr' }}>{account.email}</Text> : 'ما في إيميل (دخل بالرقم)';
  const vehicle = details?.vehicle_type ? (details.vehicle_type === 'none' ? APPLICANT_VEHICLE.none : (APPLICANT_VEHICLE[details.vehicle_type] ?? details.vehicle_description ?? '—')) : (details?.vehicle_description || 'غير محدد');
  const decide = async (approved: boolean) => { if (await onReview(approved)) onClose(); };
  const [removing, setRemoving] = useState(false);
  const removeDriver = async () => {
    if (!onRemove || removing) return;
    if (!(await confirmAction(`تشيل ${fullName} من السائقين؟`, 'رح يرجع حساب زبون عادي وما عاد توصلو طلبات. طلباتو القديمة وحساب المصاري بيضلوا متل ما هني. إذا معو طلب شغّال لازم يتحوّل أول.', 'إي، شيلو'))) return;
    setRemoving(true);
    const done = await onRemove();
    setRemoving(false);
    if (done) onClose();
  };
  const row = (label: string, value: ReactNode, last = false) => <View style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 12, borderBottomWidth: last ? 0 : 1, borderBottomColor: color.border }}>
    <Text style={{ color: color.muted, fontSize: 13, fontWeight: '700' }}>{label}</Text>
    {typeof value === 'string' ? <Text style={{ flexShrink: 1, color: color.text, fontSize: 15, fontWeight: '800', textAlign: 'left', writingDirection: 'rtl' }}>{value}</Text> : value}
  </View>;
  const pending = details?.review_status === 'pending';
  return <Modal visible transparent statusBarTranslucent navigationBarTranslucent animationType="slide" onRequestClose={() => { if (!working) onClose(); }}>
    <View style={{ flex: 1, justifyContent: 'flex-end' }}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' }} onPress={() => { if (!working) onClose(); }} accessibilityRole="button" accessibilityLabel="إغلاق" />
      <View style={{ width: '100%', maxWidth: 560, alignSelf: 'center', backgroundColor: color.surface, borderTopLeftRadius: 26, borderTopRightRadius: 26, borderTopWidth: 1, borderColor: color.border, padding: 16, paddingBottom: 24 + insets.bottom, gap: 12 }}>
        <View style={{ alignSelf: 'center', width: 42, height: 4, borderRadius: 2, backgroundColor: color.border }} />
        <View style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          {avatar}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={2} style={{ color: color.text, fontSize: 19, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl' }}>{fullName}</Text>
            <Text style={{ color: color.muted, fontSize: 12.5, textAlign: 'right', writingDirection: 'rtl', marginTop: 2 }}>{statusLabel}{details ? ` · ${timeAgo(details.created_at)}` : ''}</Text>
          </View>
          <Pressable onPress={onClose} disabled={working} hitSlop={8} accessibilityRole="button" accessibilityLabel="إغلاق" style={{ width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: color.raised }}><Text style={{ color: color.muted, fontSize: 16, fontWeight: '900' }}>✕</Text></Pressable>
        </View>
        {state === 'loading' ? <View style={{ gap: 12, paddingVertical: 8 }} accessibilityRole="progressbar" accessibilityLabel="تحميل معلومات السائق"><SkeletonBlock width="70%" height={14} /><SkeletonBlock width="55%" height={14} /><SkeletonBlock width="80%" height={14} /><SkeletonBlock width="45%" height={14} /></View>
          : state === 'error' ? <View style={{ gap: 10, paddingVertical: 8 }}><Text style={{ color: color.muted, fontSize: 13.5, textAlign: 'right' }}>ما قدرنا نحمّل معلومات السائق.</Text><Pressable onPress={() => { setState('loading'); setAttempt((n) => n + 1); }} accessibilityRole="button" style={{ minHeight: 44, borderRadius: 13, borderWidth: 1, borderColor: color.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: color.text, fontSize: 14, fontWeight: '800' }}>جرّب مرة ثانية</Text></Pressable></View>
          : details ? <>
            <View style={{ borderRadius: 16, borderWidth: 1, borderColor: color.border, backgroundColor: color.raised, paddingHorizontal: 14 }}>
              {row('الاسم', fullName)}
              {row('الإيميل', emailValue)}
              {row('العمر', details.age ? `${details.age} سنة` : 'غير محدد')}
              {row('رقم التواصل', details.phone_e164 ? <Text selectable style={{ color: color.text, fontSize: 15, fontWeight: '800', writingDirection: 'ltr' }}>{ltrPhone(details.phone_e164)}</Text> : 'غير محدد')}
              {row('وسيلة التوصيل', vehicle, true)}
            </View>
            {details.phone_e164 ? <View style={{ direction: 'rtl', flexDirection: 'row', gap: 8 }}>
              <Pressable onPress={() => void Linking.openURL(`tel:${details.phone_e164}`).catch(() => undefined)} accessibilityRole="link" style={{ flex: 1, minHeight: 44, borderRadius: 13, borderWidth: 1, borderColor: color.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: color.text, fontSize: 13.5, fontWeight: '800' }}>اتصال</Text></Pressable>
              <Pressable onPress={() => void Linking.openURL(whatsappUrl(details.phone_e164!)).catch(() => undefined)} accessibilityRole="link" style={{ flex: 1, minHeight: 44, borderRadius: 13, backgroundColor: '#25D366', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#06210F', fontSize: 13.5, fontWeight: '900' }}>واتساب</Text></Pressable>
            </View> : null}
            {pending && !canReview ? <Text style={{ color: color.muted, fontSize: 13.5, fontWeight: '700', lineHeight: 21, textAlign: 'right', writingDirection: 'rtl', marginTop: 4 }}>القبول والرفض عند صاحب التطبيق.</Text> : null}
            {pending && canReview ? <View style={{ direction: 'rtl', flexDirection: 'row', gap: 8, marginTop: 4 }}>
              <Pressable disabled={working || !online} onPress={() => void decide(true)} accessibilityRole="button" accessibilityState={{ busy: working }} style={{ flex: 1, minHeight: 50, borderRadius: 15, backgroundColor: color.primary, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, opacity: working || !online ? 0.55 : 1 }}>{working ? <ActivityIndicator size="small" color={color.background} /> : null}<Text style={{ color: color.background, fontSize: 15, fontWeight: '900' }}>{working ? 'لحظة…' : 'قبول'}</Text></Pressable>
              <Pressable disabled={working || !online} onPress={() => void decide(false)} accessibilityRole="button" style={{ flex: 1, minHeight: 50, borderRadius: 15, borderWidth: 1, borderColor: adminTone.bad.fg, alignItems: 'center', justifyContent: 'center', opacity: working || !online ? 0.55 : 1 }}><Text style={{ color: adminTone.bad.fg, fontSize: 15, fontWeight: '900' }}>رفض</Text></Pressable>
            </View> : null}
            {onRemove && (details.review_status === 'approved' || details.review_status === 'suspended') ? <Pressable disabled={removing || !online} onPress={() => void removeDriver()} accessibilityRole="button" accessibilityState={{ busy: removing }} style={{ minHeight: 50, borderRadius: 15, borderWidth: 1.5, borderColor: adminTone.bad.fg, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, marginTop: 4, opacity: removing || !online ? 0.55 : 1 }}>{removing ? <ActivityIndicator size="small" color={adminTone.bad.fg} /> : null}<Text style={{ color: adminTone.bad.fg, fontSize: 15, fontWeight: '900' }}>شيل من السائقين</Text></Pressable> : null}
          </> : null}
      </View>
    </View>
  </Modal>;
}

function AdminDriversTab({ userId, owner, canReview, active, onBadge }: { userId: string; /** the app owner: may take a driver off the team */ owner: boolean; /** may accept or reject an application and make invite links */ canReview: boolean; active: boolean; onBadge: AdminBadgeSetter }) {
  const { colors: color } = useMobileTheme();
  const online = useInternetAvailable();
  const [, setMessage] = useToastMessage();
  const memoryKey = cacheKey(userId, 'admin-drivers');
  const [cached] = useState(() => readMemory<AdminDriversData>(memoryKey)?.value ?? null);
  const [rows, setRows] = useState<AdminDriverRow[]>(cached?.rows ?? []);
  const [names, setNames] = useState<Record<string, string>>(cached?.names ?? {});
  const [busyDrivers, setBusyDrivers] = useState<Record<string, boolean>>(cached?.busyDrivers ?? {});
  const [avatarUrls, setAvatarUrls] = useState<Record<string, string>>(cached?.avatarUrls ?? {});
  const [avatarPaths, setAvatarPaths] = useState<Record<string, string>>(cached?.avatarPaths ?? {});
  const [loading, setLoading] = useState(!cached);
  const [refreshing, setRefreshing] = useState(false);
  const [working, setWorking] = useState('');
  const [segment, setSegment] = useState<'all' | 'free' | 'busy' | 'off'>('all');
  const invites = useDriverInvites();
  const tone = useAdminTone();
  const [openApplicant, setOpenApplicant] = useState<string | null>(null);
  const channelKey = useRef(newRequestKey());
  const refresh = useCallback(async () => {
    if (!supabase) return;
    const client = supabase;
    // The application's first and last name name a driver whose account has no display name yet.
    const driversWith = (columns: string) => client.from('driver_profiles').select(columns).neq('review_status', 'rejected').order('created_at', { ascending: false }).returns<AdminDriverRow[]>();
    let [driverResult, orderResult] = await Promise.all([
      driversWith('user_id,review_status,vehicle_description,created_at,is_online,first_name,last_name'),
      client.from('orders').select('driver_id').in('status', ['accepted', 'assigned', 'shopping', 'awaiting_approval', 'purchased', 'delivering']),
    ]);
    if (driverResult.error && isSchemaError(driverResult.error)) driverResult = await driversWith('user_id,review_status,vehicle_description,created_at,is_online');
    const previous = readMemory<AdminDriversData>(memoryKey)?.value;
    let nameMap = previous?.names ?? knownAdminNames();
    const next: AdminDriversData = { rows: previous?.rows ?? [], names: nameMap, busyDrivers: previous?.busyDrivers ?? {}, avatarUrls: previous?.avatarUrls ?? {}, avatarPaths: previous?.avatarPaths ?? {} };
    if (driverResult.error) setMessage('ما قدرنا نحمّل بيانات السائقين.');
    else {
      next.rows = driverResult.data ?? [];
      const busyMap: Record<string, boolean> = {};
      for (const row of orderResult.data ?? []) if (row.driver_id) busyMap[row.driver_id] = true;
      next.busyDrivers = busyMap;
      const driverIds = next.rows.map((row) => row.user_id);
      const [profileResult, loadedNames] = await Promise.all([
        driverIds.length ? supabase.from('profiles').select('id,avatar_path').in('id', driverIds) : Promise.resolve({ data: [], error: null }),
        loadAdminNames(driverIds),
      ]);
      nameMap = loadedNames; next.names = loadedNames;
      if (!profileResult.error) {
        const paths = Object.fromEntries((profileResult.data ?? []).filter((profile) => profile.avatar_path).map((profile) => [profile.id, profile.avatar_path!]));
        const signed = await signedImageUrls('profile-avatars', Object.values(paths));
        next.avatarUrls = Object.fromEntries(Object.entries(paths).flatMap(([id, path]) => signed[path] ? [[id, signed[path]]] : []));
        next.avatarPaths = paths;
        setAvatarUrls(next.avatarUrls);
        setAvatarPaths(paths);
      }
      writeMemory(memoryKey, next);
    }
    setRows(next.rows); setBusyDrivers(next.busyDrivers); setNames(nameMap); setLoading(false);
  }, [setMessage, memoryKey]);
  const { onRealtime, refreshNow } = useAdminTabRefresh(active, refresh, memoryKey);
  useEffect(() => {
    if (!supabase || !online) return;
    const channel = supabase.channel(`admin-mobile-drivers-${channelKey.current}`).on('postgres_changes', { event: '*', schema: 'public', table: 'driver_profiles' }, onRealtime).on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, onRealtime)
      // The orders table is not broadcast; each step of an order writes to order_events, and that is what moves a driver between free and busy.
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'order_events' }, onRealtime).subscribe();
    return () => { void supabase?.removeChannel(channel); };
  }, [online, onRealtime]);
  const pending = rows.filter((row) => row.review_status === 'pending');
  useEffect(() => { onBadge('drivers', pending.length); }, [pending.length, onBadge]);
  const applicationNames = useMemo(() => Object.fromEntries(rows.flatMap((row) => { const full = [row.first_name, row.last_name].filter((part) => part?.trim()).join(' ').trim(); return full ? [[row.user_id, full]] : []; })), [rows]);
  const nameOf = (id: string) => names[id] || applicationNames[id] || '#' + id.slice(0, 6);
  // متاح: approved, online and free. مشغول: has an order on the way. غير متصل: everyone else (offline or suspended).
  const kindOf = (row: AdminDriverRow): 'free' | 'busy' | 'off' => row.review_status === 'approved' && busyDrivers[row.user_id] ? 'busy' : row.review_status === 'approved' && row.is_online ? 'free' : 'off';
  const members = rows.filter((row) => row.review_status !== 'pending' && row.review_status !== 'rejected');
  const kindCount = { free: 0, busy: 0, off: 0 };
  for (const row of members) kindCount[kindOf(row)] += 1;
  const team = members.filter((row) => segment === 'all' || kindOf(row) === segment).sort((x, y) => ({ free: 0, busy: 1, off: 2 })[kindOf(x)] - ({ free: 0, busy: 1, off: 2 })[kindOf(y)]);
  const onlineCount = rows.filter((row) => row.review_status === 'approved' && row.is_online).length;
  const manualRefresh = async () => { if (!online && !(await recheckBackend())) { setMessage('التحديث يحتاج اتصالاً بالإنترنت.'); return; } setRefreshing(true); invalidateAdminNames(); await refreshNow(); setRefreshing(false); };
  const review = async (id: string, approved: boolean): Promise<boolean> => {
    if (!supabase) return false;
    if (!approved && !(await confirmAction('رفض طلب الانضمام؟', `رح يتم رفض طلب ${nameOf(id)}.`, 'رفض الطلب'))) return false;
    setWorking(id);
    const { error } = await supabase.rpc('review_driver_application', { p_user_id: id, p_approved: approved });
    setWorking('');
    if (error) { setMessage(permissionRefusal(error) || 'ما قدرنا نحفظ قرار المراجعة.'); return false; }
    setMessage(approved ? 'تم قبول السائق.' : 'تم رفض الطلب.'); await refreshNow();
    return true;
  };
  const statusOf = (row: AdminDriverRow): { label: string; tone: keyof typeof adminTone | 'mute' } => row.review_status === 'suspended' ? { label: 'موقوف مؤقتاً', tone: 'bad' } : !row.is_online ? { label: 'غير متصل', tone: 'mute' } : busyDrivers[row.user_id] ? { label: 'عنده طلب', tone: 'warn' } : { label: 'متاح', tone: 'ok' };
  const avatar = (id: string) => <View style={{ width: 40, height: 40, borderRadius: 20, overflow: 'hidden', borderWidth: 1, borderColor: color.border, backgroundColor: color.raised, alignItems: 'center', justifyContent: 'center' }}>{avatarUrls[id] ? <Image source={avatarSource(avatarUrls[id], avatarPaths[id] ?? null)} cachePolicy="memory-disk" style={{ width: '100%', height: '100%' }} contentFit="cover" accessibilityLabel={`صورة ${nameOf(id)}`} /> : <Text style={{ color: color.primary, fontSize: 16, fontWeight: '900' }}>{nameOf(id).slice(0, 1)}</Text>}</View>;
  const approveInline = async (id: string) => {
    if (!(await confirmPositive('اعتماد السائق؟', `${nameOf(id)} رح يصير سائق ويقدر يستقبل طلبات.`, 'اعتماد'))) return;
    await review(id, true);
  };
  const smallButton = (label: string, onPress: () => void, primary: boolean, disabled: boolean, loading = false) => <Pressable disabled={disabled || loading} onPress={onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: disabled || loading, busy: loading }} hitSlop={4} style={({ pressed }) => ({ minHeight: 38, minWidth: 58, paddingHorizontal: 12, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: primary ? color.primary : color.surface, borderWidth: primary ? 0 : 1, borderColor: primary ? color.primary : color.border, opacity: disabled && !loading ? 0.55 : pressed ? 0.75 : 1 })}>{loading ? <ActivityIndicator size="small" color={primary ? color.background : tone.bad.fg} /> : <Text style={{ color: primary ? color.background : tone.bad.fg, fontSize: 13, fontWeight: '900' }}>{label.split('،')[0]}</Text>}</Pressable>;
  const [deciding, setDeciding] = useState<{ id: string; approve: boolean } | null>(null);
  const decide = async (id: string, approve: boolean) => { setDeciding({ id, approve }); try { if (approve) await approveInline(id); else await review(id, false); } finally { setDeciding(null); } };
  const daysLeft = (iso: string) => Math.max(1, Math.ceil((Date.parse(iso) - invites.now) / 86400000));
  return <AdminTabShell title="السائقون" subtitle={`${onlineCount} متصلين من ${rows.filter((row) => row.review_status === 'approved').length} معتمدين`} onRefresh={() => void manualRefresh()} refreshing={refreshing} actions={canReview ? <AdminIconButton label="دعوة سائق جديد" symbol={{ ios: 'plus', android: 'add', web: 'add' }} disabled={invites.creating || !invites.online} onPress={() => void invites.createInvite()} /> : undefined}>
    {loading ? <View style={{ gap: 10 }}>{[0, 1, 2, 3].map((index) => <View key={index} style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 11, padding: 12, borderRadius: 18, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface }}>{sk(40, 40, { borderRadius: 20 })}<View style={{ flex: 1, gap: 6 }}>{sk('45%', 14)}{sk('30%', 11)}</View></View>)}</View> : <>
      {pending.length ? <AdminGroup title="طلبات انضمام" end={String(pending.length)}>
        {pending.map((row) => <View key={row.user_id} style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10 }}>
          <Pressable onPress={() => setOpenApplicant(row.user_id)} accessibilityRole="button" accessibilityLabel={`طلب ${nameOf(row.user_id)}. شوف المعلومات`} style={{ flex: 1, minWidth: 0, direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            {avatar(row.user_id)}
            <View style={{ flex: 1, minWidth: 0 }}><Text numberOfLines={1} style={{ color: color.text, fontSize: 15, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl' }}>{nameOf(row.user_id)}</Text><Text numberOfLines={1} style={{ color: color.muted, fontSize: 12.5, textAlign: 'right', writingDirection: 'rtl' }}>{row.vehicle_description || 'بدون وسيلة'} · {timeAgo(row.created_at)}</Text></View>
          </Pressable>
          {canReview ? smallButton(`رفض، طلب ${nameOf(row.user_id)}`, () => void decide(row.user_id, false), false, !!deciding || !online, deciding?.id === row.user_id && !deciding.approve && working === row.user_id) : <AdminPill label="بانتظار القرار" tone="warn" />}
          {canReview ? smallButton(`اعتماد، ${nameOf(row.user_id)}`, () => void decide(row.user_id, true), true, !!deciding || !online, deciding?.id === row.user_id && deciding.approve && working === row.user_id) : null}
        </View>)}
      </AdminGroup> : null}
      <View style={{ gap: 8 }}>
        <View style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 2, marginTop: 4 }}><Text style={{ color: color.text, fontSize: 15, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl' }}>الفريق</Text><Text style={{ color: color.muted, fontSize: 12.5, fontWeight: '700' }}>المتاح أول</Text></View>
        <AdminSegment items={[{ key: 'all', label: `الكل ${members.length}` }, { key: 'free', label: `متاح ${kindCount.free}` }, { key: 'busy', label: `مشغول ${kindCount.busy}` }, { key: 'off', label: `غير متصل ${kindCount.off}` }]} value={segment} onChange={setSegment} />
        {team.length ? <View style={{ backgroundColor: color.surface, borderColor: color.border, borderWidth: 1, borderRadius: 18, overflow: 'hidden' }}>
          {team.map((row, index) => { const status = statusOf(row); return <Pressable key={row.user_id} onPress={() => setOpenApplicant(row.user_id)} accessibilityRole="button" accessibilityLabel={`${nameOf(row.user_id)}، ${status.label}. شوف معلومات السائق`} style={({ pressed }) => ({ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: index ? 1 : 0, borderTopColor: color.border, backgroundColor: pressed ? color.raised : 'transparent' })}>{avatar(row.user_id)}<View style={{ flex: 1 }}><Text numberOfLines={1} style={{ color: color.text, fontSize: 15, fontWeight: '800', textAlign: 'right', writingDirection: 'rtl' }}>{nameOf(row.user_id)}</Text><Text numberOfLines={1} style={{ color: color.muted, fontSize: 12.5, textAlign: 'right', writingDirection: 'rtl' }}>{row.vehicle_description || 'بدون وصف للمركبة'}</Text></View><AdminPill label={status.label} tone={status.tone} /></Pressable>; })}
        </View> : <AdminEmpty title="ما في سائقين هون" hint={segment === 'free' ? 'ما في سائق متاح حالياً.' : segment === 'busy' ? 'ما حدا عنده طلب هلق.' : segment === 'off' ? 'كل السائقين متصلين.' : 'السائقين المسجلين بيظهروا هون.'} />}
      </View>
    </>}
    {canReview ? <AdminGroup title="روابط الدعوة" end={invites.activeInvites.length ? `${invites.activeInvites.length} فعّال` : undefined}>
      {invites.activeInvites.map((invite) => <AdminListRow key={invite.id} title="رابط دعوة" hint={`أُنشئ ${timeAgo(invite.created_at)} · بينتهي بعد ${daysLeft(invite.expires_at)} يوم`} symbol={{ ios: 'link', android: 'link', web: 'link' }} trailing={smallButton('إلغاء، رابط الدعوة', () => void invites.revokeInvite(invite.id), false, !invites.online || !!invites.revoking, invites.revoking === invite.id)} />)}
      <AdminListRow title={invites.creating ? 'لحظة…' : 'دعوة سائق جديد'} hint={invites.online ? 'رابط لمرة وحدة، صالح 7 أيام' : 'اتصل بالإنترنت لإنشاء دعوة'} symbol={{ ios: 'plus', android: 'add', web: 'add' }} tint={color.primary === '#343A32' ? '#365600' : color.primary} onPress={invites.creating || !invites.online ? undefined : () => void invites.createInvite()} />
    </AdminGroup> : null}
    {invites.sheet}
    {openApplicant ? <AdminApplicantSheet key={openApplicant} applicantId={openApplicant} name={nameOf(openApplicant)} avatar={avatar(openApplicant)} working={working === openApplicant} online={online} canReview={canReview} onReview={(approved) => review(openApplicant, approved)} onClose={() => setOpenApplicant(null)} onRemove={owner ? async () => { const problem = await removeDriverFromTeam(openApplicant); if (problem) { setMessage(problem); return false; } invalidateAdminNames(); setMessage(`انشال ${nameOf(openApplicant)} من السائقين وصار زبون عادي.`); void refreshNow(); return true; } : undefined} /> : null}
  </AdminTabShell>;
}

// Money page: the delivery fees each driver's delivered orders brought in, in full (a gift delivery counts as 0).
// No commission and no split are shown; the administration settles that with drivers outside the app.
type FeePeriod = 'today' | 'week' | 'all';
type DriverFees = { id: string; name: string; orders: Record<FeePeriod, number>; gifts: Record<FeePeriod, number>; fee: Record<FeePeriod, number>; paid: number; payments: number };
type DriverPayment = { id: number; amount_minor: number; reason: string | null; created_at: string };
type AdminFeesData = { todayStart: string; weekStart: string; drivers: DriverFees[] };
type DriverFeeOrder = { id: string; delivered_at: string | null; delivery_fee_minor: number | null; loyalty_discount_minor: number | null };
const FEE_ORDERS_PAGE = 30;
const FEE_PERIODS: { key: FeePeriod; label: string }[] = [{ key: 'today', label: 'اليوم' }, { key: 'week', label: '7 أيام' }, { key: 'all', label: 'الكل' }];
const readAdminFees = (value: unknown): AdminFeesData | null => {
  const raw = value as { today_start?: unknown; week_start?: unknown; drivers?: unknown } | null;
  if (!raw || typeof raw.today_start !== 'string' || typeof raw.week_start !== 'string' || !Array.isArray(raw.drivers)) return null;
  const n = (item: Record<string, unknown>, key: string) => Number(item[key]) || 0;
  return { todayStart: raw.today_start, weekStart: raw.week_start, drivers: (raw.drivers as Record<string, unknown>[]).filter((item) => item && typeof item.driver_id === 'string').map((item) => ({
    id: item.driver_id as string, name: typeof item.name === 'string' && item.name.trim() ? item.name : 'سائق',
    orders: { today: n(item, 'today_orders'), week: n(item, 'week_orders'), all: n(item, 'all_orders') },
    gifts: { today: n(item, 'today_gifts'), week: n(item, 'week_gifts'), all: n(item, 'all_gifts') },
    fee: { today: n(item, 'today_fee'), week: n(item, 'week_fee'), all: n(item, 'all_fee') }, paid: n(item, 'paid'), payments: n(item, 'payments'),
  })) };
};
const ordersCountLabel = (count: number) => count === 1 ? 'طلب واحد' : count === 2 ? 'طلبين' : count <= 10 ? `${numberFormatter.format(count)} طلبات` : `${numberFormatter.format(count)} طلب`;
function AdminMoneyTab({ userId, active, onOpenOrder, onDetail }: { userId: string; active: boolean; onBadge?: AdminBadgeSetter; onOpenOrder: (orderId: string) => void; onDetail?: (open: boolean, close?: () => void) => void }) {
  const insets = useSafeAreaInsets();
  const { colors: color } = useMobileTheme();
  const adminTone = useAdminTone();
  const online = useInternetAvailable();
  const [, setMessage] = useToastMessage();
  const memoryKey = cacheKey(userId, 'admin-delivery-fees');
  const [cached] = useState(() => readMemory<AdminFeesData>(memoryKey)?.value ?? null);
  const [fees, setFees] = useState<AdminFeesData | null>(cached);
  const [loading, setLoading] = useState(!cached);
  const [setupNeeded, setSetupNeeded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [period, setPeriod] = useState<FeePeriod>('today');
  const channelKey = useRef(newRequestKey());
  const refresh = useCallback(async () => {
    if (!supabase) return;
    const client = supabase;
    let result = await client.rpc('admin_driver_delivery_fees');
    // One quiet retry: a weak connection often fails once and then answers.
    if (result.error && !isSchemaError(result.error)) { await new Promise((resolve) => setTimeout(resolve, 1200)); result = await client.rpc('admin_driver_delivery_fees'); }
    if (result.error) {
      // The database part of this page is not applied yet: say so instead of showing an empty list.
      if (isSchemaError(result.error)) setSetupNeeded(true);
      else { console.warn('admin money: load failed', result.error); setMessage(isNetworkError(result.error) ? 'الاتصال ضعيف، ما قدرنا نحدّث أجور التوصيل. جرّب التحديث.' : `ما قدرنا نحمّل أجور التوصيل. جرّب التحديث. (${(result.error as { code?: string }).code || 'net'})`); }
      setLoading(false); return;
    }
    const next = readAdminFees(result.data);
    if (next) { setFees(next); writeMemory(memoryKey, next); setSetupNeeded(false); }
    setLoading(false);
  }, [setMessage, memoryKey]);
  const { onRealtime, refreshNow } = useAdminTabRefresh(active, refresh, memoryKey);
  useEffect(() => {
    if (!supabase || !online) return;
    // The orders table is not broadcast; a delivery writes to order_events, which is.
    const channel = supabase.channel(`admin-mobile-money-${channelKey.current}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'order_events' }, onRealtime).subscribe();
    return () => { void supabase?.removeChannel(channel); };
  }, [online, onRealtime]);
  // ----- One driver's delivered orders -----
  const [driverId, setDriverId] = useState<string | null>(null);
  useEffect(() => { onDetail?.(!!driverId, () => setDriverId(null)); }, [driverId, onDetail]);
  const openDriver = (id: string) => { setView('orders'); setDriverId(id); };
  // The loaded list remembers which driver and period it belongs to, so a stale answer is never shown for another one.
  const [loaded, setLoaded] = useState<{ key: string; rows: DriverFeeOrder[]; more: boolean; failed: boolean } | null>(null);
  const [ordersBusy, setOrdersBusy] = useState(false);
  const since = period === 'today' ? fees?.todayStart ?? null : period === 'week' ? fees?.weekStart ?? null : null;
  const fetchOrders = useCallback(async (id: string, from: string | null, before: DriverFeeOrder | null) => {
    let query = supabase!.from('orders').select('id,delivered_at,delivery_fee_minor,loyalty_discount_minor').eq('driver_id', id).in('status', ['delivered', 'settled']).not('delivered_at', 'is', null);
    if (from) query = query.gte('delivered_at', from);
    if (before?.delivered_at) query = query.lt('delivered_at', before.delivered_at);
    const { data, error } = await query.order('delivered_at', { ascending: false }).limit(FEE_ORDERS_PAGE + 1);
    if (error) return null;
    return { rows: (data ?? []).slice(0, FEE_ORDERS_PAGE) as DriverFeeOrder[], more: (data ?? []).length > FEE_ORDERS_PAGE };
  }, []);
  const ordersKey = driverId ? `${driverId}|${period}|${since ?? ''}` : '';
  const current = loaded && loaded.key === ordersKey ? loaded : null;
  const orders = current?.rows ?? null;
  const ordersMore = current?.more ?? false;
  const ordersFailed = current?.failed ?? false;
  useEffect(() => {
    if (!driverId || !supabase) return;
    let alive = true;
    void fetchOrders(driverId, since, null).then((page) => { if (alive) setLoaded({ key: ordersKey, rows: page?.rows ?? [], more: page?.more ?? false, failed: !page }); });
    return () => { alive = false; };
  }, [driverId, since, ordersKey, fetchOrders]);
  const moreOrders = async () => {
    if (!driverId || !orders?.length || ordersBusy) return;
    const key = ordersKey;
    setOrdersBusy(true);
    const page = await fetchOrders(driverId, since, orders[orders.length - 1]);
    setOrdersBusy(false);
    if (!page) { setMessage('ما قدرنا نحمّل الطلبات الأقدم. جرّب مرة تانية.'); return; }
    setLoaded((value) => value && value.key === key ? { ...value, rows: [...value.rows, ...page.rows], more: page.more } : value);
  };
  // ----- The driver's account: all delivery fees, what was received from the driver, and what is left -----
  const [view, setView] = useState<'orders' | 'payments'>('orders');
  const [payments, setPayments] = useState<{ key: string; rows: DriverPayment[]; failed: boolean } | null>(null);
  const [payTick, setPayTick] = useState(0);
  const paymentsKey = driverId && view === 'payments' ? `${driverId}|${payTick}` : '';
  useEffect(() => {
    if (!paymentsKey || !driverId || !supabase) return;
    let alive = true;
    void supabase.from('driver_wallet_ledger').select('id,amount_minor,reason,created_at').eq('driver_id', driverId).eq('entry_type', 'cash_top_up').order('created_at', { ascending: false }).limit(100)
      .then(({ data, error }) => { if (alive) setPayments({ key: paymentsKey, rows: (data ?? []) as DriverPayment[], failed: !!error }); });
    return () => { alive = false; };
  }, [paymentsKey, driverId]);
  const paymentRows = payments && payments.key === paymentsKey ? payments : null;
  const [payOpen, setPayOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [paying, setPaying] = useState(false);
  const payKey = useRef<{ print: string; key: string } | null>(null);
  const submitPayment = async () => {
    if (!supabase || !driverId) return;
    const value = minorFromField(amount); // typed in pounds, kept in hundredths
    if (value === null || value < 1) { setMessage('اكتب المبلغ اللي استلمتو.'); return; }
    if (!(await confirmPositive('تسجيل الدفعة؟', `استلمت ${poundsText(value)} ل.س من السائق؟ بتنخصم من الباقي عليه.`, 'سجّل'))) return;
    const reason = 'دفعة أجور توصيل' + (note.trim() ? ' — ' + note.trim() : '');
    // The same payment tried again (weak connection) reuses its key, so it is never recorded twice.
    const print = `${driverId}|${value}|${reason}`;
    if (payKey.current?.print !== print) payKey.current = { print, key: newRequestKey() };
    setPaying(true);
    const { error } = await supabase.rpc('top_up_driver_wallet', { p_driver_id: driverId, p_amount_minor: value, p_reason: reason, p_idempotency_key: payKey.current.key });
    setPaying(false);
    if (error) { setMessage(permissionRefusal(error) || 'ما تسجّلت الدفعة. جرّب مرة تانية بنفس المبلغ حتى ما تتكرر.'); return; }
    payKey.current = null; setPayOpen(false); setAmount(''); setNote(''); setMessage('تسجّلت الدفعة.'); setPayTick((tick) => tick + 1); await refreshNow();
  };
  const manualRefresh = async () => { if (!online && !(await recheckBackend())) { setMessage('التحديث يحتاج اتصالاً بالإنترنت.'); return; } setRefreshing(true); await refreshNow(); setRefreshing(false); };
  const listed = (fees?.drivers ?? []).filter((driver) => driver.orders[period] > 0 || (period === 'all' && driver.paid > 0)).sort((a, b) => b.fee[period] - a.fee[period] || b.orders[period] - a.orders[period]);
  const totalFee = listed.reduce((sum, driver) => sum + driver.fee[period], 0);
  const totalOrders = listed.reduce((sum, driver) => sum + driver.orders[period], 0);
  const picked = driverId ? fees?.drivers.find((driver) => driver.id === driverId) ?? null : null;
  const left = (driver: DriverFees | null) => (driver?.fee.all ?? 0) - (driver?.paid ?? 0);
  const leftTotal = (fees?.drivers ?? []).reduce((sum, driver) => sum + Math.max(0, left(driver)), 0);
  const pickedLeft = left(picked);
  const cell = (label: string, value: number, tint?: string) => <View key={label} style={{ flex: 1, alignItems: 'center', gap: 3 }}><Text style={{ color: color.muted, fontSize: 12.5 }}>{label}</Text><Text numberOfLines={1} adjustsFontSizeToFit style={{ color: tint ?? color.text, fontSize: 19, fontWeight: '900', writingDirection: 'ltr' }}>{poundsText(value)}</Text></View>;
  const input = { minHeight: 50, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: color.border, backgroundColor: color.raised, color: color.text, textAlign: 'right', fontSize: 15 } as const;
  const periodLabel = FEE_PERIODS.find((item) => item.key === period)!.label;
  const countLine = (count: number, gifts: number) => `${ordersCountLabel(count)}${gifts ? ` · منها ${numberFormatter.format(gifts)} هدية` : ''}`;
  const card = { backgroundColor: color.surface, borderColor: color.border, borderWidth: 1, borderRadius: 18, overflow: 'hidden' } as const;
  const summary = (label: string, value: number, note: string) => <View style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: color.surface, borderColor: color.border, borderWidth: 1, borderRadius: 22, padding: 16 }}>
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={{ color: color.muted, fontSize: 13, textAlign: 'right', writingDirection: 'rtl' }}>{label}</Text>
      {loading ? sk('55%', 34) : <Text style={{ color: color.text, fontSize: 36, fontWeight: '900', textAlign: 'right', writingDirection: 'ltr' }}>{poundsText(value)}</Text>}
      <Text style={{ color: color.muted, fontSize: 12.5, textAlign: 'right', writingDirection: 'rtl' }}>{note}</Text>
    </View>
    <View style={{ width: 52, height: 52, borderRadius: 16, backgroundColor: color.raised, alignItems: 'center', justifyContent: 'center' }}><SymbolView name={{ ios: 'banknote', android: 'payments', web: 'payments' }} tintColor={color.muted} size={26} /></View>
  </View>;
  const skeleton = <View style={{ gap: 10 }}>{[0, 1, 2].map((index) => <View key={index} style={{ padding: 14, borderRadius: 18, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface, gap: 6 }}>{sk('40%', 14)}{sk('60%', 11)}</View>)}</View>;
  const renderDriver = () => <>
    <View style={{ backgroundColor: color.surface, borderColor: color.border, borderWidth: 1, borderRadius: 22, padding: 14, gap: 12 }}>
      <View style={{ direction: 'rtl', flexDirection: 'row', gap: 6 }}>
        {cell('الكلي', picked?.fee.all ?? 0)}{cell('المدفوع', picked?.paid ?? 0, adminTone.ok.fg)}{cell(pickedLeft < 0 ? 'مدفوع زيادة' : 'الباقي', Math.abs(pickedLeft), pickedLeft > 0 ? adminTone.bad.fg : undefined)}
      </View>
      <Text style={{ color: color.muted, fontSize: 12, textAlign: 'center', writingDirection: 'rtl' }}>الكلي = كل أجور التوصيل ({ordersCountLabel(picked?.orders.all ?? 0)}) · ل.س</Text>
      <Pressable onPress={() => { setAmount(''); setNote(''); setPayOpen(true); }} accessibilityRole="button" accessibilityLabel="تسجيل دفعة" style={({ pressed }) => ({ minHeight: 46, borderRadius: 14, backgroundColor: color.primary, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.8 : 1 })}><Text style={{ color: color.background, fontSize: 15, fontWeight: '900' }}>دفعة</Text></Pressable>
    </View>
    <AdminSegment items={[{ key: 'orders', label: 'الطلبات' }, { key: 'payments', label: `الدفعات${picked?.payments ? ` ${picked.payments}` : ''}` }]} value={view} onChange={setView} />
    {view === 'payments' ? (paymentRows === null ? skeleton : paymentRows.failed ? <AdminEmpty title="ما قدرنا نحمّل الدفعات" hint="تأكد من الاتصال واسحب للتحديث." /> : paymentRows.rows.length ? <View style={card}>
      {paymentRows.rows.map((row, index) => <View key={row.id} style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: index ? 1 : 0, borderTopColor: color.border }}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={{ color: color.text, fontSize: 14.5, fontWeight: '800', textAlign: 'right', writingDirection: 'rtl' }}>{row.reason || 'دفعة'}</Text>
          <Text style={{ color: color.muted, fontSize: 12.5, textAlign: 'right', writingDirection: 'rtl' }}>{shortDateTimeFormatter.format(new Date(row.created_at))}</Text>
        </View>
        <Text style={{ color: adminTone.ok.fg, fontSize: 15, fontWeight: '900', writingDirection: 'ltr', textAlign: 'left' }}>{poundsText(row.amount_minor)}</Text>
      </View>)}
    </View> : <AdminEmpty title="ما في دفعات مسجّلة" hint="كل مبلغ بتستلمو من السائق سجّلو بكبسة «دفعة»." />) : <>
    <AdminSegment items={FEE_PERIODS} value={period} onChange={setPeriod} />
    <Text style={{ color: color.muted, fontSize: 13, textAlign: 'right', writingDirection: 'rtl', paddingHorizontal: 4 }}>{periodLabel}: {poundsText(picked?.fee[period] ?? 0)} ل.س · {countLine(picked?.orders[period] ?? 0, picked?.gifts[period] ?? 0)}</Text>
    {orders === null ? skeleton : ordersFailed ? <AdminEmpty title="ما قدرنا نحمّل الطلبات" hint="تأكد من الاتصال واسحب للتحديث أو غيّر المدة." /> : orders.length ? <View style={card}>
      {orders.map((order, index) => { const gift = isFreeDelivery(order.delivery_fee_minor ?? 0, order.loyalty_discount_minor ?? 0); const fee = Math.max(0, (order.delivery_fee_minor ?? 0) - Math.max(0, order.loyalty_discount_minor ?? 0)); return <Pressable key={order.id} onPress={() => onOpenOrder(order.id)} accessibilityRole="button" accessibilityLabel={`فتح الطلب ${order.id.slice(0, 4)}`} style={({ pressed }) => ({ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: index ? 1 : 0, borderTopColor: color.border, opacity: pressed ? 0.7 : 1 })}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={{ color: color.text, fontSize: 15, fontWeight: '800', textAlign: 'right', writingDirection: 'rtl' }}>طلب #{order.id.slice(0, 4)}</Text>
          <Text style={{ color: color.muted, fontSize: 12.5, textAlign: 'right', writingDirection: 'rtl' }}>{order.delivered_at ? shortDateTimeFormatter.format(new Date(order.delivered_at)) : ''}</Text>
        </View>
        {gift ? <View style={{ paddingHorizontal: 9, paddingVertical: 3, borderRadius: 9, backgroundColor: adminTone.ok.bg }}><Text style={{ color: adminTone.ok.fg, fontSize: 12, fontWeight: '800' }}>هدية</Text></View> : null}
        <Text style={{ color: color.text, fontSize: 15, fontWeight: '900', writingDirection: 'ltr', textAlign: 'left' }}>{poundsText(fee)}</Text>
        <Text style={{ color: color.muted, fontSize: 20, fontWeight: '700' }}>‹</Text>
      </Pressable>; })}
    </View> : <AdminEmpty title="ما في طلبات بهالمدة" hint="الطلبات اللي وصّلها السائق بتظهر هون مع أجرة توصيل كل طلب." />}
    {ordersMore ? <Pressable disabled={ordersBusy} onPress={() => void moreOrders()} accessibilityRole="button" accessibilityState={{ busy: ordersBusy }} style={{ minHeight: 44, borderRadius: 14, borderWidth: 1, borderColor: color.border, alignItems: 'center', justifyContent: 'center' }}>{ordersBusy ? <ActivityIndicator size="small" color={color.primary} /> : <Text style={{ color: color.primary, fontSize: 13.5, fontWeight: '800' }}>عرض الطلبات الأقدم</Text>}</Pressable> : null}
    </>}
  </>;
  return <AdminTabShell title={driverId ? picked?.name ?? 'سائق' : 'المال'} subtitle={driverId ? 'الطلبات اللي وصّلها' : 'أجور التوصيل عند السائقين'} onRefresh={() => void manualRefresh()} refreshing={refreshing} onBack={driverId ? () => setDriverId(null) : undefined}>
    {driverId ? renderDriver() : setupNeeded && !fees ? <AdminEmpty title="الصفحة بدها تحديث لقاعدة البيانات" hint="طبّق ملف «driver_delivery_fee_totals» بقاعدة البيانات، وبعدها اسحب للتحديث." /> : <>
      {summary(`أجور التوصيل · ${periodLabel}`, totalFee, `الباقي عند السائقين ${poundsText(leftTotal)} · ${ordersCountLabel(totalOrders)} · ${listed.length === 1 ? 'سائق واحد' : listed.length === 2 ? 'سائقين' : listed.length <= 10 ? `${numberFormatter.format(listed.length)} سائقين` : `${numberFormatter.format(listed.length)} سائق`}`)}
      <AdminSegment items={FEE_PERIODS} value={period} onChange={setPeriod} />
      {loading ? skeleton : listed.length ? <View style={card}>
        {listed.map((driver, index) => <Pressable key={driver.id} onPress={() => openDriver(driver.id)} accessibilityRole="button" accessibilityLabel={`طلبات ${driver.name}`} style={({ pressed }) => ({ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 58, paddingHorizontal: 14, paddingVertical: 11, borderTopWidth: index ? 1 : 0, borderTopColor: color.border, opacity: pressed ? 0.7 : 1 })}>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text numberOfLines={1} style={{ color: color.text, fontSize: 15, fontWeight: '800', textAlign: 'right', writingDirection: 'rtl' }}>{driver.name}</Text>
            <Text style={{ color: color.muted, fontSize: 12.5, textAlign: 'right', writingDirection: 'rtl' }}>{countLine(driver.orders[period], driver.gifts[period])} · {left(driver) < 0 ? 'مدفوع زيادة' : 'الباقي'} {poundsText(Math.abs(left(driver)))}</Text>
          </View>
          <Text style={{ color: color.text, fontSize: 16, fontWeight: '900', writingDirection: 'ltr', textAlign: 'left' }}>{poundsText(driver.fee[period])}</Text>
          <Text style={{ color: color.muted, fontSize: 20, fontWeight: '700' }}>‹</Text>
        </Pressable>)}
      </View> : <AdminEmpty title="ما في طلبات موصّلة بهالمدة" hint="كل سائق وصّل طلب بيظهر هون مع مجموع أجور التوصيل." />}
      <Text style={{ color: color.muted, fontSize: 12.5, lineHeight: 19, textAlign: 'right', writingDirection: 'rtl', paddingHorizontal: 4 }}>الرقم = أجرة التوصيل كاملة متل ما دفعها الزبون. توصيل الهدية بينحسب 0. الباقي = كل الأجور ناقص الدفعات المسجّلة.</Text>
    </>}
    <Modal visible={payOpen && !!driverId} transparent statusBarTranslucent navigationBarTranslucent animationType="slide" onRequestClose={() => setPayOpen(false)}>
      <KeyboardAvoidingView style={{ flex: 1, justifyContent: 'flex-end' }} behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' }} onPress={() => setPayOpen(false)} accessibilityRole="button" accessibilityLabel="إغلاق" />
        <View style={{ backgroundColor: color.surface, borderTopLeftRadius: 26, borderTopRightRadius: 26, borderTopWidth: 1, borderColor: color.border, padding: 16, paddingBottom: 24 + insets.bottom, gap: 10 }}>
          <View style={{ alignSelf: 'center', width: 42, height: 4, borderRadius: 2, backgroundColor: color.border }} />
          <Text style={{ color: color.text, fontSize: 19, fontWeight: '900', textAlign: 'right' }}>دفعة من {picked?.name ?? 'السائق'}</Text>
          <Text style={{ color: color.muted, fontSize: 13, textAlign: 'right', writingDirection: 'rtl' }}>الباقي عليه {poundsText(Math.max(0, pickedLeft))} ل.س</Text>
          <TextInput value={amount} onChangeText={(value) => setAmount(amountFieldText(value))} keyboardType="number-pad" placeholder="المبلغ اللي استلمتو · بالليرة الجديدة" placeholderTextColor={color.muted} style={[input, { fontSize: 20, fontWeight: '900', color: color.primary }]} accessibilityLabel="مبلغ الدفعة" />
          <MoneyFieldHint text={amount} color={color.muted} />
          {pickedLeft > 0 ? <Pressable onPress={() => setAmount(poundsField(pickedLeft))} accessibilityRole="button" style={{ alignSelf: 'flex-end', minHeight: 36, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: color.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: color.text, fontSize: 13, fontWeight: '800' }}>كامل الباقي · {poundsText(pickedLeft)}</Text></Pressable> : null}
          <TextInput value={note} onChangeText={(value) => setNote(value.slice(0, 200))} placeholder="ملاحظة (اختياري)" placeholderTextColor={color.muted} style={input} accessibilityLabel="ملاحظة الدفعة" />
          <Pressable disabled={paying || !online || !amount} onPress={() => void submitPayment()} accessibilityRole="button" style={{ minHeight: 52, borderRadius: 16, backgroundColor: color.primary, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, opacity: paying || !online || !amount ? 0.5 : 1 }}>{paying ? <ActivityIndicator size="small" color={color.background} /> : null}<Text style={{ color: color.background, fontSize: 16, fontWeight: '900' }}>{paying ? 'لحظة…' : 'تسجيل الدفعة'}</Text></Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  </AdminTabShell>;
}

type AdminReport = Database['public']['Tables']['order_disputes']['Row'];
type AdminReportOrder = Pick<Database['public']['Tables']['orders']['Row'], 'id'  | 'customer_id' | 'driver_id'>;
type AdminReportsData = { reports: AdminReport[]; orderMap: Record<string, AdminReportOrder>; names: Record<string, string> };
// Resolved reports, for looking back. Open ones wait in the orders tab under «بدها قرارك».
function AdminReportsPage({ userId, onBack }: { userId: string; onBack: () => void }) {
  const { colors: color } = useMobileTheme();
  const adminTone = useAdminTone();
  const online = useInternetAvailable();
  const [, setMessage] = useToastMessage();
  const memoryKey = cacheKey(userId, 'admin-reports');
  const [cached] = useState(() => readMemory<AdminReportsData>(memoryKey)?.value ?? null);
  const [reports, setReports] = useState<AdminReport[]>(cached?.reports ?? []);
  const [orderMap, setOrderMap] = useState<Record<string, AdminReportOrder>>(cached?.orderMap ?? {});
  const [names, setNames] = useState<Record<string, string>>(cached?.names ?? {});
  const [loading, setLoading] = useState(!cached);
  const [refreshing, setRefreshing] = useState(false);
  const channelKey = useRef(newRequestKey());
  const refresh = useCallback(async () => {
    if (!supabase) return;
    const reportResult = await supabase.from('order_disputes').select('id,order_id,opened_by,reason,details,created_at,resolved_at,resolution,idempotency_key,previous_order_status,resolved_by').order('created_at', { ascending: false }).limit(100);
    let nameMap = readMemory<AdminReportsData>(memoryKey)?.value.names ?? knownAdminNames();
    if (reportResult.error) setMessage('ما قدرنا نحمّل البلاغات.');
    else {
      const rows = reportResult.data ?? [];
      const ids = [...new Set(rows.map((row) => row.order_id))];
      const previous = readMemory<AdminReportsData>(memoryKey)?.value.orderMap ?? {};
      // Who opened or closed each report is known now; the customer and driver come with the orders,
      // so those names are asked for right after (usually already known from the orders tab).
      const people = rows.flatMap((row) => [row.opened_by, row.resolved_by]);
      const [orderResult] = await Promise.all([ids.length ? supabase.from('orders').select('id,customer_id,driver_id').in('id', ids) : Promise.resolve(null), loadAdminNames(people)]);
      const nextOrders = orderResult && !orderResult.error ? Object.fromEntries((orderResult.data ?? []).map((order) => [order.id, order])) : previous;
      nameMap = await loadAdminNames([...people, ...Object.values(nextOrders).flatMap((order) => [order.customer_id, order.driver_id])]);
      setReports(rows); setOrderMap(nextOrders);
      writeMemory(memoryKey, { reports: rows, orderMap: nextOrders, names: nameMap });
    }
    setNames(nameMap); setLoading(false);
  }, [setMessage, memoryKey]);
  const { onRealtime, refreshNow } = useAdminTabRefresh(true, refresh, memoryKey);
  useEffect(() => {
    if (!supabase || !online) return;
    const channel = supabase.channel(`admin-mobile-reports-${channelKey.current}`).on('postgres_changes', { event: '*', schema: 'public', table: 'order_disputes' }, onRealtime).subscribe();
    return () => { void supabase?.removeChannel(channel); };
  }, [online, onRealtime]);
  const list = reports.filter((row) => !!row.resolved_at);
  const nameOf = (id: string | null) => id ? (names[id] ?? '#' + id.slice(0, 6)) : '—';
  const manualRefresh = async () => { if (!online && !(await recheckBackend())) { setMessage('التحديث يحتاج اتصالاً بالإنترنت.'); return; } setRefreshing(true); invalidateAdminNames(); await refreshNow(); setRefreshing(false); };
  return <AdminTabShell title="سجل البلاغات" subtitle="المحلولة · المفتوحة بتطلع بالطلبات" onBack={onBack} onRefresh={() => void manualRefresh()} refreshing={refreshing}>
    {loading ? <ActivityIndicator color={color.primary} style={{ margin: 24 }} /> : list.length ? list.map((report) => {
      const order = orderMap[report.order_id];
      const fromCustomer = order ? report.opened_by === order.customer_id : false;
      return <View key={report.id} style={{ backgroundColor: color.surface, borderColor: color.border, borderWidth: 1, borderRadius: 18, padding: 13, gap: 8 }}>
        <View style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 8 }}><AdminPill label="محلول" tone="ok" /><Text numberOfLines={1} style={{ flex: 1, color: color.muted, fontSize: 12.5, textAlign: 'right', writingDirection: 'rtl' }}>#{report.order_id.slice(0, 4)} · من {fromCustomer ? 'الزبون' : 'السائق'} {nameOf(report.opened_by)} · {timeAgo(report.created_at)}</Text></View>
        <Text style={{ color: color.text, fontSize: 15, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl' }}>{report.reason}</Text>
        {report.details ? <Text selectable style={{ color: color.muted, fontSize: 13.5, lineHeight: 21, textAlign: 'right', writingDirection: 'rtl' }}>{report.details}</Text> : null}
        <View style={{ backgroundColor: adminTone.ok.bg, borderRadius: 12, padding: 10 }}><Text style={{ color: adminTone.ok.fg, fontSize: 13.5, fontWeight: '800', textAlign: 'right', writingDirection: 'rtl' }}>✓ {report.resolution}</Text></View>
      </View>;
    }) : <AdminEmpty title="ما في بلاغات محلولة" hint="لما تحل بلاغ من صفحة الطلب، بيطلع هون مع الحل." />}
  </AdminTabShell>;
}

/** Driver invite links: the active ones, create (the header plus on the drivers tab) and revoke. */
function useDriverInvites() {
  const insets = useSafeAreaInsets();
  const { colors: color } = useMobileTheme();
  const online = useInternetAvailable();
  const [, setMessage] = useToastMessage();
  const [invites, setInvites] = useState<AdminInviteRow[]>([]);
  const [newInvite, setNewInvite] = useState<{ webLink: string; appLink: string; token: string } | null>(null);
  const [creating, setCreating] = useState(false);
  const load = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.from('driver_invites').select('id,expires_at,redeemed_at,revoked_at,created_at').order('created_at', { ascending: false }).limit(30);
    if (!error) setInvites(data ?? []);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 60 * 1000); return () => clearInterval(timer); }, []);
  const activeInvites = invites.filter((invite) => !invite.redeemed_at && !invite.revoked_at && Date.parse(invite.expires_at) > now);
  const createInvite = async () => {
    if (!supabase || creating) return;
    setCreating(true);
    const { data, error } = await supabase.rpc('admin_create_driver_invite');
    setCreating(false);
    if (error || !data) { setMessage(permissionRefusal(error) || 'ما قدرنا ننشئ الدعوة. جرّب مرة ثانية.'); return; }
    const base = (process.env.EXPO_PUBLIC_APP_URL?.trim() || 'https://labbayk.expo.app').replace(/\/+$/, '');
    setNewInvite({ token: data, webLink: `${base}/?invite=${data}`, appLink: `labbayk:///?invite=${data}` });
    await load();
  };
  const shareInvite = async () => {
    if (!newInvite) return;
    try { await Share.share({ message: `دعوة للانضمام لفريق سائقي لَبّيك.\n\nرابط الويب (بيشتغل على أي جهاز):\n${newInvite.webLink}\n\nرابط التطبيق (إذا منزّله):\n${newInvite.appLink}\n\nأو الصق هالرمز بالتطبيق:\n${newInvite.token}` }); } catch { setMessage('ما قدرنا نفتح المشاركة. انسخ الرابط يدوياً.'); }
  };
  const [revoking, setRevoking] = useState('');
  const revokeInvite = async (id: string) => {
    if (!supabase || revoking) return;
    if (!(await confirmAction('إلغاء الدعوة؟', 'الرابط ما رح يشتغل بعد هلأ.', 'إلغاء الدعوة'))) return;
    setRevoking(id);
    const { error } = await supabase.from('driver_invites').update({ revoked_at: new Date().toISOString() }).eq('id', id);
    setRevoking('');
    if (error) { setMessage(permissionRefusal(error) || 'ما قدرنا نلغي الدعوة.'); return; }
    setMessage('تم إلغاء رابط الدعوة.'); await load();
  };
  const sheet = <>
    <Modal visible={!!newInvite} transparent statusBarTranslucent navigationBarTranslucent animationType="slide" onRequestClose={() => setNewInvite(null)}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' }} onPress={() => setNewInvite(null)} accessibilityRole="button" accessibilityLabel="إغلاق" />
        <View style={{ backgroundColor: color.surface, borderTopLeftRadius: 26, borderTopRightRadius: 26, borderTopWidth: 1, borderColor: color.border, padding: 16, paddingBottom: 26 + insets.bottom, gap: 10 }}>
          <View style={{ alignSelf: 'center', width: 42, height: 4, borderRadius: 2, backgroundColor: color.border }} />
          <Text style={{ color: color.text, fontSize: 19, fontWeight: '900', textAlign: 'right' }}>دعوة سائق جاهزة</Text>
          <Text style={{ color: color.muted, fontSize: 13.5, lineHeight: 22, textAlign: 'right' }}>أرسل الرابط للسائق. بيفتحه وبيسجّل دخوله وبيصير سائق مباشرة بدون مراجعة. الرابط لمرة وحدة وبينتهي بعد 7 أيام. ما رح تقدر تشوفه مرة ثانية بعد ما تسكّر هالشاشة.</Text>
          {([['رابط الويب', newInvite?.webLink], ['رابط التطبيق', newInvite?.appLink]] as const).map(([label, link]) => <View key={label} style={{ backgroundColor: color.background, borderColor: color.border, borderWidth: 1, borderRadius: 14, padding: 12, gap: 4 }}><Text style={{ color: color.muted, fontSize: 12, fontWeight: '800', textAlign: 'right' }}>{label}</Text><Text selectable style={{ color: color.text, fontSize: 12, lineHeight: 19, textAlign: 'left', writingDirection: 'ltr' }}>{link}</Text></View>)}
          <Pressable onPress={() => void shareInvite()} accessibilityRole="button" style={{ minHeight: 52, borderRadius: 16, backgroundColor: color.primary, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: color.background, fontSize: 16, fontWeight: '900' }}>مشاركة الدعوة</Text></Pressable>
          <Pressable onPress={() => setNewInvite(null)} accessibilityRole="button" style={{ minHeight: 46, borderRadius: 14, borderWidth: 1, borderColor: color.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: color.text, fontSize: 14.5, fontWeight: '800' }}>تم</Text></Pressable>
        </View>
      </View>
    </Modal>
  </>;
  return { activeInvites, now, creating, revoking, online, createInvite, revokeInvite, sheet };
}

/** «عروض لَبّيك»: the welcome offer (a customer's first orders delivered for free). */
/** The label of the address row a phone order carries; the admin lists tell such an order by it. */
const PHONE_ORDER_LABEL = 'طلب هاتفي';
/** «طلب هاتفي»: the admin writes down an order a customer gave by a call or a voice message. */
function AdminPhoneOrderPage({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const { colors: color } = useMobileTheme();
  const towns = DELIVERY_CITIES.filter((town) => !town.off).map((town) => town.name);
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState(towns[0] ?? '');
  const [neighborhood, setNeighborhood] = useState('');
  const [landmark, setLandmark] = useState('');
  const [request, setRequest] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // One key for this page: a second tap or a retry after a lost answer is the same order, not a new one.
  const [requestKey] = useState(newRequestKey);
  const cleanPhone = normalizeDigits(phone).replace(/[\s\-()]/g, '');
  const phoneOk = /^\+?\d{7,15}$/.test(cleanPhone);
  const submit = async () => {
    if (!supabase || busy) return;
    if (!phoneOk) { setError('اكتب رقم الزبون صح، أرقام بس.'); return; }
    if (!neighborhood.trim()) { setError('اكتب عنوان الزبون.'); return; }
    if (!request.trim()) { setError('اكتب شو بدو الزبون.'); return; }
    setBusy(true); setError('');
    try {
      const { error: failure } = await supabase.rpc('admin_create_phone_order', { p_idempotency_key: requestKey, p_customer_phone: cleanPhone, p_city: city, p_neighborhood: neighborhood.trim(), p_landmark: landmark.trim() || null, p_request_text: request.trim() });
      if (failure) {
        setError(isSchemaError(failure) ? 'الطلب الهاتفي لسا ما تفعّل بقاعدة البيانات.' : /Delivery is closed/i.test(failure.message ?? '') ? 'التوصيل مسكّر هلق. افتح التوصيل وبعدها سجّل الطلب.' : isNetworkError(failure) ? 'ما في اتصال. جرّب مرة تانية.' : 'ما قدرنا نسجّل الطلب. جرّب مرة تانية.');
        return;
      }
      onDone();
    } catch { setError('ما في اتصال. جرّب مرة تانية.'); } finally { setBusy(false); }
  };
  const label = { color: color.muted, fontSize: 12.5, fontWeight: '800', textAlign: 'right', writingDirection: 'rtl', marginBottom: 6 } as const;
  const field = { minHeight: 50, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: color.border, backgroundColor: color.raised, color: color.text, textAlign: 'right', fontSize: 15 } as const;
  return <AdminTabShell title="طلب هاتفي" subtitle="زبون طلب باتصال أو بتسجيل صوتي" keyboard onBack={onBack}>
    <View style={{ direction: 'rtl', gap: 14, padding: 14, borderRadius: 20, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface }}>
      <View><Text style={label}>رقم الزبون</Text><TextInput value={phone} onChangeText={(value) => { setPhone(value); setError(''); }} editable={!busy} keyboardType="phone-pad" maxLength={24} placeholder="09xxxxxxxx" placeholderTextColor={color.muted} style={[field, { writingDirection: 'ltr' }]} accessibilityLabel="رقم الزبون" /></View>
      <View><Text style={label}>البلدة</Text><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {towns.map((town) => { const on = town === city; return <Pressable key={town} disabled={busy} onPress={() => setCity(town)} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={town} style={{ minHeight: 40, paddingHorizontal: 14, borderRadius: 13, borderWidth: 1, borderColor: on ? color.primary : color.border, backgroundColor: on ? color.primary : color.raised, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: on ? color.background : color.text, fontSize: 14, fontWeight: '800' }}>{town}</Text></Pressable>; })}
      </View></View>
      <View><Text style={label}>العنوان</Text><TextInput value={neighborhood} onChangeText={(value) => { setNeighborhood(value); setError(''); }} editable={!busy} maxLength={100} placeholder="الحي أو الشارع" placeholderTextColor={color.muted} style={field} accessibilityLabel="عنوان الزبون" /></View>
      <View><Text style={label}>علامة قريبة (اختياري)</Text><TextInput value={landmark} onChangeText={setLandmark} editable={!busy} maxLength={160} placeholder="مثال: جنب المدرسة" placeholderTextColor={color.muted} style={field} accessibilityLabel="علامة قريبة" /></View>
      <View><Text style={label}>شو بدو؟</Text><TextInput value={request} onChangeText={(value) => { setRequest(value); setError(''); }} editable={!busy} maxLength={4000} multiline textAlignVertical="top" placeholder="مثال: ربطة خبز وكيلو بندورة" placeholderTextColor={color.muted} style={[field, { minHeight: 96, paddingTop: 12, paddingBottom: 12 }]} accessibilityLabel="طلب الزبون" /></View>
      {error ? <Text accessibilityLiveRegion="polite" style={{ color: color.danger ?? '#FF8A80', fontSize: 13.5, fontWeight: '800', textAlign: 'right', writingDirection: 'rtl' }}>{error}</Text> : null}
      <Pressable onPress={() => void submit()} disabled={busy} accessibilityRole="button" accessibilityState={{ disabled: busy, busy }} style={{ minHeight: 52, borderRadius: 16, backgroundColor: color.primary, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.6 : 1 }}>{busy ? <ActivityIndicator color={color.background} /> : <Text style={{ color: color.background, fontSize: 16, fontWeight: '900' }}>سجّل الطلب</Text>}</Pressable>
      <Text style={{ color: color.muted, fontSize: 12.5, lineHeight: 19, textAlign: 'right', writingDirection: 'rtl' }}>بعد التسجيل بينزل الطلب بقائمة الطلبات. حدّد أجرة التوصيل وابعتو للسائقين متل أي طلب.</Text>
    </View>
  </AdminTabShell>;
}

function AdminOffersPage({ onBack, owner, light }: { onBack: () => void; owner: boolean; light: boolean }) {
  const { colors } = useMobileTheme();
  return <AdminTabShell title="عروض لَبّيك" subtitle="هدايا التوصيل للزبائن" keyboard onBack={onBack}>
    {owner ? <TimedDeliveryOfferCard palette={colors} light={light} /> : null}
    {owner ? <HomeDealsSwitchCard palette={colors} /> : null}
    {owner ? <TopOrderedSwitchCard palette={colors} /> : null}
    <AdminWelcomeOfferCard />
    <AdminDeliveryGiftCard />
  </AdminTabShell>;
}

type GiftCustomer = Database['public']['Functions']['admin_find_gift_customers']['Returns'][number];

function AdminDeliveryGiftCard() {
  const { colors: c } = useMobileTheme();
  const online = useInternetAvailable();
  const toast = useAppToast();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GiftCustomer[] | null>(null);
  const [selected, setSelected] = useState<GiftCustomer | null>(null);
  const [errorText, setErrorText] = useState('');
  const [saving, setSaving] = useState(false);
  const [retry, setRetry] = useState(0);
  const requestId = useRef('');
  const term = query.trim();
  useEffect(() => {
    const client = supabase;
    if (!client || !online || term.length < 2 || selected) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const { data, error } = await client.rpc('admin_find_gift_customers', { p_query: term });
        if (error) throw error;
        if (active) { setResults(data); setErrorText(''); }
      } catch {
        if (active) setErrorText('تعذّر البحث. اضغط للمحاولة من جديد.');
      }
    }, 350);
    return () => { active = false; clearTimeout(timer); };
  }, [term, online, selected, retry]);

  const changeQuery = (text: string) => {
    if (text.trim() !== term || selected) { setSelected(null); setResults(null); setErrorText(''); }
    setQuery(text);
  };
  const identify = (person: GiftCustomer) => person.phone_tail ? 'آخر ٤ أرقام من الموبايل ' + person.phone_tail : 'رقم الحساب ' + person.customer_id.slice(0, 6);
  const send = async () => {
    if (!supabase || !online || !selected || saving) return;
    setSaving(true);
    try {
      if (!await confirmPositive('إرسال توصيلة ببلاش؟', selected.customer_name + ' · ' + identify(selected) + '\nرح يوصله إشعار، والتوصيل علينا بأول طلب جديد.', 'إرسال الهدية')) return;
      const { data, error } = await supabase.rpc('admin_grant_delivery_gift', { p_customer_id: selected.customer_id, p_request_id: requestId.current });
      if (error || !data) throw error;
      toast(data === 'already_active' ? 'عنده هدية لسه ما استعملها. ما بعتنا إشعار تاني.' : 'تم إرسال الهدية لـ' + selected.customer_name, 'success');
      changeQuery('');
    } catch {
      setErrorText('ما تأكدنا من إرسال الهدية. فيك تعيد المحاولة بأمان.');
    } finally { setSaving(false); }
  };
  const rtlText = { textAlign: 'right', writingDirection: 'rtl' } as const;
  const label = { color: c.text, fontSize: 15, fontWeight: '900', ...rtlText } as const;
  const hint = { color: c.muted, fontSize: 12.5, lineHeight: 20, ...rtlText } as const;
  return <>
    <Text style={[label, { marginTop: 10, paddingHorizontal: 2 }]}>هدية لزبون واحد</Text>
    <View style={{ backgroundColor: c.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border, padding: 14, gap: 12 }}>
      <View style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ backgroundColor: c.raised, padding: 11, borderRadius: 14 }}>
          <SymbolView name={{ ios: 'gift', android: 'redeem', web: 'redeem' }} size={22} tintColor={c.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={label}>توصيلة وحدة ببلاش</Text>
          <Text style={hint}>بتنطبق تلقائياً على أول طلب جديد، حتى لو طلب من قبل.</Text>
        </View>
      </View>
      {selected ? <View style={{ flexDirection: 'row', direction: 'rtl', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1 }}><Text style={label}>{selected.customer_name}</Text><Text style={hint}>{identify(selected)}</Text></View>
        <Pressable disabled={saving} onPress={() => changeQuery('')} accessibilityRole="button" hitSlop={8} style={{ minHeight: 42, justifyContent: 'center' }}>
          <Text style={[label, { color: c.primary, fontSize: 13 }]}>تغيير الزبون</Text>
        </Pressable>
      </View> : <TextInput value={query} onChangeText={changeQuery} maxLength={80} placeholder="ابحث باسم الزبون" accessibilityLabel="ابحث باسم الزبون"
        autoCorrect={false} returnKeyType="search" placeholderTextColor={c.muted} style={{ color: c.text, fontSize: 15, minHeight: 48, borderRadius: 14, borderColor: c.border, borderWidth: 1, backgroundColor: c.raised, paddingHorizontal: 13, ...rtlText }} />}
      {!online ? <Text style={hint}>البحث وإرسال الهدية بيحتاجوا اتصال بالإنترنت.</Text>
        : errorText ? <Pressable disabled={!!selected} onPress={() => { setErrorText(''); setRetry((n) => n + 1); }}><Text style={hint}>{errorText}</Text></Pressable>
        : !selected && term.length >= 2 ? results === null ? <ActivityIndicator color={c.primary} /> : results.length === 0 ? <Text style={hint}>ما لقينا زبون بهالاسم.</Text>
        : results.map((person) => <Pressable key={person.customer_id} disabled={person.has_gift} accessibilityRole="button" onPress={() => {
          requestId.current = newRequestKey(); setSelected(person); Keyboard.dismiss();
        }} style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 54, borderTopWidth: 1, borderTopColor: c.border, paddingTop: 8 }}>
          <View style={{ flex: 1 }}><Text style={label}>{person.customer_name}</Text><Text style={hint}>{identify(person)}</Text></View>
          <Text style={[hint, { color: person.has_gift ? c.muted : c.primary, fontWeight: '800' }]}>{person.has_gift ? 'عنده هدية' : 'اختيار'}</Text>
        </Pressable>) : null}
      {selected ? <Pressable disabled={saving || !online} onPress={() => void send()} accessibilityRole="button"
        style={{ borderRadius: 15, backgroundColor: c.primary, minHeight: 50, alignItems: 'center', justifyContent: 'center', opacity: saving || !online ? 0.6 : 1 }}>
        {saving ? <ActivityIndicator color={c.background} /> : <Text style={[label, { color: c.background }]}>إرسال الهدية</Text>}
      </Pressable> : null}
    </View>
  </>;
}

/** Welcome offer switch: a customer's first orders are delivered for free, and LABBAYK pays the driver's fee. */
function AdminWelcomeOfferCard() {
  const { colors: color } = useMobileTheme();
  const online = useInternetAvailable();
  const [, setMessage] = useToastMessage();
  const [saved, setSaved] = useState<{ enabled: boolean; orders: number } | 'missing' | 'failed' | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    void supabase.from('app_offers').select('welcome_enabled,welcome_free_orders').eq('id', 1).maybeSingle().then(({ data, error }) => {
      if (!live) return;
      if (error || !data) { setSaved(isSchemaError(error) ? 'missing' : 'failed'); return; }
      setSaved({ enabled: data.welcome_enabled, orders: data.welcome_free_orders }); setEnabled(data.welcome_enabled);
    });
    return () => { live = false; };
  }, [reloadKey]);
  const load = () => setReloadKey((key) => key + 1);
  const card = { backgroundColor: color.surface, borderColor: color.border, borderWidth: 1, borderRadius: 18 } as const;
  const title = <Text style={{ color: color.text, fontSize: 15, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl', paddingHorizontal: 2, marginTop: 8 }}>هدية الترحيب</Text>;
  if (saved === null) return null;
  if (saved === 'missing' || saved === 'failed') return <>{title}<View style={[card, { padding: 14, gap: 8 }]}>
    <Text style={{ color: color.muted, fontSize: 13, lineHeight: 21, textAlign: 'right', writingDirection: 'rtl' }}>{saved === 'missing' ? 'هالعرض بيحتاج تحديث قاعدة البيانات أولاً (ملف welcome_free_deliveries). بعد ما تشغّله بيظهر زر التفعيل هون.' : 'ما قدرنا نحمّل إعدادات هدية الترحيب.'}</Text>
    {saved === 'failed' ? <Pressable onPress={() => { setSaved(null); load(); }} accessibilityRole="button" style={{ alignSelf: 'flex-end', minHeight: 40, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: color.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: color.text, fontSize: 13.5, fontWeight: '800' }}>حاول مرة ثانية</Text></Pressable> : null}
  </View></>;
  const dirty = enabled !== saved.enabled;
  const ready = dirty && reason.trim().length >= 5 && online && !saving;
  const save = async () => {
    if (!supabase || !ready) return;
    const ok = await (enabled ? confirmPositive : confirmAction)(enabled ? 'تفعيل هدية الترحيب؟' : 'إيقاف هدية الترحيب؟', enabled ? `كل زبون بياخد توصيل ببلاش على أول ${ordersLabel(saved.orders)} بعد التفعيل، حتى لو طلب من قبل. كل تفعيل جديد بيبدأ العدّاد من جديد. السائق ما بياخد أجرة توصيل من الزبون، وإنت بتتفاهم مع السائق يدوياً.` : 'الطلبات الجديدة بترجع بأجرة توصيل عادية. الطلبات اللي أخدت الهدية بتحتفظ فيها.', enabled ? 'تفعيل' : 'إيقاف');
    if (!ok) return;
    setSaving(true);
    const { error } = await supabase.rpc('set_welcome_offer', { p_enabled: enabled, p_free_orders: saved.orders, p_reason: reason.trim() });
    setSaving(false);
    if (error) { setMessage('ما انحفظ التغيير. تأكد من صلاحية المدير ومن الاتصال.'); load(); return; }
    setReason(''); setMessage(enabled ? 'هدية الترحيب شغّالة.' : 'هدية الترحيب موقوفة.'); load();
  };
  const input = { color: color.text, backgroundColor: color.background, borderColor: color.border, borderWidth: 1, borderRadius: 13, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, textAlign: 'right' } as const;
  return <>
    {title}
    <View style={[card, { direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10 }]}>
      <View style={{ flex: 1 }}><Text style={{ color: color.text, fontSize: 14.5, fontWeight: '800', textAlign: 'right', writingDirection: 'rtl' }}>أول {ordersLabel(saved.orders)} توصيلها ببلاش</Text><Text style={{ color: color.muted, fontSize: 12.5, textAlign: 'right', writingDirection: 'rtl', marginTop: 2 }}>{saved.enabled ? 'شغّالة هلق' : 'موقوفة هلق'}</Text></View>
      <Switch value={enabled} disabled={saving} onValueChange={setEnabled} accessibilityLabel="تفعيل هدية الترحيب" trackColor={{ false: color.border, true: color.primary }} thumbColor="#FFFFFF" />
    </View>
    <Text style={{ color: color.muted, fontSize: 12.5, lineHeight: 20, textAlign: 'right', writingDirection: 'rtl', paddingHorizontal: 4 }}>الزبون بيدفع ثمن المشتريات بس على أول {ordersLabel(saved.orders)} (الطلبات الملغية ما بتنحسب). السائق ما بياخد أجرة من الزبون، وإنت بتتفاهم معو يدوياً.</Text>
    {dirty ? <View style={{ gap: 6 }}>
      <Text style={{ color: color.text, fontSize: 12.5, fontWeight: '800', textAlign: 'right', writingDirection: 'rtl' }}>سبب التغيير (5 أحرف على الأقل)</Text>
      <TextInput value={reason} onChangeText={(value) => setReason(value.slice(0, 500))} editable={!saving} placeholder="مثال: إطلاق هدية الترحيب" placeholderTextColor={color.muted} maxLength={500} style={input} accessibilityLabel="سبب تغيير هدية الترحيب" />
    </View> : null}
    {dirty ? <Pressable disabled={!ready} onPress={() => void save()} accessibilityRole="button" accessibilityState={{ disabled: !ready, busy: saving }} style={{ minHeight: 50, borderRadius: 15, backgroundColor: color.primary, alignItems: 'center', justifyContent: 'center', opacity: ready ? 1 : 0.45 }}>{saving ? <ActivityIndicator color={color.background} /> : <Text style={{ color: color.background, fontSize: 15, fontWeight: '900' }}>{enabled ? 'تفعيل هدية الترحيب' : 'إيقاف هدية الترحيب'}</Text>}</Pressable> : null}
  </>;
}

/** One tappable row of the account screen: icon, title, hint and a trailing pill, switch or chevron. */
/** «تحديث التطبيق» in the admin's account page: the same press and the same small line as everyone else's. */
function AdminUpdateNowRow() {
  const { colors: color } = useMobileTheme();
  const state = useUpdateNow();
  return <View>
    <AdminListRow title="تحديث التطبيق" hint={state.hint} symbol={{ ios: 'arrow.triangle.2.circlepath', android: 'sync', web: 'sync' }} onPress={state.working ? undefined : state.run} trailing={<UpdateNowLabel state={state} colors={{ accent: color.primary, onAccent: color.background, raised: color.raised, muted: color.muted }} />} />
    {state.step === 'idle' ? null : <View style={{ paddingHorizontal: 14, paddingBottom: 10 }}><UpdateNowStrip state={state} colors={{ text: color.text, raised: color.raised, accent: color.primary, danger: adminTone.bad.fg }} /></View>}
  </View>;
}
function AdminListRow({ title, hint, symbol, onPress, tint, trailing }: { title: string; hint?: string; symbol: { ios: SFSymbol; android: AndroidSymbol; web: AndroidSymbol }; onPress?: () => void; tint?: string; trailing?: ReactNode }) {
  const { colors: color } = useMobileTheme();
  return <Pressable disabled={!onPress} onPress={onPress} accessibilityRole="button" style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 60, paddingHorizontal: 14, paddingVertical: 10 }}>
    <SymbolView name={symbol} tintColor={tint ?? color.muted} size={19} />
    <View style={{ flex: 1, minWidth: 0 }}><Text style={{ color: tint ?? color.text, fontSize: 14.5, fontWeight: '800', textAlign: 'right', writingDirection: 'rtl' }}>{title}</Text>{hint ? <Text style={{ color: color.muted, fontSize: 12.5, lineHeight: 18, textAlign: 'right', writingDirection: 'rtl', marginTop: 1 }}>{hint}</Text> : null}</View>
    {trailing ?? (onPress ? <SymbolView name={{ ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' }} tintColor={color.muted} size={16} /> : null)}
  </Pressable>;
}
function AdminGroup({ title, end, children }: { title?: string; end?: ReactNode; children: ReactNode }) {
  const { colors: color } = useMobileTheme();
  const rows = Children.toArray(children);
  return <View style={{ gap: 8 }}>
    {title ? <View style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, paddingHorizontal: 2, marginTop: 4 }}><Text style={{ color: color.text, fontSize: 15, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl' }}>{title}</Text>{typeof end === 'string' ? <Text style={{ color: color.muted, fontSize: 12.5, fontWeight: '700' }}>{end}</Text> : end}</View> : null}
    <View style={{ backgroundColor: color.surface, borderColor: color.border, borderWidth: 1, borderRadius: 18, overflow: 'hidden' }}>{rows.map((row, index) => <View key={index} style={{ borderTopWidth: index ? 1 : 0, borderTopColor: color.border }}>{row}</View>)}</View>
  </View>;
}

const welcomeOfferSeen: Seen<boolean> = {
  key: 'welcome-offer-on',
  load: async () => {
    if (!supabase) return null;
    const { data, error } = await supabase.from('app_offers').select('welcome_enabled').eq('id', 1).maybeSingle();
    return !error && data ? data.welcome_enabled : null;
  },
};
const adminAccountShownSeen: Seen<boolean> = { key: 'admin-account-shown', load: async () => null };
/** Everything «حسابي والإعدادات» waits for before it draws. The vote totals are the owner's only. */
const ADMIN_ACCOUNT_SEEN: readonly Seen<unknown>[] = [adminDutySeen, downloadCountsSeen, deliveryHoursSeen, welcomeOfferSeen];
const OWNER_ACCOUNT_SEEN: readonly Seen<unknown>[] = [...ADMIN_ACCOUNT_SEEN, shamTripVotesSeen];
const adminAccountSeen = (owner: boolean) => owner ? OWNER_ACCOUNT_SEEN : ADMIN_ACCOUNT_SEEN;

// «حسابي والإعدادات» while its answers load for the first time: the page's own shape, pulsing.
function AdminAccountSkeleton() {
  const { colors: color } = useMobileTheme();
  const card = { backgroundColor: color.surface, borderColor: color.border, borderWidth: 1, borderRadius: 18 } as const;
  const lines = (first: number | `${number}%`, second: number | `${number}%`) => <View style={{ flex: 1, gap: 8, alignItems: 'flex-start' }}>{sk(first, 13)}{sk(second, 10)}</View>;
  const group = (title: number, rows: (number | `${number}%`)[]) => <View style={{ gap: 8 }}>
    <View style={{ direction: 'rtl', alignItems: 'flex-start', paddingHorizontal: 2, marginTop: 4 }}>{sk(title, 14)}</View>
    <View style={[card, { overflow: 'hidden' }]}>{rows.map((width, index) => <View key={index} style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 60, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: index ? 1 : 0, borderTopColor: color.border }}>{sk(19, 19, { borderRadius: 6 })}{lines(width, '72%')}{sk(8, 14, { borderRadius: 4 })}</View>)}</View>
  </View>;
  return <View accessibilityRole="progressbar" accessibilityLabel="جاري التحميل" style={{ gap: 14 }}>
    <View style={[card, { direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, paddingHorizontal: 14 }]}>{sk(11, 11, { borderRadius: 6 })}{lines(96, 150)}{sk(46, 27, { borderRadius: 14 })}</View>
    <View style={[card, { direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }]}>{sk(40, 40, { borderRadius: 13 })}{lines(110, 84)}{sk(86, 42, { borderRadius: 14 })}</View>
    {group(64, ['58%', '46%', '36%'])}
    {group(96, ['30%', '40%'])}
    {group(88, ['38%', '34%', '50%', '32%'])}
    {group(60, ['24%', '34%'])}
  </View>;
}

/** «حسابي والإعدادات»: opened from the «م» circle on every tab. */
function AdminAccountPage({ userId, email, owner, canAnnounce, canOffers, theme, onToggleTheme, onSignOut, feedbackUnread, onOpen }: { userId: string; email: string; /** the app owner: also sees «الأدمنية» */ owner: boolean; /** these two sections show only with the owner's permission */ canAnnounce: boolean; canOffers: boolean; theme: 'dark' | 'light'; onToggleTheme: () => void; onSignOut: () => void; feedbackUnread: number; onOpen: (page: AdminPage) => void }) {
  const { colors: color } = useMobileTheme();
  const adminTone = useAdminTone();
  const [refreshing, setRefreshing] = useState(false);
  // Opening the page asks the server again; what was seen last stays on screen until the answers come.
  const hours = useDeliveryHoursSummary(0);
  const shamVotes = useShamTripVotes(0, owner);
  const downloads = useDownloadCounts(0);
  const welcomeOn = useSeen(welcomeOfferSeen, 0);
  useSeen(adminDutySeen, 0);
  // The first time, nothing is drawn until every answer is in, so no row appears late and pushes the rest
  // down: a skeleton stands in. A slow connection is not waited for longer than a few seconds.
  const waiting = adminAccountSeen(owner);
  const answered = useSeenAnswered(waiting);
  // Once it has been drawn, it is never replaced by the skeleton again while the app stays open.
  const shownBefore = useSeenValue(adminAccountShownSeen) === true;
  const [waited, setWaited] = useState(false);
  const show = shownBefore || answered || waited;
  useEffect(() => { const timer = setTimeout(() => setWaited(true), 5000); return () => clearTimeout(timer); }, []);
  useEffect(() => { if (show && !shownBefore) setSeen(adminAccountShownSeen, true); }, [show, shownBefore]);
  // Pull to refresh: every answer again, and the account itself (a number confirmed elsewhere shows up).
  const refresh = async () => {
    if (!supabase || refreshing) return;
    setRefreshing(true);
    try { await Promise.all([...waiting.map((seen) => loadSeen(seen)), supabase.auth.refreshSession().catch(() => undefined)]); }
    finally { setRefreshing(false); }
  };
  if (!show) return <AdminTabShell title="حسابي والإعدادات" subtitle=""><AdminAccountSkeleton /></AdminTabShell>;
  const toggle = <View style={{ width: 46, height: 27, borderRadius: 14, backgroundColor: theme === 'dark' ? color.primary : color.border, justifyContent: 'center', paddingHorizontal: 3 }}><View style={{ alignSelf: theme === 'dark' ? 'flex-start' : 'flex-end', width: 21, height: 21, borderRadius: 11, backgroundColor: '#F5F5F5' }} /></View>;
  return <AdminTabShell title="حسابي والإعدادات" subtitle="" onRefresh={() => void refresh()} refreshing={refreshing}>
    <AdminDutyBar palette={color} light={theme === 'light'} />
    <AdminAccountCard palette={color} onEdit={() => onOpen('accountEdit')} />
    {/* The phone app turns notifications on by itself; in a browser somebody has to tap. */}
    {Platform.OS === 'web' ? <PushStatusCard userId={userId} /> : null}
    <AdminGroup title="متابعة">
      {downloads ? <AdminListRow title="تنزيل التطبيق من الباركود" hint={downloadCountsHint(downloads)} symbol={{ ios: 'qrcode', android: 'qr_code_2', web: 'qr_code_2' }} onPress={() => onOpen('downloads')} /> : null}
      <AdminListRow title="ملاحظات المستخدمين" hint="اقتراحات ومشاكل من التطبيق" symbol={{ ios: 'bubble.left', android: 'chat_bubble_outline', web: 'chat_bubble_outline' }} onPress={() => onOpen('feedback')} trailing={feedbackUnread ? <AdminPill label={`${feedbackUnread} جديدة`} tone="warn" /> : undefined} />
      <AdminListRow title="سجل البلاغات" hint="المحلولة · المفتوحة بتطلع بـ«بدها قرارك» بالطلبات" symbol={{ ios: 'flag', android: 'flag', web: 'flag' }} onPress={() => onOpen('reports')} />
      {shamVotes ? <AdminListRow title="رأي الزباين بـ«جبلي من الشام»" hint={`عجبت ${shamVotes.liked} · ما عجبت ${shamVotes.disliked} · كل زبون مرة وحدة`} symbol={{ ios: 'hand.thumbsup', android: 'thumb_up', web: 'thumb_up' }} onPress={() => onOpen('votes')} /> : null}
    </AdminGroup>
    {owner ? <AdminGroup title="صاحب التطبيق">
      <AdminListRow title="الأدمنية" hint="مين أدمن، مين متاح، والصلاحيات، وإضافة أو شيل أدمن" symbol={{ ios: 'person.2', android: 'group', web: 'group' }} onPress={() => onOpen('team')} />
      <AdminListRow title="الإحصائيات" hint="الطلبات ببلاش وبأجرة، الزباين، وباقي التفاصيل" symbol={{ ios: 'chart.bar.fill', android: 'bar_chart', web: 'bar_chart' }} onPress={() => onOpen('analytics')} />
      <AdminListRow title="سجل الأدمنية" hint="مين عمل شو وإيمتى" symbol={{ ios: 'list.bullet.rectangle', android: 'receipt_long', web: 'receipt_long' }} onPress={() => onOpen('activity')} />
    </AdminGroup> : null}
    <AdminGroup title="إعدادات العمل">
      {hours ? <AdminListRow title="أوقات التوصيل" hint={hours.hint} symbol={{ ios: 'clock', android: 'schedule', web: 'schedule' }} onPress={() => onOpen('hours')} trailing={<AdminPill label={hours.open ? 'مفتوح هلق' : 'مسكّر هلق'} tone={hours.open ? 'ok' : 'bad'} />} /> : null}
      {canAnnounce ? <AdminListRow title="إشعار للزباين" hint="اكتب عنوان ونص وابعتو لكل الزباين" symbol={{ ios: 'megaphone', android: 'campaign', web: 'campaign' }} onPress={() => onOpen('announce')} /> : null}
      <AdminListRow title="حظر زبون من الطلب" hint="ابحث بالرقم أو الإيميل وامنعو يبعت طلبات" symbol={{ ios: 'person.crop.circle.badge.xmark', android: 'person_off', web: 'person_off' }} onPress={() => onOpen('blocks')} />
      {canOffers ? <AdminListRow title="عروض لَبّيك" hint="هدية الترحيب وتوصيلة لزبون واحد" symbol={{ ios: 'gift', android: 'redeem', web: 'redeem' }} onPress={() => onOpen('offers')} trailing={welcomeOn === null ? undefined : <AdminPill label={welcomeOn ? 'الترحيب شغّال' : 'الترحيب موقوف'} tone={welcomeOn ? 'ok' : 'mute'} />} /> : null}
    </AdminGroup>
    <AdminGroup title="التطبيق">
      {appUpdatesEnabled ? <AdminUpdateNowRow /> : null}
      <AdminListRow title="المظهر" hint={`الوضع ${theme === 'dark' ? 'الداكن' : 'الفاتح'} · اضغط للتبديل`} symbol={{ ios: 'moon', android: 'dark_mode', web: 'dark_mode' }} onPress={onToggleTheme} trailing={toggle} />
      <AdminListRow title="تسجيل الخروج" hint="من حساب الإدارة على هالجهاز" symbol={{ ios: 'rectangle.portrait.and.arrow.right', android: 'logout', web: 'logout' }} tint={adminTone.bad.fg} trailing={<View />} onPress={() => { void confirmAction('تسجيل الخروج؟', 'رح تحتاج تدخل ببريد الإدارة وكلمة السر مرة ثانية.', 'خروج').then((ok) => { if (ok) onSignOut(); }); }} />
    </AdminGroup>
    <Text style={{ color: color.muted, fontSize: 12, textAlign: 'center', marginTop: 6 }}>{buildStamp}</Text>
  </AdminTabShell>;
}

/** «تنزيل التطبيق من الباركود»: the owner's download-page numbers, opened from «حسابي والإعدادات». */
function AdminDownloadsPage({ onBack }: { onBack: () => void }) {
  const { colors: color } = useMobileTheme();
  const [round, setRound] = useState(0);
  const counts = useDownloadCounts(round);
  return <AdminTabShell title="تنزيل التطبيق" subtitle="من صفحة الباركود" onBack={onBack} onRefresh={() => setRound((n) => n + 1)} refreshing={false}>
    {counts ? <DownloadCountsTable palette={color} counts={counts} /> : <View style={{ minHeight: 160, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={color.primary} /></View>}
  </AdminTabShell>;
}

const VOTE_LIST_SEEN: readonly Seen<unknown>[] = [shamTripVoteListSeen];
/** «رأي الزباين بـ«جبلي من الشام»»: the owner's page of who voted, opened from «حسابي والإعدادات». */
function AdminVotesScreen({ theme, onBack }: { theme: 'dark' | 'light'; onBack: () => void }) {
  const { colors: color } = useMobileTheme();
  // Opening asks the server again; the list seen last stays on screen until the answer comes.
  const list = useSeen(shamTripVoteListSeen, 0);
  const answered = useSeenAnswered(VOTE_LIST_SEEN);
  const [refreshing, setRefreshing] = useState(false);
  // The row on «حسابي والإعدادات» shows the same two numbers as this page.
  useEffect(() => { if (list) setSeen(shamTripVotesSeen, { liked: list.liked, disliked: list.disliked }); }, [list]);
  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try { await loadSeen(shamTripVoteListSeen); } finally { setRefreshing(false); }
  };
  const card = { backgroundColor: color.surface, borderColor: color.border, borderWidth: 1, borderRadius: 18 } as const;
  return <AdminTabShell title="رأي الزباين" subtitle="جبلي من الشام" onBack={onBack} onRefresh={() => void refresh()} refreshing={refreshing}>
    {answered ? <FeatureVotesList palette={color} light={theme === 'light'} list={list} /> : <View accessibilityRole="progressbar" accessibilityLabel="جاري التحميل" style={{ gap: 12 }}>
      <View style={[card, { padding: 16, gap: 14, alignItems: 'center' }]}><View style={{ flexDirection: 'row', alignSelf: 'stretch', justifyContent: 'space-around' }}>{sk(70, 44)}{sk(70, 44)}</View>{sk('100%', 10)}{sk(180, 11)}</View>
      <View style={[card, { overflow: 'hidden' }]}>{[0, 1, 2, 3].map((index) => <View key={index} style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 11, padding: 13, borderTopWidth: index ? 1 : 0, borderTopColor: color.border }}>{sk(38, 38, { borderRadius: 19 })}<View style={{ flex: 1, gap: 8, alignItems: 'flex-start' }}>{sk('46%', 13)}{sk('62%', 10)}</View>{sk(34, 11)}</View>)}</View>
    </View>}
  </AdminTabShell>;
}

function AdminActivityScreen({ theme, onBack }: { theme: 'dark' | 'light'; onBack: () => void }) {
  const { colors: color } = useMobileTheme();
  const [round, setRound] = useState(0);
  return <AdminTabShell title="سجل الأدمنية" subtitle="" onBack={onBack} onRefresh={() => setRound((n) => n + 1)} refreshing={false}>
    <AdminActivityPage palette={color} light={theme === 'light'} round={round} />
  </AdminTabShell>;
}

// Push responses already handled this launch, so a remembered «last response» never reopens the list twice.
const handledFeedbackPushes = new Set<string>();
// How to close the sub page each admin tab has open (for the Android back gesture). There is one admin workspace at a time.
const adminDetailClose: Partial<Record<AdminTabKey, () => void>> = {};
function AdminWorkspace({ userId, email, onSignOut, theme, onToggleTheme, onRegisterBackAction }: { userId: string; email: string; onSignOut: () => void; theme: 'dark' | 'light'; onToggleTheme: () => void; onRegisterBackAction: (action: (() => boolean) | null) => void }) {
  const { colors: color } = useMobileTheme();
  const [startTab] = useState(() => resumeTab('admin', ['orders', 'drivers', 'money', 'stores'] as const, 'orders'));
  const [tab, setTab] = useState<AdminTabKey>(startTab);
  useEffect(() => { noteScreen('admin', tab); }, [tab]);
  // A sub page open inside a tab (order details, a driver's ledger, a store page) hides the tab bar.
  const [detailOpen, setDetailOpen] = useState<Record<AdminTabKey, boolean>>({ orders: false, drivers: false, money: false, stores: false });
  const [page, setPage] = useState<AdminPage | null>(null);
  // An order, a driver's ledger, a shop or a settings page is open: a new app version waits until the
  // admin is back on a tab's list (or has been away for a long while), so the page is not pulled away.
  useAppUpdateHold('admin-page', page !== null || Object.values(detailOpen).some(Boolean), 'soft');
  const [badges, setBadges] = useState<Record<string, number>>({});
  const [focusOrderId, setFocusOrderId] = useState<string | null>(null);
  const setBadge = useCallback<AdminBadgeSetter>((key, count) => setBadges((current) => current[key] === count ? current : { ...current, [key]: count }), []);
  const clearFocus = useCallback(() => setFocusOrderId(null), []);
  const detailSetter = useMemo(() => {
    const make = (key: AdminTabKey) => (open: boolean, close?: () => void) => {
      adminDetailClose[key] = open ? close : undefined;
      setDetailOpen((current) => current[key] === open ? current : { ...current, [key]: open });
    };
    return { orders: make('orders'), money: make('money'), stores: make('stores') };
  }, []);
  // Tabs mount on first visit only, so opening the app downloads the orders screen alone.
  const [visited, setVisited] = useState<Record<AdminTabKey, boolean>>({ orders: true, drivers: startTab === 'drivers', money: startTab === 'money', stores: startTab === 'stores' });
  const openTab = useCallback((key: AdminTabKey) => { setPage(null); setTab(key); setVisited((current) => current[key] ? current : { ...current, [key]: true }); }, []);
  const online = useInternetAvailable();
  const clearFeedbackBadge = useCallback(() => setBadge('account', 0), [setBadge]);
  // The «حسابي» badge = unread «ملاحظة جديدة» alerts (count only). Refreshed on open, on return to the app,
  // and live when a new alert row arrives for this admin.
  useEffect(() => {
    if (!supabase || !online) return;
    const client = supabase;
    let active = true;
    const loadFeedbackBadge = async () => {
      const { count, error } = await client.from('notifications').select('id', { count: 'exact', head: true }).eq('recipient_id', userId).eq('event_type', 'app_feedback').is('read_at', null);
      if (active && !error) setBadge('account', count ?? 0);
    };
    void loadFeedbackBadge();
    const channel = client.channel(`admin-feedback-alerts-${userId}-${newRequestKey()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${userId}` }, (change) => {
        if ((change.new as { event_type?: string } | null)?.event_type === 'app_feedback') void loadFeedbackBadge();
      })
      .subscribe();
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') void loadFeedbackBadge(); });
    return () => { active = false; void client.removeChannel(channel); subscription.remove(); };
  }, [online, userId, setBadge]);
  // Tapping a «ملاحظة جديدة» push opens the feedback page; a driver application opens «السائقون»;
  // any notification about an order (new, waiting for a price, nobody answered, collected, cancelled…) opens that order.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const handle = (response: NotificationResponse | null) => {
      const data = response?.notification.request.content.data;
      const eventType = data?.eventType;
      const orderId = typeof data?.orderId === 'string' && data.orderId ? data.orderId : null;
      if (!response || (eventType !== 'app_feedback' && eventType !== 'driver_application' && !orderId)) return;
      const id = response.notification.request.identifier;
      if (handledFeedbackPushes.has(id)) return;
      handledFeedbackPushes.add(id);
      // «طلب انضمام سائق جديد» opens the drivers tab, where the application waits at the top.
      if (eventType === 'driver_application') { openTab('drivers'); return; }
      if (eventType === 'app_feedback') { setPage('feedback'); return; }
      setFocusOrderId(orderId); openTab('orders');
    };
    handle(Notifications.getLastNotificationResponse());
    const subscription = Notifications.addNotificationResponseReceivedListener(handle);
    return () => subscription.remove();
  }, [openTab]);
  // The drivers badge before that tab is opened comes from one count-only request (no rows are downloaded).
  useEffect(() => {
    if (!supabase || !online) return;
    let active = true;
    const loadCounts = async () => {
      const pendingDrivers = await supabase!.from('driver_profiles').select('user_id', { count: 'exact', head: true }).eq('review_status', 'pending');
      if (active && !pendingDrivers.error) setBadge('drivers', pendingDrivers.count ?? 0);
    };
    void loadCounts();
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') void loadCounts(); });
    return () => { active = false; subscription.remove(); };
  }, [online, setBadge]);
  // Android back goes up one step at a time: a page under «حسابي» → «حسابي» → the tab; an open order, store or
  // ledger → its list; another tab → «الطلبات». Only from the orders list does it ask about leaving the app.
  useEffect(() => {
    onRegisterBackAction(() => {
      if (page) { setPage(page === 'account' ? null : 'account'); return true; }
      const close = detailOpen[tab] ? adminDetailClose[tab] : undefined;
      if (close) { close(); return true; }
      if (tab !== 'orders') { openTab('orders'); return true; }
      return false;
    });
    return () => onRegisterBackAction(null);
  }, [page, tab, detailOpen, openTab, onRegisterBackAction]);
  // The bar stays on the tabs and on «حسابي»; a sub page (an order, a store, the feedback list…) covers it.
  const tabBar = page === 'account' || (!page && !detailOpen[tab]);
  const chrome = useMemo<AdminChrome>(() => ({ tabBar }), [tabBar]);
  const openBar = useCallback((key: AdminBarKey) => { if (key === 'account') setPage('account'); else openTab(key); }, [openTab]);
  const openOrder = useCallback((id: string) => { setFocusOrderId(id); openTab('orders'); }, [openTab]);
  const pane = (key: AdminTabKey) => ({ flex: 1, display: !page && tab === key ? 'flex' : 'none' } as const);
  const toAccount = () => setPage('account');
  const owner = useAppOwner(userId);
  // The account page's small answers are fetched while the app opens, so the page is complete the first time it is opened.
  useEffect(() => { adminAccountSeen(owner).forEach(warmSeen); }, [owner]);
  // Asked again when the admin moves between pages, so a permission the owner switches shows up soon.
  const access = useAdminAccess(userId, (page ? 10 : 0) + ['orders', 'drivers', 'money', 'stores'].indexOf(tab));
  const noAccess = <View style={{ padding: 16, borderRadius: 18, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface, gap: 6 }}><Text style={{ color: color.text, fontSize: 16, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl' }}>ما عندك صلاحية لهالقسم</Text><Text style={{ color: color.muted, fontSize: 13.5, lineHeight: 21, textAlign: 'right', writingDirection: 'rtl' }}>صاحب التطبيق هو اللي بيفعّلها من حسابو.</Text></View>;
  return <AdminChromeContext.Provider value={chrome}><View style={{ flex: 1, backgroundColor: color.background }}>
    <View style={pane('orders')}><AdminOrdersTab userId={userId} active={!page && tab === 'orders'} onBadge={setBadge} onDetail={detailSetter.orders} focusOrderId={focusOrderId} onFocusHandled={clearFocus} /></View>
    {visited.drivers ? <View style={pane('drivers')}><AdminDriversTab userId={userId} owner={owner} canReview={access.can('drivers')} active={!page && tab === 'drivers'} onBadge={setBadge} /></View> : null}
    {visited.money && !access.can('money') ? <View style={pane('money')}><AdminTabShell title="المال" subtitle="">{noAccess}</AdminTabShell></View> : null}
    {visited.money && access.can('money') ? <View style={pane('money')}><AdminMoneyTab userId={userId} active={!page && tab === 'money'} onBadge={setBadge} onOpenOrder={openOrder} onDetail={detailSetter.money} /></View> : null}
    {visited.stores ? <View style={pane('stores')}><AdminStoresPage theme={theme} Shell={AdminTabShell} canEdit={access.can('stores')} canAnnounce={access.can('announce')} onDetail={detailSetter.stores} onChanged={invalidateAdminStoreMeta} /></View> : null}
    {page === 'account' ? <AdminAccountPage userId={userId} email={email} owner={owner} canAnnounce={access.can('announce')} canOffers={access.can('offers')} theme={theme} onToggleTheme={onToggleTheme} onSignOut={onSignOut} feedbackUnread={badges.account ?? 0} onOpen={setPage} /> : null}
    {page === 'accountEdit' ? <AdminTabShell title="تعديل الحساب" subtitle="" onBack={toAccount}><AdminAccountDetails palette={color} email={email} /><LoginPhoneCard palette={color} /></AdminTabShell> : null}
    {page === 'downloads' ? <AdminDownloadsPage onBack={toAccount} /> : null}
    {page === 'votes' ? <AdminVotesScreen theme={theme} onBack={toAccount} /> : null}
    {owner && page === 'analytics' ? <OwnerAnalytics key={userId} palette={color} Shell={AdminTabShell} onBack={toAccount} openOrder={openOrder} /> : null}
    {page === 'activity' ? <AdminActivityScreen theme={theme} onBack={toAccount} /> : null}
    {page === 'feedback' ? <AdminFeedbackPage onBack={toAccount} onSeen={clearFeedbackBadge} /> : null}
    {page === 'reports' ? <AdminReportsPage userId={userId} onBack={toAccount} /> : null}
    {page === 'offers' ? (access.can('offers') ? <AdminOffersPage onBack={toAccount} owner={owner} light={theme === 'light'} /> : <AdminTabShell title="عروض لَبّيك" subtitle="" onBack={toAccount}>{noAccess}</AdminTabShell>) : null}
    {page === 'hours' ? <AdminTabShell title="أوقات التوصيل" subtitle="" onBack={toAccount}><DeliveryHoursCard palette={color} light={theme === 'light'} round={0} showLoading readOnly={!access.can('hours')} /></AdminTabShell> : null}
    {page === 'announce' && !access.can('announce') ? <AdminTabShell title="إشعار للزباين" subtitle="" onBack={toAccount}>{noAccess}</AdminTabShell> : null}
    {page === 'announce' && access.can('announce') ? <AdminTabShell title="إشعار للزباين" subtitle="" onBack={toAccount} keyboard><AdminAnnouncement palette={color} light={theme === 'light'} onSearchFocus={() => revealFocusedField(230)} onSearchBlur={() => { keyboardReveal.extra = 0; }} /></AdminTabShell> : null}
    {page === 'team' ? <AdminTabShell title="الأدمنية" subtitle="" onBack={toAccount} keyboard><AdminTeamPage palette={color} light={theme === 'light'} onSearchFocus={() => revealFocusedField(230)} onSearchBlur={() => { keyboardReveal.extra = 0; }} /></AdminTabShell> : null}
    {page === 'blocks' ? <AdminTabShell title="حظر زبون من الطلب" subtitle="" onBack={toAccount} keyboard><AdminOrderBlocks palette={color} light={theme === 'light'} onSearchFocus={() => revealFocusedField(230)} onSearchBlur={() => { keyboardReveal.extra = 0; }} /></AdminTabShell> : null}
    {tabBar ? <AdminTabBar current={page === 'account' ? 'account' : tab} badges={badges} theme={theme} hideMoney={!access.can('money')} onOpen={openBar} /> : null}
  </View></AdminChromeContext.Provider>;
}

function AdminOrdersTab({ userId, active, onBadge, onDetail, focusOrderId, onFocusHandled }: { userId: string; active: boolean; onBadge: AdminBadgeSetter; onDetail: (open: boolean, close?: () => void) => void; focusOrderId: string | null; onFocusHandled: () => void }) {
  const insets = useSafeAreaInsets();
  const { colors: color, styles: style } = useMobileTheme();
  const adminTone = useAdminTone();
  const online = useInternetAvailable();
  const [, setMessage] = useToastMessage();
  const [allOrders, setOrders] = useState<AdminMobileOrder[]>([]);
  const [canArchive, setCanArchive] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [archiveTotal, setArchiveTotal] = useState(0);
  const [finishedTotal, setFinishedTotal] = useState(0);
  const archiveEpoch = useRef(0);
  const orders = useMemo(() => allOrders.filter((order) => !order.archived), [allOrders]);
  const [drivers, setDrivers] = useState<AdminMobileDriver[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [addresses, setAddresses] = useState<Record<string, AdminAddress>>({});
  const [driverPhones, setDriverPhones] = useState<Record<string, string>>({});
  const [declines, setDeclines] = useState<Record<string, string[]>>({});
  // Which admin priced each order (the actor of its last delivery_quote_set event).
  const [pricers, setPricers] = useState<Record<string, string>>({});
  const [cashCollected, setCashCollected] = useState<Record<string, number | null>>({});
  const [deliveryNotes, setDeliveryNotes] = useState<Record<string, string>>({});
  const [dispute, setDispute] = useState<{ id: string; reason: string; details: string; opened_by: string; created_at: string; previous_order_status: string | null } | null>(null);
  const [openDisputes, setOpenDisputes] = useState<Record<string, boolean>>({});
  const [cancelOpen, setCancelOpen] = useState(false);
  const [deliveryConfirmOpen, setDeliveryConfirmOpen] = useState(false);
  // The administration does the driver's next step on an order that is stuck with the driver.
  const [completeOpen, setCompleteOpen] = useState(false);
  const [completePurchase, setCompletePurchase] = useState('');
  const [completeNote, setCompleteNote] = useState('');
  const [completing, setCompleting] = useState(false);
  const [deliveryCashAmount, setDeliveryCashAmount] = useState('');
  const [deliveryVerificationNote, setDeliveryVerificationNote] = useState('');
  const [settleOpen, setSettleOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferTo, setTransferTo] = useState('');
  const [transferring, setTransferring] = useState(false);
  const [settleNote, setSettleNote] = useState('');
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [timeline, setTimeline] = useState<{ id: number; event_type: string; actor_id: string | null; created_at: string; details: Record<string, unknown> | null }[] | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [openingAdminReview, setOpeningAdminReview] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [pending, setPending] = useState<Record<string, { driver_id: string; expires_at: string }[]>>({});
  const showToast = useAppToast();
  const previousStatuses = useRef<Record<string, string>>({});
  const namesRef = useRef<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<AdminFilter>('all');
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [finishedShown, setFinishedShown] = useState(12);
  // How many finished orders the list asks the server for; «عرض المزيد» raises it when the loaded ones run out.
  const finishedLimit = useRef(ADMIN_FINISHED_PAGE);
  const [finishedHasMore, setFinishedHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [listFailed, setListFailed] = useState(false);
  const [filterDriver, setFilterDriver] = useState('');
  const [filterPeriod, setFilterPeriod] = useState<AdminPeriod>('all');
  // Where an order came from: everything, ordinary orders, or one partner store.
  const [filterSource, setFilterSource] = useState<string>('all');
  const [storeOrders, setStoreOrders] = useState<Record<string, { storeId: string; status: string | null }>>({});
  const [storeNames, setStoreNames] = useState<Record<string, string>>({});
  const [storePhones, setStorePhones] = useState<Record<string, string>>({});
  const [storeAreas, setStoreAreas] = useState<Record<string, string>>({});
  const [openFilter, setOpenFilter] = useState<'driver' | 'period' | 'source' | null>(null);
  const [laneChoice, setLaneChoice] = useState<'q' | 'live' | 'done' | 'archive' | null>(null);
  const [visible, setVisible] = useState(25);
  // Settled and cancelled orders show as one compact row; tapping opens the full card (one at a time).
  const [sheet, setSheet] = useState<AdminMobileOrder | null>(null);
  // A partner-store order shows what the store did (answer, price, and the reason when it rejected).
  // Only for orders from before shops stopped answering orders: one a shop had refused keeps its reason.
  // `sentAt` is set only for a shop whose owner answers its orders first; `routes` says this shop is one of those.
  const [sheetStore, setSheetStore] = useState<{ orderId: string; storeId: string; status: string | null; reason: string | null; prep: number | null; price: number | null; sentAt: string | null; respondedAt: string | null; byAdmin: boolean; routes: boolean; ownerPhone: string | null } | null>(null);
  const [storeAcceptOpen, setStoreAcceptOpen] = useState(false);
  const [storeBusy, setStoreBusy] = useState(false);
  // «تذكير»: the shop owner's phone was just rung again by hand; the button rests for a minute.
  const [ring, setRing] = useState<{ orderId: string; left: number; note: string } | null>(null);
  const [ringBusy, setRingBusy] = useState(false);
  useEffect(() => {
    if (!ring || ring.left <= 0) return;
    const timer = setTimeout(() => setRing((now) => now && now.left > 0 ? { ...now, left: now.left - 1 } : now), 1000);
    return () => clearTimeout(timer);
  }, [ring]);
  const sheetOrderId = sheet?.id ?? null;
  const openId = useRef(sheetOrderId);
  useEffect(() => { openId.current = sheetOrderId; }, [sheetOrderId]);
  // Whether the open order is a welcome order (first orders delivered for free). Read apart from the
  // orders list, so a database that does not have the offer yet only loses this hint.
  const [sheetWelcomeFor, setSheetWelcomeFor] = useState<string | null>(null);
  useEffect(() => {
    if (!sheetOrderId || !supabase) return;
    let active = true;
    void supabase.from('orders').select('welcome_free_delivery').eq('id', sheetOrderId).maybeSingle().then(({ data, error }) => { if (active && !error && data?.welcome_free_delivery) setSheetWelcomeFor(sheetOrderId); });
    return () => { active = false; };
  }, [sheetOrderId]);
  useEffect(() => {
    if (!sheetOrderId || !supabase) return;
    let active = true;
    const db = supabase;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let extras: { routes: boolean; ownerPhone: string | null } | null = null;
    const read = async () => {
      // The shop-owner flow's own columns come with the rest; a database without them keeps the old three.
      const full = await db.from('orders').select('status,driver_id,store_id,store_status,store_reject_reason,store_prep_minutes,store_price_minor,store_sent_at,store_responded_at,store_accepted_by_admin').eq('id', sheetOrderId).maybeSingle();
      const row = full.error ? (await db.from('orders').select('store_id,store_status,store_reject_reason').eq('id', sheetOrderId).maybeSingle()).data : full.data;
      if (!active) return;
      if (!full.error && !row) { setSheet(null); return; }
      const flow = full.error ? null : full.data;
      if (!row?.store_id) { setSheetStore(null); return; }
      const storeId = row.store_id;
      if (flow && !extras) {
        // once per opened order: whether this shop answers its orders, and a number to reach its owner on
        const [shop, owners] = await Promise.all([
          Promise.resolve(db.from('stores').select('owner_accepts_orders').eq('id', storeId).maybeSingle()).then((result) => result, () => null),
          Promise.resolve(db.rpc('admin_store_managers', { p_store_id: storeId })).then((result) => result, () => null),
        ]);
        if (!active) return;
        const list = owners && !owners.error && Array.isArray(owners.data) ? owners.data as { phone?: unknown }[] : [];
        const phone = list.map((owner) => owner.phone).find((value): value is string => typeof value === 'string' && !!value) ?? null;
        extras = { routes: !!(shop && !shop.error && shop.data?.owner_accepts_orders) && list.length > 0, ownerPhone: phone };
      }
      setSheetStore({ orderId: sheetOrderId, storeId, status: row.store_status, reason: row.store_reject_reason ?? null, prep: flow?.store_prep_minutes ?? null, price: flow?.store_price_minor ?? null, sentAt: flow?.store_sent_at ?? null, respondedAt: flow?.store_responded_at ?? null, byAdmin: !!flow?.store_accepted_by_admin, routes: extras?.routes ?? false, ownerPhone: extras?.ownerPhone ?? null });
      if (!flow) return;
      // The shop answered while this page was open: the order's own stage moves with it.
      setSheet((current) => current && current.id === sheetOrderId && (current.status !== flow.status || current.driver_id !== flow.driver_id) ? { ...current, status: flow.status, driver_id: flow.driver_id } : current);
      if (flow.store_sent_at && flow.store_status === 'new' && flow.status === 'quoted') timer = setTimeout(() => void read(), 15_000);
    };
    void read();
    return () => { active = false; if (timer) clearTimeout(timer); };
  }, [sheetOrderId]);
  const [fee, setFee] = useState('');
  // The timed delivery offer's price, when this order was sent while the offer was running.
  const [offerFee, setOfferFee] = useState<number | null>(null);
  const offerAsked = useRef('');
  const [reason, setReason] = useState('');
  const [mode, setMode] = useState<'all' | 'driver'>('all');
  const [driverId, setDriverId] = useState('');
  const [busy, setBusy] = useState(false);
  const [pricingOpen, setPricingOpen] = useState(false);
  // «وين يروح الطلب؟»: a written order stays ordinary, or the administrator hands it to an open shop he picks.
  const [dest, setDest] = useState<'plain' | 'shop'>('plain');
  const [destStoreId, setDestStoreId] = useState('');
  const [shopFace, setShopFace] = useState(false);
  const [shopQuery, setShopQuery] = useState('');
  const [destText, setDestText] = useState(''); // the order's words for the shop; the administrator may reword them
  const [shopChoices, setShopChoices] = useState<'loading' | 'missing' | 'failed' | AdminShopChoice[] | null>(null);
  const initialised = useRef(false);
  const lastUnansweredOrderCheck = useRef(0);

  // Never hydrate orders from disk: access can change while this device is offline.
  type AdminOrdersSnapshot = { orders: AdminMobileOrder[]; drivers: AdminMobileDriver[]; names: Record<string, string>; addresses: Record<string, AdminAddress>; driverPhones: Record<string, string>; declines: Record<string, string[]>; pricers?: Record<string, string>; pending: Record<string, { driver_id: string; expires_at: string }[]>; openDisputes: Record<string, boolean> };
  const snapshotKey = cacheKey(userId, 'admin-order-contacts');
  const applySnapshot = useCallback((snapshot: AdminOrdersSnapshot) => {
    setOrders(snapshot.orders); setDrivers(snapshot.drivers); setNames(snapshot.names); namesRef.current = snapshot.names;
    setAddresses((current) => ({ ...current, ...snapshot.addresses })); setDriverPhones((current) => ({ ...current, ...snapshot.driverPhones })); setDeclines(snapshot.declines); if (snapshot.pricers) setPricers(snapshot.pricers); setPending(snapshot.pending); setOpenDisputes(snapshot.openDisputes);
    setCashCollected((current) => ({ ...current, ...Object.fromEntries(snapshot.orders.map((order) => [order.id, order.cash_collected_minor])) }));
    setDeliveryNotes((current) => ({ ...current, ...Object.fromEntries(snapshot.orders.flatMap((order) => order.delivery_note ? [[order.id, order.delivery_note]] : [])) }));
  }, []);
  // Two waves instead of six sequential round trips: on a slow connection each wave costs seconds.
  const refresh = useCallback(async () => {
    if (!supabase) return;
    try {
      // Keep the fallback for projects without pg_cron, but do not run it on every list refresh.
      // Production's scheduled job checks once per minute; this client fallback is also capped at once/minute.
      if (Date.now() - lastUnansweredOrderCheck.current >= 60_000) {
        lastUnansweredOrderCheck.current = Date.now();
        void supabase.rpc('flag_unanswered_orders').then(() => undefined, () => undefined);
      }
      const wantedFinished = finishedLimit.current;
      const epoch = archiveEpoch.current;
      const [openResult, finishedResult, driverResult, disputeResult, access, archiveResult] = await Promise.all([
        // Every order still in progress, however old it is, plus the newest finished ones (more on request).
        // The old "newest 150 of any kind" let an order still in progress drop off once 150 newer ones existed.
        supabase.from('admin_order_list').select('*').eq('archived', false).in('status', ADMIN_OPEN_STATUSES).order('created_at', { ascending: false }).limit(500),
        supabase.from('admin_order_list').select('*', { count: 'exact' }).eq('archived', false).in('status', ADMIN_FINISHED_STATUSES).order('created_at', { ascending: false }).limit(finishedLimit.current),
        supabase.from('driver_profiles').select('user_id,vehicle_description').eq('review_status', 'approved').eq('is_online', true).order('created_at'),
        supabase.from('order_disputes').select('order_id').is('resolved_at', null),
        supabase.rpc('can_manage_order_archive'),
        supabase.from('admin_order_list').select('*', { count: 'exact' }).eq('archived', true).order('created_at', { ascending: false }).limit(wantedFinished),
      ]);
      if (epoch !== archiveEpoch.current) return;
      const allowed = access.data === true;
      setCanArchive(allowed);
      if (!allowed) {
        setSheet((current) => current?.archived ? null : current);
        setLaneChoice((current) => current === 'archive' ? 'done' : current);
      }
      if (openResult.error || finishedResult.error || driverResult.error || access.error || archiveResult.error) { setListFailed(true); setMessage('تعذر تحميل الطلبات أو السائقين. عم نعيد المحاولة.'); return; }
      const rows = [...(openResult.data ?? []), ...(finishedResult.data ?? []), ...(allowed ? archiveResult.data ?? [] : [])];
      // A finished order with a dispute still open needs the administrator: bring it in even when it is older than the finished page.
      const loadedIds = new Set(rows.map((order) => order.id));
      const disputedMissing = [...new Set((disputeResult.data ?? []).map((row) => row.order_id))].filter((id) => !loadedIds.has(id)).slice(0, 50);
      if (disputedMissing.length) {
        const extra = await supabase.from('admin_order_list').select('*').eq('archived', false).in('id', disputedMissing);
        if (!extra.error) rows.push(...(extra.data ?? []));
      }
      rows.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
      // A detail from a report may be outside the page. Verify it directly before closing it.
      const currentId = openId.current;
      let currentOrder = rows.find((row) => row.id === currentId);
      if (currentId && !currentOrder) {
        const detail = await supabase.from('admin_order_list').select('*').eq('id', currentId).maybeSingle();
        if (!detail.error) currentOrder = detail.data ?? undefined;
        else if (epoch === archiveEpoch.current) setSheet((current) => current?.id === currentId ? null : current);
      }
      const searchingIds = rows.filter((order) => order.status === 'searching').map((order) => order.id);
      const driverIds = [...new Set(rows.flatMap((order) => order.driver_id ? [order.driver_id] : []))];
      const addressIds = [...new Set(rows.flatMap((order) => order.address_id ? [order.address_id] : []))];
      // Names only for the people on this page: customers and drivers of these orders and the online drivers.
      const shownPeople = [...rows.flatMap((order) => [order.customer_id, order.driver_id]), ...(driverResult.data ?? []).map((driver) => driver.user_id)];
      const pricedIds = rows.filter((order) => order.delivery_quote_set_at).map((order) => order.id);
      const [declineResult, offerResult, phoneResult, addressResult, storeMeta, firstNames, pricerResult] = await Promise.all([
        searchingIds.length ? supabase.from('order_events').select('order_id,actor_id').eq('event_type', 'driver_declined_offer').in('order_id', searchingIds) : Promise.resolve(null),
        searchingIds.length ? supabase.from('order_offers').select('order_id,driver_id,expires_at').eq('status', 'pending').in('order_id', searchingIds) : Promise.resolve(null),
        driverIds.length ? supabase.from('driver_profiles').select('user_id,phone_e164').in('user_id', driverIds) : Promise.resolve(null),
        addressIds.length ? supabase.from('addresses').select('id,label,street,city,neighborhood,building,landmark,contact_phone').in('id', addressIds) : Promise.resolve(null),
        loadAdminStoreMeta(),
        loadAdminNames(shownPeople),
        pricedIds.length ? supabase.from('order_events').select('order_id,actor_id').eq('event_type', 'delivery_quote_set').in('order_id', pricedIds).order('id', { ascending: true }) : Promise.resolve(null),
      ]);
      if (epoch !== archiveEpoch.current) return;
      if (currentId) setSheet((current) => {
        if (current?.id !== currentId) return current;
        if (!currentOrder || (currentOrder.archived && !allowed)) return null;
        return current.archived === currentOrder.archived ? current : { ...current, archived: currentOrder.archived };
      });
      // The shop of each order comes with the list itself (it used to be a separate request).
      setStoreOrders(Object.fromEntries(rows.flatMap((row) => row.store_id ? [[row.id, { storeId: row.store_id, status: row.store_status ?? null }]] : [])));
      if (storeMeta.phones) setStorePhones(storeMeta.phones);
      if (storeMeta.names) { setStoreNames(storeMeta.names); setStoreAreas(storeMeta.areas ?? {}); }
      const declineMap: Record<string, string[]> = {};
      for (const row of declineResult?.data ?? []) if (row.actor_id) declineMap[row.order_id] = [...new Set([...(declineMap[row.order_id] ?? []), row.actor_id])];
      const pendingMap: Record<string, { driver_id: string; expires_at: string }[]> = {};
      for (const row of offerResult?.data ?? []) pendingMap[row.order_id] = [...(pendingMap[row.order_id] ?? []), { driver_id: row.driver_id, expires_at: row.expires_at }];
      // Drivers who declined or hold an offer are nearly always known already; then this returns at once.
      // A re-priced order keeps the admin of the last pricing.
      const pricerMap: Record<string, string> = {};
      for (const row of pricerResult?.data ?? []) if (row.actor_id) pricerMap[row.order_id] = row.actor_id;
      const extraPeople = [...Object.values(declineMap).flat(), ...Object.values(pendingMap).flat().map((offer) => offer.driver_id), ...Object.values(pricerMap)];
      const nameMap = extraPeople.some((id) => !(id in firstNames)) ? await loadAdminNames(extraPeople) : firstNames;
      if (epoch !== archiveEpoch.current) return;
      for (const order of rows) {
        if (order.archived) continue;
        const before = previousStatuses.current[order.id];
        if (before === 'searching' && ['accepted', 'assigned'].includes(order.status) && order.driver_id) showToast(`قبل ${nameMap[order.driver_id] ?? 'سائق'} الطلب #${order.id.slice(0, 6)}`, 'success');
      }
      previousStatuses.current = Object.fromEntries(rows.map((order) => [order.id, order.status]));
      const snapshot: AdminOrdersSnapshot = {
        orders: rows,
        drivers: driverResult.data ?? [],
        names: nameMap,
        // Keep the previous values when a secondary request fails so the screen never loses data.
        addresses: addressResult?.error ? readMemory<Pick<AdminOrdersSnapshot, 'addresses' | 'driverPhones' | 'openDisputes'>>(snapshotKey)?.value.addresses ?? {} : Object.fromEntries((addressResult?.data ?? []).map((address) => [address.id, address])),
        driverPhones: phoneResult?.error ? readMemory<Pick<AdminOrdersSnapshot, 'addresses' | 'driverPhones' | 'openDisputes'>>(snapshotKey)?.value.driverPhones ?? {} : Object.fromEntries((phoneResult?.data ?? []).flatMap((row) => row.phone_e164 ? [[row.user_id, row.phone_e164]] : [])),
        declines: declineMap,
        // A failed request keeps what the screen already shows.
        pricers: pricerResult?.error ? undefined : pricerMap,
        pending: pendingMap,
        openDisputes: disputeResult.error ? readMemory<Pick<AdminOrdersSnapshot, 'addresses' | 'driverPhones' | 'openDisputes'>>(snapshotKey)?.value.openDisputes ?? {} : Object.fromEntries((disputeResult.data ?? []).map((row) => [row.order_id, true])),
      };
      const finishedDisputes = rows.filter((order) => !order.archived && snapshot.openDisputes[order.id] && ADMIN_FINISHED_STATUSES.some((status) => status === order.status)).length;
      setFinishedTotal(Math.max(0, (finishedResult.count ?? finishedResult.data.length) - finishedDisputes));
      setFinishedHasMore((finishedResult.count ?? 0) > wantedFinished);
      setArchiveTotal(allowed ? archiveResult.count ?? archiveResult.data.length : 0);
      setListFailed(false);
      applySnapshot(snapshot);
      writeMemory(snapshotKey, { addresses: snapshot.addresses, driverPhones: snapshot.driverPhones, openDisputes: snapshot.openDisputes });
      if (!initialised.current) { initialised.current = true; if (!rows.some((order) => !order.archived && (adminStatusGroup(order.status) === 'action' || order.status === 'searching'))) setFilter('all'); }
    } catch {
      setListFailed(true);
      setMessage('تعذر تحميل الطلبات. عم نعيد المحاولة.');
    } finally {
      setLoading(false);
    }
  }, [setMessage, showToast, snapshotKey, applySnapshot]);
  // The finished orders loaded so far are all on screen and the server has older ones: fetch the next page.
  const loadOlderFinished = async () => {
    if (loadingOlder) return;
    setLoadingOlder(true);
    finishedLimit.current += ADMIN_FINISHED_PAGE;
    await refresh();
    setFinishedShown((value) => value + 25);
    setLoadingOlder(false);
  };
  // Realtime bursts (one order change fires several events) collapse into one refresh.
  const schedulerRef = useRef<ReturnType<typeof createRefreshScheduler> | null>(null);
  useEffect(() => { const scheduler = createRefreshScheduler(refresh, 700); schedulerRef.current = scheduler; return () => scheduler.cancel(); }, [refresh]);
  const scheduleRefresh = useCallback(() => { schedulerRef.current?.schedule(); }, []);
  const refreshNow = useCallback(() => schedulerRef.current?.now() ?? refresh(), [refresh]);

  useEffect(() => { if (active && online) void refreshNow(); }, [active, online, refreshNow]);
  // The orders table itself is not broadcast (it holds delivery secrets). Every step of an order writes a row to
  // order_events, which is: a new request, shopping, the purchase, the road and the delivery all reach this list
  // through it. Offers cover dispatch, acceptance and declines.
  useEffect(() => {
    if (!supabase || !online || !active) return;
    let dropped = false;
    const channel = supabase.channel(`admin-mobile-orders-${userId}`).on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, scheduleRefresh).on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'admin_order_revision' }, scheduleRefresh).on('postgres_changes', { event: '*', schema: 'public', table: 'driver_profiles' }, scheduleRefresh).on('postgres_changes', { event: '*', schema: 'public', table: 'order_offers' }, scheduleRefresh).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'order_events' }, (payload) => { const row = payload.new as { event_type?: string; order_id?: string; actor_id?: string | null }; scheduleRefresh(); if (row.event_type === 'driver_declined_offer') { showToast(`اعتذر ${row.actor_id ? namesRef.current[row.actor_id] ?? 'سائق' : 'سائق'} عن الطلب #${(row.order_id ?? '').slice(0, 6)}. ما زال عند باقي السائقين.`, 'warning'); } else if (row.event_type === 'no_driver_response') { showToast(`ما حدا رد على الطلب #${(row.order_id ?? '').slice(0, 6)}. أعد إرساله أو أسنده لسائق.`, 'warning'); } else if (row.event_type === 'order_waiting_price') { showToast(`الطلب #${(row.order_id ?? '').slice(0, 6)} ناطر تسعير من أكتر من 5 دقايق.`, 'warning'); } else if (row.event_type === 'customer_cancelled' || row.event_type === 'admin_cancelled') { showToast(`تم إلغاء الطلب #${(row.order_id ?? '').slice(0, 6)}. تم تحديث قائمة الإدارة.`, 'warning'); } }).subscribe((status) => {
      // Events sent while the connection was down are lost: re-read once it is back.
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') dropped = true;
      else if (status === 'SUBSCRIBED' && dropped) { dropped = false; scheduleRefresh(); }
    });
    // A safety net: a live event that never arrived (weak network) is caught within 45 seconds.
    const livePoll = setInterval(() => { if (AppState.currentState === 'active') scheduleRefresh(); }, 45 * 1000);
    return () => { clearInterval(livePoll); void supabase?.removeChannel(channel); };
  }, [active, online, scheduleRefresh, showToast, userId]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => { if (active && state === 'active') scheduleRefresh(); });
    return () => subscription.remove();
  }, [active, scheduleRefresh]);

  // The list failed to load while online and on screen: ask again by itself.
  useRetryWhile(active && online && listFailed, scheduleRefresh);
  const manualRefresh = async () => {
    if (refreshing) return;
    if (!online && !(await recheckBackend())) { setMessage('التحديث يحتاج اتصالاً بالإنترنت.'); return; }
    setRefreshing(true); invalidateAdminNames(); invalidateAdminStoreMeta(); await refreshNow(); setRefreshing(false);
  };
  // Offers that already ran out of time are still "pending" in the database until the next send, so
  // only the ones whose time has not passed count as waiting for an answer.
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setClock(Date.now()), 30 * 1000); return () => clearInterval(timer); }, []);
  const liveOffers = useCallback((orderId: string) => (pending[orderId] ?? []).filter((offer) => Date.parse(offer.expires_at) > clock), [pending, clock]);
  // 10 minutes after the order was sent with nobody left who can still answer: it needs the admin.
  const noResponse = useCallback((order: AdminMobileOrder) => order.status === 'searching' && !order.driver_id && !!order.delivery_quote_set_at
    && clock - Date.parse(order.delivery_quote_set_at) >= 15 * 60 * 1000 && liveOffers(order.id).length === 0, [clock, liveOffers]);
  const groupOf = useCallback((order: AdminMobileOrder) => openDisputes[order.id] ? 'action' : order.status === 'searching' && ((declines[order.id]?.length ?? 0) > 0 || noResponse(order)) ? 'action' : adminStatusGroup(order.status), [openDisputes, declines, noResponse]);
  const callStore = (order: AdminMobileOrder) => {
    const info = storeOrders[order.id]; const phone = info ? storePhones[info.storeId] : undefined;
    if (!phone) { setMessage('ما في رقم لهالمحل. أضفو من المزيد ثم المتاجر.'); return; }
    void Linking.openURL(`tel:${phone}`).catch(() => setMessage('ما قدرنا نفتح الاتصال.'));
  };
  const statusLabel = (order: AdminMobileOrder) => noResponse(order) ? 'ما حدا رد على الطلب' : order.status === 'searching' && liveOffers(order.id).length === 1 ? 'بانتظار رد السائق' : (orderStatus[order.status] ?? order.status);
  const nameOf = (id: string | null) => id ? (names[id] ?? '#' + id.slice(0, 6)) : '—';
  // Customers who never set a name only have an email on file: show their phone number instead, which is
  // what the admin actually uses to reach them. The email stays as the last resort.
  // A phone order belongs to the admin who wrote it down: show the caller, not that admin's name.
  const isPhoneOrder = (order: AdminMobileOrder) => !!order.address_id && addresses[order.address_id]?.label === PHONE_ORDER_LABEL;
  const customerTitle = (order: AdminMobileOrder) => { if (isPhoneOrder(order)) return 'زبون هاتفي'; const name = nameOf(order.customer_id); return name.startsWith('#') || name.includes('@') ? 'الاسم غير مسجّل' : name; };
  const customerLabel = (order: AdminMobileOrder) => {
    if (isPhoneOrder(order)) { const callerPhone = order.address_id ? addresses[order.address_id]?.contact_phone : null; return callerPhone ? `هاتفي · ${ltrPhone(callerPhone)}` : 'زبون هاتفي'; }
    const name = nameOf(order.customer_id);
    if (!name.includes('@')) return name;
    const phone = order.address_id ? addresses[order.address_id]?.contact_phone : null;
    return phone ? ltrPhone(phone) : name;
  };
  const counts = useMemo(() => {
    const result: Record<string, number> = { all: orders.length, action: 0, searching: 0, active: 0, done: 0 };
    for (const order of orders) { const group = groupOf(order); if (group in result) result[group] += 1; }
    return result;
  }, [orders, groupOf]);
  const filteredOrders = useMemo(() => {
    const term = search.trim().toLowerCase();
    const matchesStatus = (order: AdminMobileOrder) => { const group = groupOf(order); return filter === 'all' || (filter === 'action' ? group === 'action' : filter === 'active' ? group === 'active' || group === 'searching' : filter === 'done' ? adminStatusGroup(order.status) === 'done' : order.status === 'cancelled'); };
    return allOrders.filter((order) => (order.archived ? canArchive : matchesStatus(order)) && (!filterDriver || order.driver_id === filterDriver) && (filterSource === 'all' || (filterSource === 'normal' ? !storeOrders[order.id] : filterSource === 'stores' ? !!storeOrders[order.id] : storeOrders[order.id]?.storeId === filterSource)) && inAdminPeriod(order.created_at, filterPeriod) && (!term || order.id.toLowerCase().includes(term) || order.request_text.toLowerCase().includes(term) || (names[order.customer_id ?? ''] ?? '').toLowerCase().includes(term)));
  }, [allOrders, canArchive, filter, filterDriver, filterPeriod, filterSource, storeOrders, search, names, groupOf]);
  const list = useMemo(() => filteredOrders.filter((order) => !order.archived), [filteredOrders]);
  const archivedList = useMemo(() => filteredOrders.filter((order) => order.archived), [filteredOrders]);
  const filterOrders = useMemo(() => laneChoice === 'archive' && canArchive ? allOrders.filter((order) => order.archived) : orders, [laneChoice, canArchive, allOrders, orders]);
  const sourceChips = useMemo(() => {
    const perStore: Record<string, number> = {}; let normal = 0;
    for (const order of filterOrders) { const info = storeOrders[order.id]; if (info) perStore[info.storeId] = (perStore[info.storeId] ?? 0) + 1; else normal += 1; }
    return { normal, stores: Object.entries(perStore).sort((a, b) => b[1] - a[1]) };
  }, [filterOrders, storeOrders]);
  const driverCounts = useMemo(() => { const map: Record<string, number> = {}; for (const order of filterOrders) if (order.driver_id) map[order.driver_id] = (map[order.driver_id] ?? 0) + 1; return map; }, [filterOrders]);
  const isFinished = useCallback((order: AdminMobileOrder) => (adminStatusGroup(order.status) === 'done' || order.status === 'cancelled') && !openDisputes[order.id] && order.status !== 'disputed', [openDisputes]);
  const activeList = useMemo(() => list.filter((order) => !isFinished(order)).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)), [list, isFinished]);
  const finishedList = useMemo(() => list.filter(isFinished).sort((a, b) => Date.parse(b.status === 'cancelled' ? b.created_at : b.delivered_at ?? b.created_at) - Date.parse(a.status === 'cancelled' ? a.created_at : a.delivered_at ?? a.created_at)), [list, isFinished]);

  const toggleArchive = async () => {
    if (!sheet || !supabase || !online || !canArchive || archiving) return;
    const next = !sheet.archived;
    const confirmed = await confirmPositive(
      next ? 'إرسال الطلب إلى الأرشيف؟' : 'استعادة الطلب؟',
      'طلب #' + sheet.id.slice(0, 6) + (next
        ? ' رح يختفي من قوائم الإدارة. بتقدر ترجّعه بأي وقت.' + (isFinished(sheet) ? '' : ' الطلب رح يضلّ شغّال.')
        : ' رح يرجع لقائمته حسب حالته الحالية.'),
      next ? 'إرسال إلى الأرشيف' : 'استعادة',
    );
    if (!confirmed || openId.current !== sheet.id) return;
    setArchiving(true);
    try {
      const result = await supabase.rpc('admin_set_order_archived', { p_order_id: sheet.id, p_archived: next });
      if (result.error || result.data !== next) throw new Error('archive');
      archiveEpoch.current += 1;
      setOrders((prev) => prev.map((order) => order.id === sheet.id ? { ...order, archived: next } : order));
      setArchiveTotal((n) => Math.max(0, n + (next ? 1 : -1)));
      if (isFinished(sheet)) setFinishedTotal((n) => Math.max(0, n + (next ? -1 : 1)));
      setSheet((current) => current?.id === sheet.id ? null : current);
      showToast(next ? 'تم إرسال الطلب إلى الأرشيف' : 'تمت استعادة الطلب', 'success');
    } catch {
      setMessage('تعذّر تحديث الأرشيف. تأكد من الاتصال وحاول مرة تانية.');
    } finally {
      setArchiving(false);
      void refreshNow();
    }
  };

  useEffect(() => { onBadge('orders', counts.action); }, [counts.action, onBadge]);
  useEffect(() => { if (counts.action === 0 && filter === 'action') setFilter('all'); }, [counts.action, filter]);
  const toneForOrder = (order: AdminMobileOrder) => noResponse(order) ? (color.primary === '#343A32' ? adminToneLight.warn : { bg: '#3A2D18', fg: '#F0CC83' }) : toneFor(order.status);
  const toneFor = (status: string) => {
    const group = adminStatusGroup(status);
    const light = color.primary === '#343A32';
    if (status === 'cancelled') return light ? adminToneLight.bad : { bg: '#451E21', fg: '#FF8A8A' };
    if (group === 'action') return light ? adminToneLight.warn : { bg: '#3A2D18', fg: '#F0CC83' };
    if (group === 'searching') return light ? adminToneLight.info : { bg: '#1C2F3A', fg: '#80CAFF' };
    if (group === 'active') return light ? adminToneLight.ok : { bg: '#26391C', fg: '#B7FF30' };
    return { bg: color.raised, fg: color.muted };
  };
  const openSheet = useCallback((order: AdminMobileOrder) => {
    setFee(order.delivery_quote_set_at ? poundsField(order.delivery_fee_minor) : ''); setReason(''); setMode('all'); setDriverId(''); setDest('plain'); setDestStoreId(''); setShopFace(false); setShopQuery(''); setDestText(orderTextInPounds(order.request_text)); setPricingOpen(false); setStoreAcceptOpen(false); setTimelineOpen(false); setSheet(order);
    setOfferFee(null); offerAsked.current = order.id;
    // Not priced yet: fill the field with the offer price the order was sent with. A database without
    // the offer, or a failed read, leaves the field as it is.
    if (supabase && !order.delivery_quote_set_at && order.status === 'requested') {
      void Promise.resolve(supabase.rpc('admin_order_timed_delivery_fee', { p_order_id: order.id })).then(({ data, error }) => {
        if (error || typeof data !== 'number' || offerAsked.current !== order.id) return;
        setOfferFee(data);
        setFee((current) => current === '' ? poundsField(data) : current);
      }, () => {});
    }
  }, []);
  const [phoneOrderOpen, setPhoneOrderOpen] = useState(false);
  useEffect(() => { onDetail(!!sheet || phoneOrderOpen, () => { if (phoneOrderOpen) setPhoneOrderOpen(false); else setSheet(null); }); }, [sheet, phoneOrderOpen, onDetail]);
  useEffect(() => {
    if (!focusOrderId) return;
    const target = allOrders.find((order) => order.id === focusOrderId && (!order.archived || canArchive));
    if (target) { openSheet(target); onFocusHandled(); return; }
    // An older order (outside the latest 150 in the list), opened from a driver's account history or a
    // report: fetch it on its own so the full order still opens instead of nothing happening.
    if (loading || !supabase) return;
    const client = supabase;
    let alive = true;
    void (async () => {
      const { data, error } = await client.from('admin_order_list').select('*').eq('id', focusOrderId).maybeSingle();
      if (!alive) return;
      if (error || !data) { onFocusHandled(); setMessage('ما قدرنا نفتح هالطلب. تأكد من الاتصال وجرّب مرة ثانية.'); return; }
      const [addressResult, phoneResult] = await Promise.all([
        data.address_id ? client.from('addresses').select('id,label,street,city,neighborhood,building,landmark,contact_phone').eq('id', data.address_id).maybeSingle() : Promise.resolve(null),
        data.driver_id ? client.from('driver_profiles').select('user_id,phone_e164').eq('user_id', data.driver_id).maybeSingle() : Promise.resolve(null),
      ]);
      if (!alive) return;
      const address = addressResult?.data;
      if (address) setAddresses((current) => ({ ...current, [address.id]: address }));
      const phone = phoneResult?.data;
      if (phone?.phone_e164) setDriverPhones((current) => ({ ...current, [phone.user_id]: phone.phone_e164! }));
      setCashCollected((current) => ({ ...current, [data.id]: data.cash_collected_minor }));
      if (data.delivery_note) setDeliveryNotes((current) => ({ ...current, [data.id]: data.delivery_note! }));
      openSheet(data); onFocusHandled();
    })();
    return () => { alive = false; };
  }, [focusOrderId, allOrders, canArchive, loading, openSheet, onFocusHandled, setMessage]);
  useEffect(() => {
    setDispute(null);
    if (!sheet || !(sheet.status === 'disputed' || openDisputes[sheet.id]) || !supabase) return;
    let active = true;
    void supabase.from('order_disputes').select('id,reason,details,opened_by,created_at,previous_order_status').eq('order_id', sheet.id).is('resolved_at', null).limit(1).then(async ({ data }) => {
      const row = data?.[0] ?? null;
      // The report may come from another admin: look up that one name before showing it.
      if (row && !(row.opened_by in namesRef.current)) { const known = await loadAdminNames([row.opened_by]); if (active) { namesRef.current = known; setNames(known); } }
      if (active) setDispute(row);
    });
    return () => { active = false; };
  }, [sheet, openDisputes]);
  const cancelOrder = async (reason: string) => {
    if (!supabase || !sheet) return;
    setCancelling(true);
    const { error } = await supabase.rpc('cancel_admin_order', { p_order_id: sheet.id, p_reason: reason });
    setCancelling(false);
    if (error) { setCancelOpen(false); setMessage(error.message.includes('Order requires a dispute') ? 'الإلغاء بعد الشراء يحتاج متابعة إدارية مفتوحة. افتح متابعة من تفاصيل الطلب أولاً.' : 'ما قدرنا نلغي الطلب. إذا السائق اشترى الأغراض لازم يكون في بلاغ مفتوح على الطلب.'); return; }
    setCancelOpen(false); setSheet(null); await refreshNow(); setMessage('تم إلغاء الطلب، وحُفظ السبب وأُبلغ العميل. المبالغ بعد الشراء بقيت للمراجعة اليدوية.');
  };
  const openAdminReview = async () => {
    if (!supabase || !sheet) return;
    if (!(await confirmAction('فتح متابعة إدارية؟', 'سينتقل الطلب إلى قيد المراجعة ويتوقف مؤقتاً. ستبقى المشتريات والسائق مسجلين؛ تواصل مع العميل لتأكيد الاستلام قبل أن تقرر الإلغاء.', 'فتح متابعة'))) return;
    const reason = 'تعذر التواصل مع السائق';
    const details = 'تأخر التوصيل وتعذر التواصل مع السائق. يلزم التواصل مع العميل للتأكد من استلامه قبل اتخاذ قرار الإلغاء.';
    setOpeningAdminReview(true);
    const { data, error } = await supabase.rpc('admin_open_order_dispute', { p_order_id: sheet.id, p_reason: reason, p_details: details, p_idempotency_key: newRequestKey() });
    setOpeningAdminReview(false);
    if (error || !data) { setMessage(error?.message.includes('active report') ? 'في متابعة مفتوحة لهذا الطلب بالفعل. حدّث الصفحة لمراجعتها.' : 'ما قدرنا نفتح المتابعة الإدارية. حدّث الطلب وحاول مرة ثانية.'); return; }
    setOpenDisputes((current) => ({ ...current, [sheet.id]: true }));
    setDispute({ id: data, reason, details, opened_by: userId, created_at: new Date().toISOString(), previous_order_status: sheet.status });
    setSheet((current) => current?.id === sheet.id ? { ...current, status: 'disputed' } : current);
    await refreshNow();
    setMessage('انفتحت متابعة إدارية وتوقف الطلب مؤقتاً. ما تغيّرت المشتريات أو بيانات السائق. بعد التأكد من العميل، فيك تؤكد التسليم أو تلغي مع السبب أو تترك البلاغ مفتوحاً.');
  };
  useEffect(() => {
    setTimeline(null);
    if (!sheet || !supabase) return;
    let active = true;
    void supabase.from('order_events').select('id,event_type,actor_id,created_at,details').eq('order_id', sheet.id).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(30).then(async ({ data }) => {
      const events = (data ?? []) as { id: number; event_type: string; actor_id: string | null; created_at: string; details: Record<string, unknown> | null }[];
      const unknown = events.flatMap((event) => [event.actor_id, ...(event.event_type === 'order_driver_transferred' ? [event.details?.from_driver, event.details?.to_driver] : [])].filter((id): id is string => typeof id === 'string' && !(id in namesRef.current)));
      if (unknown.length) { const known = await loadAdminNames(unknown); if (active) { namesRef.current = known; setNames(known); } }
      if (active) setTimeline(events.filter((event) => !event.event_type.startsWith('loyalty_')));
    });
    return () => { active = false; };
  }, [sheet]);
  const keepDisputeOpen = () => {
    setSheet(null);
    setMessage('بقي البلاغ مفتوحاً، ولم تتغير حالة الطلب أو مبالغه.');
  };
  const transferOrder = async () => {
    if (!supabase || !sheet || !sheet.driver_id || !transferTo) return;
    const paid = sheet.purchase_amount_minor;
    const toName = nameOf(transferTo);
    if (!(await confirmPositive(`تحويل الطلب لـ${toName}؟`, `الطلب بينتقل فوراً من ${nameOf(sheet.driver_id)} لـ${toName} بنفس المرحلة، وبينحسب للسائق يلي بيوصّلو.${paid !== null ? ` ${nameOf(sheet.driver_id)} دفع ${poundsText(paid)} ل.س حق الأغراض، و${toName} لازم يعطيه ياهن باليد.` : ''}`, 'إي، حوّلو'))) return;
    setTransferring(true);
    const { error } = await supabase.rpc('admin_transfer_order_to_driver', { p_order_id: sheet.id, p_driver_id: transferTo });
    setTransferring(false);
    if (error) {
      const text = error.message ?? '';
      setMessage(error.code === 'PGRST202' || text.includes('Could not find the function') ? 'تحويل الطلب بدو تحديث لقاعدة البيانات لسا ما انطبق.'
        : text.includes('cannot be transferred') ? 'الطلب ما عاد بإيد سائق أو خلص. حدّث الطلبات وشوف حالتو.'
        : text.includes('already with this driver') ? 'الطلب صار مع هالسائق أصلاً.'
        : text.includes('Approved driver required') ? 'هالحساب مو سائق معتمد. اختار سائق تاني.'
        : 'ما قدرنا نحوّل الطلب. تأكد من النت وحاول مرة ثانية.');
      if (text.includes('cannot be transferred') || text.includes('already with this driver')) { setTransferOpen(false); setSheet(null); await refreshNow(); }
      return;
    }
    setTransferOpen(false); setTransferTo(''); setSheet(null); await refreshNow();
    setMessage(`تحوّل الطلب لـ${toName} ورنّ جوالو. ${paid !== null ? 'ذكّر السائقين بتسليم الأغراض وحقها باليد.' : 'بيكمّلو من نفس المرحلة.'}`);
  };
  const settleDispute = async () => {
    if (!supabase || !dispute || !sheet) return;
    const note = settleNote.trim();
    if (note.length < 5) { setMessage('اكتب شو صار وكيف انحلّ الموضوع (٥ أحرف على الأقل).'); return; }
    setResolving(true);
    const { error } = await supabase.rpc('resolve_order_dispute', { p_dispute_id: dispute.id, p_resolution: note });
    setResolving(false);
    if (error) { setMessage(error.message.includes('Open dispute') ? 'البلاغ لم يعد مفتوحاً. حدّث الطلب وحاول مرة ثانية.' : 'ما قدرنا نسكّر البلاغ. تأكد من النت وحاول مرة ثانية.'); return; }
    setSettleOpen(false); setSettleNote(''); setSheet(null); await refreshNow();
    setMessage('تمت التسوية وتسكّر البلاغ. الملاحظة انحفظت بسجل الطلب.');
  };
  // The driver's next step, done by the administration on the driver's behalf (no internet, stuck app).
  const stepShop = !!sheetStore && !!sheet && sheetStore.orderId === sheet.id && ['new', 'preparing', 'ready'].includes(sheetStore.status ?? '');
  const stepKind = !sheet || !sheet.driver_id ? null : sheet.status === 'accepted' || sheet.status === 'assigned' ? (stepShop ? 'collect' : 'shop') : sheet.status === 'shopping' ? 'purchase' : sheet.status === 'purchased' ? 'start' : sheet.status === 'delivering' ? 'deliver' : null;
  const stepLabel = stepKind === 'collect' ? 'استلم الطلب من المحل' : stepKind === 'shop' ? 'بلّش الشراء' : stepKind === 'purchase' ? 'تم الشراء' : stepKind === 'start' ? 'بلّش التوصيل' : stepKind === 'deliver' ? 'تم التسليم' : '';
  const stepFee = Math.max(0, (sheet?.delivery_fee_minor ?? 0) - Math.max(0, sheet?.loyalty_discount_minor ?? 0));
  const runStep = async (amount: number | null) => {
    if (!supabase || !sheet || !stepKind) return;
    const orderId = sheet.id; const kind = stepKind;
    setCompleting(true);
    const { data, error } = await supabase.rpc('admin_step_order_for_driver', { p_order_id: orderId, p_amount_minor: amount, p_note: kind === 'deliver' ? completeNote.trim() || null : null });
    setCompleting(false);
    if (error) {
      const text = error.message || '';
      setMessage(isSchemaError(error) ? 'هالكبسة بدها تحديث لقاعدة البيانات أول (admin_step_order_for_driver).' : text.includes('no driver') ? 'الطلب ما عاد مع سائق. حدّث الطلب.' : text.includes('cannot be continued') ? 'حالة الطلب تغيّرت. حدّث الطلب.' : 'ما مشيت الخطوة. تأكد من الاتصال وجرّب مرة تانية.');
      if (text.includes('no driver') || text.includes('cannot be continued')) { setCompleteOpen(false); setSheet(null); await refreshNow(); }
      return;
    }
    setCompleteOpen(false);
    const after = typeof data === 'string' ? data : '';
    if (after === 'delivered' || after === 'settled') { setSheet(null); setMessage('تسجّل تم التسليم وانسكّر الطلب.'); }
    else { setSheet((current) => current?.id === orderId && after ? { ...current, status: after as typeof current.status, ...((kind === 'purchase' || kind === 'collect') && amount !== null ? { purchase_amount_minor: amount } : {}) } : current); setMessage(`تمت الخطوة عن السائق: ${stepLabel}.`); }
    await refreshNow();
  };
  const pressStep = async () => {
    if (!sheet || !stepKind) return;
    if (stepKind === 'collect') {
      const shopPrice = sheetStore && sheetStore.orderId === sheet.id ? sheetStore.price : null;
      setCompletePurchase(poundsField(shopPrice)); setCompleteNote(''); setCompleteOpen(true); return;
    }
    if (stepKind === 'purchase' || stepKind === 'deliver') {
      const purchase = sheet.purchase_amount_minor;
      setCompletePurchase(purchase == null ? '' : poundsField(stepKind === 'purchase' ? purchase : purchase + stepFee)); setCompleteNote(''); setCompleteOpen(true); return;
    }
    if (!(await confirmPositive(`${stepLabel}؟`, `بتتسجّل هالخطوة عن السائق، والزبون بيوصلو نفس إشعار السائق.`, stepLabel))) return;
    await runStep(null);
  };
  const submitStepAmount = async () => {
    const amount = minorFromField(completePurchase);
    if (amount === null || amount < 0 || amount > 100000000) { setMessage(stepKind === 'deliver' ? 'اكتب المبلغ اللي استلمو السائق من الزبون.' : stepKind === 'collect' ? 'اكتب المبلغ اللي دفعو السائق للمحل.' : 'اكتب ثمن المشتريات.'); return; }
    if (stepKind === 'collect' && amount === 0) { setMessage('المبلغ ما بيصير صفر. اكتب اللي دفعو السائق للمحل.'); return; }
    if (stepKind === 'deliver' && !(await confirmPositive('تم التسليم؟', `الطلب بينسكّر: المستلم من الزبون ${poundsText(amount)} ل.س. ما بينرجع عنها.`, 'تم التسليم'))) return;
    await runStep(amount);
  };
  const confirmDisputedDelivery = async () => {
    if (!supabase || !dispute || !sheet) return;
    const amount = minorFromField(deliveryCashAmount);
    if (amount === null || amount < 0 || amount > 100000000) { setMessage('أدخل المبلغ الذي استلمه السائق من العميل بشكل صحيح.'); return; }
    if (deliveryVerificationNote.trim().length < 5) { setMessage('اكتب كيف تأكدت من استلام العميل للطلب.'); return; }
    if (!(await confirmPositive('تأكيد تسليم الطلب؟', `سيُسجّل الطلب كمسدّد. تأكدت من العميل أن الطلب وصل، وأن المبلغ المستلم هو ${poundsText(amount)} ل.س؟`, 'تأكيد التسليم والتسوية'))) return;
    setResolving(true);
    const { error } = await supabase.rpc('admin_confirm_disputed_order_delivery', {
      p_dispute_id: dispute.id,
      p_cash_collected_minor: amount,
      p_resolution: deliveryVerificationNote.trim(),
    });
    setResolving(false);
    if (error) { setMessage(error.message.includes('Open dispute') ? 'البلاغ لم يعد مفتوحاً. حدّث الطلب وحاول مرة ثانية.' : 'ما قدرنا نؤكد التسليم والتسوية. راجع حالة الطلب وحاول مرة ثانية.'); return; }
    setDeliveryConfirmOpen(false); setDeliveryVerificationNote(''); setSheet(null); await refreshNow();
    setMessage('تأكد التسليم، أُغلِق البلاغ، وسُجلت التسوية.');
  };
  const actionable = !!sheet && ['requested', 'quoted', 'searching'].includes(sheet.status) && !sheet.driver_id;
  const sheetWelcome = !!sheet && sheetWelcomeFor === sheet.id;
  const canConfirmDisputedDelivery = !!sheet && !!dispute && !!sheet.driver_id && sheet.purchase_amount_minor !== null
    && (sheet.status === 'delivering' || (sheet.status === 'disputed' && dispute.previous_order_status === 'delivering'));
  const openDeliveryConfirmation = () => {
    if (!sheet) return;
    setDeliveryCashAmount(poundsField(sheet.cash_collected_minor ?? ((sheet.purchase_amount_minor ?? 0) + sheet.delivery_fee_minor - sheet.loyalty_discount_minor)));
    setDeliveryVerificationNote('');
    setDeliveryConfirmOpen(true);
  };
  // The shop-owner flow for the open order: waiting at the shop, refused by it, or about to be sent to it.
  const sheetShop = sheet && sheetStore && sheetStore.orderId === sheet.id ? sheetStore : null;
  const shopStageOpen = !!sheet && sheet.status === 'quoted' && !sheet.driver_id && !!sheetShop?.sentAt;
  const atStore = shopStageOpen && sheetShop?.status === 'new';
  const storeRefused = shopStageOpen && sheetShop?.status === 'rejected';
  const toStore = atStore || (!!sheet && !!sheetShop?.routes && !sheetShop.status && ['requested', 'quoted'].includes(sheet.status) && !sheet.driver_id);
  const acceptForStore = async (prep: number, price: number) => {
    if (!supabase || !sheet || storeBusy) return;
    setStoreBusy(true);
    const { error } = await supabase.rpc('admin_accept_store_order', { p_order_id: sheet.id, p_prep_minutes: prep, p_price_minor: price });
    setStoreBusy(false);
    if (error && !/not waiting for the store/i.test(error.message)) { setMessage('ما قدرنا نقبل الطلب عن المحل. تأكد من الاتصال وجرّب مرة تانية.'); return; }
    setStoreAcceptOpen(false); setSheet(null); await refreshNow();
    setMessage(error ? 'الطلب ما عاد ناطر المحل: ردّ عليه أو تلغى. افتحو من جديد.' : 'قبلت الطلب عن المحل وانبعت للسائقين. المحل لازم يكبس «الطلب جاهز» بس يجهّزو.');
  };
  const ringStore = async () => {
    if (!supabase || !sheet || ringBusy) return;
    const orderId = sheet.id;
    setRingBusy(true);
    const { data, error } = await supabase.rpc('admin_ring_store_order', { p_order_id: orderId });
    setRingBusy(false);
    if (error) {
      setMessage(isSchemaError(error) ? 'كبسة التذكير بدها تحديث للقاعدة لسا ما تطبّق.' : /not waiting for the store/i.test(error.message) ? 'الطلب ما عاد ناطر المحل: ردّ عليه أو تغيّر وضعو. افتحو من جديد.' : 'ما قدرنا نبعت التذكير. تأكد من الاتصال وجرّب مرة تانية.');
      return;
    }
    const out = (data ?? {}) as { rung?: boolean; wait_seconds?: number };
    if (!out.rung && !out.wait_seconds) { setMessage('ما في حساب صاحب محل مربوط بهالمحل، فما في جوال يرن. اتصل فيه.'); return; }
    setRing({ orderId, left: Math.max(1, Math.min(60, Math.round(out.wait_seconds ?? 60))), note: out.rung ? 'رنّ جوال صاحب المحل هلق. إذا ما رد، جرّب اتصال.' : 'انبعت تذكير من شوي. استنى شوي قبل ما تعيدها.' });
  };
  const continueAsOrdinary = async () => {
    if (!supabase || !sheet || storeBusy) return;
    if (!await confirmDialog('تكمّل كطلب عادي؟', 'الطلب بيروح للسائقين كطلب عادي: السائق بيشتري الأغراض من أقرب محل وبيسجّل المبلغ يلي دفعو. الزبون بيوصلو إشعار إنو الطلب كمّل من محل تاني.', 'كمّل كطلب عادي')) return;
    setStoreBusy(true);
    const { data, error } = await supabase.rpc('admin_continue_store_order', { p_order_id: sheet.id });
    setStoreBusy(false);
    if (error) { setMessage('ما قدرنا نكمّل الطلب. تأكد من الاتصال وجرّب مرة تانية.'); return; }
    setSheet(null); await refreshNow();
    setMessage(data ? `الطلب كمّل كطلب عادي وانبعت لـ ${data} سائق.` : 'الطلب كمّل كطلب عادي، بس ما في سائق متاح هلق. أعد الإرسال بس يتوفر سائق.');
  };
  // A written order (no shop yet), or one its shop refused, can be handed to a shop from the pricing sheet.
  const canPickShop = !!sheet && !sheet.driver_id && (storeRefused || (!sheetShop && !storeOrders[sheet.id] && ['requested', 'quoted'].includes(sheet.status)));
  const viaShop = canPickShop && (dest === 'shop' || storeRefused);
  const pickedShop = Array.isArray(shopChoices) ? shopChoices.find((shop) => shop.id === destStoreId) ?? null : null;
  const loadShopChoices = async () => {
    if (!supabase) return;
    setShopChoices((current) => Array.isArray(current) ? current : 'loading');
    const { data, error } = await Promise.resolve(supabase.rpc('admin_stores_for_order')).then((result) => result, () => ({ data: null, error: { message: 'network', code: '' } }));
    if (error) { setShopChoices((current) => Array.isArray(current) ? current : error.code === 'PGRST202' || isSchemaError(error) ? 'missing' : 'failed'); return; }
    setShopChoices(Array.isArray(data) ? data as AdminShopChoice[] : []);
  };
  const openShopFace = () => { setShopQuery(''); setShopFace(true); void loadShopChoices(); };
  const priceAndRoute = async () => {
    if (!supabase || !sheet) return;
    const amount = minorFromField(fee); // typed in pounds, kept in hundredths
    if (amount === null || amount < 0 || amount > 100000000) { setMessage('أدخل أجرة توصيل صحيحة.'); return; }
    if (viaShop && !pickedShop) { setMessage('اختار المحل يلي بدك تبعتلو الطلب.'); return; }
    const words = destText.trim();
    if (viaShop && !words) { setMessage('نص الطلب فاضي. اكتب شو لازم المحل يجهّز.'); return; }
    const oneDriver = mode === 'driver';
    if (oneDriver && !driverId) { setMessage('اختر السائق الذي تريد إسناد الطلب له.'); return; }
    const ownerFirst = viaShop ? !!pickedShop?.owner_answers : toStore;
    const target = viaShop ? pickedShop?.name ?? 'المحل' : 'المحل';
    setBusy(true);
    const { data, error } = viaShop && pickedShop
      ? await supabase.rpc('admin_send_order_to_store', { p_order_id: sheet.id, p_store_id: pickedShop.id, p_fee_minor: amount, p_driver_id: oneDriver ? driverId : null, p_reason: reason.trim(), p_expected_quote_at: sheet.delivery_quote_set_at, ...(words !== orderTextInPounds(sheet.request_text).trim() ? { p_request_text: words } : {}) })
      : await supabase.rpc('admin_price_and_dispatch_checked', { p_order_id: sheet.id, p_expected_quote_at: sheet.delivery_quote_set_at, p_fee_minor: amount, p_driver_id: oneDriver ? driverId : null, p_reason: reason.trim() });
    setBusy(false);
    if (viaShop && error) {
      if (error.code === 'PGRST202' || isSchemaError(error)) { setMessage('تحويل الطلب لمحل بدو تحديث لقاعدة البيانات أول (admin_sends_order_to_store).'); return; }
      if (/Store is closed now|Store not available/.test(error.message)) { setShopChoices(null); setDestStoreId(''); setMessage(`${target} مسكّر أو مو متاح هلق. اختار محل تاني.`); return; }
      if (/Store rejected this order/.test(error.message)) { setDestStoreId(''); setMessage('هالمحل رفض الطلب. اختار محل تاني.'); return; }
      if (/Order already belongs to a store/.test(error.message)) { setSheet(null); setPricingOpen(false); await refreshNow(); setMessage('الطلب صار تابع لمحل. افتحو من جديد.'); return; }
    }
    if (error?.message?.includes('Selected driver is not available')) { setMessage('السائق يلي اخترتو مو متصل هلق. اختار غيرو أو ابعت للكل.'); return; }
    if (error?.message?.includes('Store rejected this order')) { setPricingOpen(false); setMessage('المحل رفض هالطلب. كمّلو كطلب عادي أو الغيه من صفحة الطلب.'); return; }
    if (error?.message === 'Order quote changed') {
      setSheet(null); setPricingOpen(false); await refreshNow();
      setMessage('تم تسعير الطلب من أدمن تاني. افتح الطلب من جديد لتشوف السعر.'); return;
    }
    // A transfer that failed changes nothing on the order: say so, with the server's own reason, so it is never mistaken for sent.
    if (error && viaShop) { setMessage(`الطلب ما تحوّل لـ${target} وما تغيّر عليه شي. السبب من السيرفر: ${(error.message || 'غير معروف').slice(0, 140)}`); return; }
    if (error) { setMessage('ما قدرنا نحفظ الأجرة أو نرسل الطلب. تأكد من توفر السائق وحاول مرة ثانية.'); return; }
    setSheet(null); setPricingOpen(false); await refreshNow();
    setMessage(data === -1 ? `تم التسعير والطلب راح لصاحب ${target}. جوالو عم يرن لحتى يقبل أو يرفض، ${oneDriver ? `وبس يقبل بيروح العرض لـ${nameOf(driverId)} بس.` : 'وبس يقبل بيروح للسائقين المتاحين.'}` : !ownerFirst && viaShop && !oneDriver ? (data ? `الطلب تحوّل لـ${target} وانبعت لـ ${data} سائق متاح؛ أول من يقبل يحصل عليه.` : `الطلب تحوّل لـ${target}، بس ما في سائق متاح هلق. أعد الإرسال بس يتوفر سائق.`) : mode === 'driver' ? 'تم تحديد الأجرة وإرسال الطلب للسائق المحدد، بانتظار رده.' : data ? `تم إرسال العرض إلى ${data} سائق متاح؛ أول من يقبل يحصل على الطلب.` : 'تم حفظ الأجرة، ولا يوجد سائق متاح حالياً. أعد الإرسال عند توفر سائق.');
  };

  const input = { minHeight: 50, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: color.border, backgroundColor: color.raised, color: color.text, textAlign: 'left' as const, fontSize: 15 } as const;

  if (sheet) {
    const address = sheet.address_id ? addresses[sheet.address_id] : undefined;
    const { body } = splitPickup(sheet.request_text);
    const delivered = ['delivered', 'settled'].includes(sheet.status);
    const tone = toneForOrder(sheet);
    const sheetStoreId = storeOrders[sheet.id]?.storeId ?? '';
    const segment = (on: boolean) => ({ flex: 1, minHeight: 46, borderRadius: 13, borderWidth: 1.5, borderColor: on ? color.primary : color.border, backgroundColor: on ? color.primary : color.surface, alignItems: 'center' as const, justifyContent: 'center' as const });
    const chosenDriver = drivers.find((driver) => driver.user_id === driverId);
    const light = color.primary === '#343A32';
    const alertTone = { warn: light ? { bg: '#FFF3D6', fg: '#7A5200', line: '#E9C77A' } : { bg: '#3A2D18', fg: '#F0CC83', line: '#735F32' }, bad: light ? { bg: '#FDE8E8', fg: '#A3261F', line: '#F0B4B0' } : { bg: '#451E21', fg: '#FF8A8A', line: '#7A3236' }, ok: light ? { bg: '#E6F4E2', fg: '#2F6B21', line: '#B5DCA9' } : { bg: 'rgba(82,213,160,0.14)', fg: '#52D5A0', line: '#2E6B55' } };
    const cancelled = sheet.status === 'cancelled';
    const disputedNow = sheet.status === 'disputed' || !!openDisputes[sheet.id];
    const storeInfo = sheetStore && sheetStore.orderId === sheet.id ? sheetStore : null;
    const card = { backgroundColor: color.surface, borderColor: color.border, borderWidth: 1, borderRadius: 18 } as const;
    const rtlText = { textAlign: 'right' as const, writingDirection: 'rtl' as const };
    const sec = (title: string, end?: ReactNode) => <View style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 4, marginTop: 8 }}><Text style={{ color: color.text, fontSize: 15, fontWeight: '900', ...rtlText }}>{title}</Text>{end}</View>;
    const alert = (kind: keyof typeof alertTone, text: string, key?: string) => <View key={key} style={{ direction: 'rtl', flexDirection: 'row', gap: 8, alignItems: 'flex-start', backgroundColor: alertTone[kind].bg, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10 }}><SymbolView name={kind === 'ok' ? { ios: 'checkmark.circle.fill', android: 'check_circle', web: 'check_circle' } : { ios: 'exclamationmark.triangle.fill', android: 'warning', web: 'warning' }} tintColor={alertTone[kind].fg} size={16} /><Text style={{ flex: 1, color: alertTone[kind].fg, fontSize: 13.5, fontWeight: '800', lineHeight: 21, ...rtlText }}>{text}</Text></View>;
    const callButton = (label: string, onPress: () => void) => <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={4} style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: color.raised, borderWidth: 1, borderColor: color.border, alignItems: 'center', justifyContent: 'center' }}><SymbolView name={{ ios: 'phone', android: 'call', web: 'call' }} tintColor={color.primary} size={19} /></Pressable>;
    const dial = (phone: string) => { void Linking.openURL(`tel:${phone}`).catch(() => setMessage('ما قدرنا نفتح الاتصال.')); };
    const party = (symbol: { ios: SFSymbol; android: AndroidSymbol; web: AndroidSymbol }, kind: string, title: string, lines: ReactNode, end: ReactNode, first = false) => <View style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 14, paddingVertical: 12, borderTopWidth: first ? 0 : 1, borderTopColor: color.border }}>
      <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: color.raised, alignItems: 'center', justifyContent: 'center' }}><SymbolView name={symbol} tintColor={color.muted} size={19} /></View>
      <View style={{ flex: 1, minWidth: 0, alignItems: 'flex-start', gap: 1 }}>
        <Text style={{ color: color.muted, fontSize: 11.5, fontWeight: '800', ...rtlText }}>{kind}</Text>
        <Text numberOfLines={1} style={{ color: color.text, fontSize: 15.5, fontWeight: '900', ...rtlText }}>{title}</Text>
        {lines}
      </View>
      {end}
    </View>;
    const subLine = (text: string, ltr = false, tint?: string) => <Text style={{ color: tint ?? color.muted, fontSize: 12.5, lineHeight: 19, textAlign: 'right', writingDirection: ltr ? 'ltr' : 'rtl' }}>{text}</Text>;
    const step = adminDoneSteps[sheet.status] ?? 0;
    const addressLine = address ? [address.neighborhood, address.label].filter(Boolean).join(' · ') : '';
    const addressMore = address ? [address.city, address.street, address.building ? 'بناء ' + address.building : '', address.landmark].filter(Boolean).join(' · ') : '';
    const storeStatusText = storeInfo?.status === 'rejected' ? 'رفض الطلب' : atStore ? 'الطلب عند صاحب المحل' : storeInfo?.sentAt && storeInfo.status === 'preparing' ? 'عم يجهّز الطلب' : storeInfo?.sentAt && storeInfo.status === 'ready' ? 'الطلب جاهز' : '';
    const storePhone = sheetStoreId ? storePhones[sheetStoreId] : undefined;
    const shopName = storeNames[sheetStoreId] ?? 'المحل';
    // the shop's own number, else its owner's
    const storeReach = storePhone || storeInfo?.ownerPhone || '';
    // minutes since the shop accepted, against the preparation time it gave
    const prepPassed = storeInfo?.respondedAt && storeInfo.status === 'preparing' ? Math.max(0, Math.floor((clock - Date.parse(storeInfo.respondedAt)) / 60_000)) : null;
    const storeWaited = storeInfo?.sentAt ? Math.max(0, Math.floor((clock - Date.parse(storeInfo.sentAt)) / 60_000)) : 0;
    const storeLate = storeWaited >= 3;
    const ringLeft = ring && sheet && ring.orderId === sheet.id ? ring.left : 0;
    const ringTint = light ? '#287A55' : '#52D5A0';
    const ringButton = <Pressable disabled={ringBusy || ringLeft > 0 || !online} onPress={() => void ringStore()} accessibilityRole="button" accessibilityLabel="تذكير المحل: رنّ عليه مرة تانية" style={({ pressed }) => ({ flex: 1, minHeight: 46, borderRadius: 14, borderWidth: 1.5, borderColor: ringTint, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, opacity: ringBusy || !online ? 0.55 : ringLeft > 0 ? 0.7 : pressed ? 0.8 : 1 })}>{ringBusy ? <ActivityIndicator size="small" color={ringTint} /> : <Text style={{ color: ringTint, fontSize: 14.5, fontWeight: '900', fontVariant: ['tabular-nums'] }}>{ringLeft > 0 ? `✓ ${Math.floor(ringLeft / 60)}:${String(ringLeft % 60).padStart(2, '0')}` : '🔔 تذكير'}</Text>}</Pressable>;
    const driverPhone = sheet.driver_id ? driverPhones[sheet.driver_id] : undefined;
    const purchase = sheet.purchase_amount_minor;
    const feeAmount = sheet.delivery_quote_set_at || sheet.delivery_fee_minor ? sheet.delivery_fee_minor : null;
    // The page's own timeline is the freshest (newest first); the list's answer covers the moment before it loads.
    const pricedBy = timeline?.find((event) => event.event_type === 'delivery_quote_set' && event.actor_id)?.actor_id ?? pricers[sheet.id] ?? null;
    const discount = sheet.loyalty_discount_minor ?? 0;
    const moneyRow = (label: string, value: string, strong = false, first = false) => <View style={{ direction: 'rtl', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 9, borderTopWidth: first ? 0 : 1, borderTopColor: color.border }}><Text style={{ color: strong ? color.text : color.muted, fontSize: strong ? 14.5 : 13.5, fontWeight: strong ? '900' : '600', ...rtlText }}>{label}</Text><Text style={{ color: color.text, fontSize: strong ? 16 : 14, fontWeight: '900', writingDirection: 'ltr' }}>{value}</Text></View>;
    const syp = moneyText;
    const eventLine = (event: NonNullable<typeof timeline>[number], first: boolean) => { const detail = event.details ?? {}; const from = typeof detail.previous_status === 'string' ? detail.previous_status : typeof detail.previous_order_status === 'string' ? detail.previous_order_status : ''; const why = ['admin_cancelled', 'customer_cancelled', 'driver_cancelled'].includes(event.event_type) && typeof detail.reason === 'string' ? detail.reason.trim() : ''; return <View key={event.id} style={{ direction: 'rtl', flexDirection: 'row', gap: 10, paddingVertical: 9, borderTopWidth: first ? 0 : 1, borderTopColor: color.border }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color.primary, marginTop: 7 }} />
      <View style={{ flex: 1, alignItems: 'flex-start' }}><Text style={{ color: color.text, fontSize: 13.5, fontWeight: '800', ...rtlText }}>{event.event_type === 'no_driver_response' && detail.reason === 'no_driver_online' ? 'ما في ولا سائق متصل' : event.event_type === 'no_driver_response' && detail.reason === 'store_order_three_minutes' ? 'ما حدا قبل من 3 دقايق، رنّينا مرة تانية' : event.event_type === 'no_driver_response' && detail.reason === 'store_order_still_waiting' ? 'تذكير: الطلب لسا بلا سائق' : event.event_type === 'no_driver_response' && detail.reason === 'chosen_driver_unavailable' ? 'السائق المحدد مو متاح، راح الطلب للكل' : event.event_type === 'no_driver_response' && detail.reason === 'chosen_driver_no_answer' ? 'السائق المحدد ما قبل، رنّينا عليه مرة تانية' : event.event_type === 'store_rejected' && detail.reminder === 'rejected_waiting' ? 'تذكير: الطلب المرفوض ناطر قرارك' : event.event_type === 'store_unanswered' && detail.reminder === 'prep_overdue' ? 'تذكير للمحل: خلص وقت التحضير' : event.event_type === 'store_accepted' && detail.by_admin === true ? 'قبلت الإدارة الطلب عن المحل' : event.event_type === 'no_driver_response' && detail.reason === 'driver_online' ? 'صار في سائق متصل' : eventLabels[event.event_type] ?? event.event_type}{from ? ` (من: ${orderStatus[from] ?? from})` : ''}</Text>{why ? <Text style={{ color: color.muted, fontSize: 12, lineHeight: 18, ...rtlText }}>السبب: {why}</Text> : null}{event.event_type === 'dispute_resolved' && typeof detail.resolution === 'string' && detail.resolution.trim() ? <Text selectable style={{ color: color.muted, fontSize: 12, lineHeight: 18, ...rtlText }}>الملاحظة: {detail.resolution.trim()}</Text> : null}{event.event_type === 'order_driver_transferred' && typeof detail.from_driver === 'string' && typeof detail.to_driver === 'string' ? <Text style={{ color: color.muted, fontSize: 12, lineHeight: 18, ...rtlText }}>من {nameOf(detail.from_driver)} إلى {nameOf(detail.to_driver)}</Text> : null}</View>
      <View style={{ alignItems: 'flex-end' }}><Text style={{ color: color.muted, fontSize: 11.5, ...rtlText }}>{event.actor_id ? nameOf(event.actor_id) : 'النظام'}</Text><Text style={{ color: color.muted, fontSize: 11, writingDirection: 'ltr' }}>{shortDateTimeFormatter.format(new Date(event.created_at))}</Text></View>
    </View>; };
    const otherRow = (title: string, sub: string, tint: string, symbol: { ios: SFSymbol; android: AndroidSymbol; web: AndroidSymbol }, onPress: () => void, disabled: boolean, first: boolean) => <Pressable disabled={disabled} onPress={onPress} accessibilityRole="button" accessibilityState={{ disabled }} style={({ pressed }) => ({ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 14, paddingVertical: 12, borderTopWidth: first ? 0 : 1, borderTopColor: color.border, opacity: disabled ? 0.55 : pressed ? 0.7 : 1 })}>
      <SymbolView name={symbol} tintColor={tint} size={19} />
      <View style={{ flex: 1, alignItems: 'flex-start' }}><Text style={{ color: tint, fontSize: 14.5, fontWeight: '900', ...rtlText }}>{title}</Text><Text style={{ color: color.muted, fontSize: 12, lineHeight: 18, ...rtlText }}>{sub}</Text></View>
      <SymbolView name={{ ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' }} tintColor={color.muted} size={16} />
    </Pressable>;
    const canReview = !disputedNow && ['shopping', 'purchased', 'delivering'].includes(sheet.status) && purchase !== null;
    const canCancel = !delivered && !cancelled && !disputedNow;
    const mainButton = (label: string, onPress: () => void, opts: { outline?: boolean; disabled?: boolean; tint?: string } = {}) => <Pressable key={label} disabled={opts.disabled} onPress={onPress} accessibilityRole="button" accessibilityState={{ disabled: !!opts.disabled }} style={({ pressed }) => ({ flex: opts.outline ? 1 : 2, minHeight: 54, borderRadius: 17, flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center', backgroundColor: opts.outline ? color.surface : color.primary, borderWidth: opts.outline ? 1.5 : 0, borderColor: opts.tint ?? color.border, opacity: opts.disabled ? 0.55 : pressed ? 0.8 : 1 })}><Text style={{ color: opts.outline ? (opts.tint ?? color.text) : color.background, fontSize: 15.5, fontWeight: '900' }}>{label}</Text></Pressable>;
    const receipt = delivered ? <ReceiptButton admin data={{ storeName: storeOrders[sheet.id] ? storeNames[storeOrders[sheet.id].storeId] : undefined, id: sheet.id, createdAt: sheet.created_at, deliveredAt: sheet.delivered_at, deliveryProofPath: sheet.delivery_proof_path, request: sheet.request_text, address: sheet.address_id ? addresses[sheet.address_id] ?? null : null, purchase: sheet.purchase_amount_minor, fee: sheet.delivery_fee_minor, feeDiscount: sheet.loyalty_discount_minor, collected: cashCollected[sheet.id] ?? null, note: deliveryNotes[sheet.id] ?? null, driverName: nameOf(sheet.driver_id), customerName: customerLabel(sheet) }} /> : null;
    const footer: ReactNode[] = atStore || storeRefused ? [] : actionable
      ? [mainButton(sheet.status === 'searching' ? 'أعد الإرسال أو أسند سائق' : sheet.delivery_quote_set_at ? 'أرسل للسائقين' : 'سعّر وأرسل', () => setPricingOpen(true))]
      : disputedNow && dispute
        ? [...(delivered || cancelled ? [] : [mainButton('ألغِ', () => setCancelOpen(true), { outline: true, tint: alertTone.bad.fg, disabled: cancelling || !online })]), ...(canConfirmDisputedDelivery ? [mainButton('أكّد التسليم', openDeliveryConfirmation, { disabled: resolving || !online })] : [])]
        : [];
    return <SafeAreaView style={[style.safe, { flex: 1 }]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}>
        <AdminHeader title={`طلب #${sheet.id.slice(0, 6)}`} subtitle={`من ${timeAgo(sheet.created_at)}`} back={<AdminBackButton onPress={() => setSheet(null)} />} actions={<View style={{ backgroundColor: tone.bg, borderRadius: 11, paddingHorizontal: 10, minHeight: 28, justifyContent: 'center' }}><Text style={{ color: tone.fg, fontSize: 12, fontWeight: '900' }}>{atStore ? 'عند صاحب المحل' : storeRefused ? 'المحل رفض' : noResponse(sheet) ? 'ما حدا رد' : sheet.status === 'searching' && liveOffers(sheet.id).length === 1 ? 'بانتظار رد السائق' : adminShortStatus[sheet.status] ?? statusLabel(sheet)}</Text></View>} />
        <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 14, paddingTop: 2, gap: 8, paddingBottom: 28 }}>
          {storeRefused && storeInfo ? <View style={[card, { padding: 14, gap: 10, borderColor: alertTone.bad.line }]}>
            {alert('bad', `${shopName} رفض الطلب. السبب: ${storeInfo.reason ?? 'ما انكتب سبب'}`)}
            <Text style={{ color: color.muted, fontSize: 13, lineHeight: 21, ...rtlText }}>الطلب لسا عندك، والزبون عرف إنو المحل اعتذر وإنك عم تشوف حل. اختار:</Text>
            <Pressable disabled={storeBusy || !online} onPress={() => void continueAsOrdinary()} accessibilityRole="button" style={({ pressed }) => ({ minHeight: 52, borderRadius: 16, backgroundColor: color.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, opacity: storeBusy || !online ? 0.55 : pressed ? 0.8 : 1 })}>{storeBusy ? <ActivityIndicator size="small" color={color.background} /> : <Text style={{ color: color.background, fontSize: 15.5, fontWeight: '900' }}>كمّل كطلب عادي من أقرب محل</Text>}</Pressable>
            <Pressable disabled={storeBusy || !online} onPress={() => { setDest('shop'); setDestStoreId(''); setPricingOpen(true); openShopFace(); }} accessibilityRole="button" style={({ pressed }) => ({ minHeight: 48, borderRadius: 16, borderWidth: 1.5, borderColor: color.border, backgroundColor: color.surface, alignItems: 'center', justifyContent: 'center', opacity: storeBusy || !online ? 0.55 : pressed ? 0.8 : 1 })}><Text style={{ color: color.text, fontSize: 15, fontWeight: '900' }}>ابعتو لمحل تاني</Text></Pressable>
            <Pressable disabled={storeBusy || cancelling || !online} onPress={() => setCancelOpen(true)} accessibilityRole="button" style={({ pressed }) => ({ minHeight: 48, borderRadius: 16, borderWidth: 1.5, borderColor: alertTone.bad.fg, alignItems: 'center', justifyContent: 'center', opacity: storeBusy || cancelling || !online ? 0.55 : pressed ? 0.8 : 1 })}><Text style={{ color: alertTone.bad.fg, fontSize: 15, fontWeight: '900' }}>ألغِ الطلب مع سبب</Text></Pressable>
          </View> : storeInfo?.status === 'rejected' ? alert('bad', `${shopName} رفض الطلب. السبب: ${storeInfo.reason ?? 'ما انكتب سبب'}`) : null}
          {atStore && storeInfo ? <View style={[card, { padding: 14, gap: 10, borderColor: storeLate ? alertTone.warn.line : color.border }]}>
            <View style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <Text style={{ flex: 1, color: color.text, fontSize: 15, fontWeight: '900', ...rtlText }}>🔔 الطلب عند {shopName}</Text>
              <View style={{ backgroundColor: storeLate ? alertTone.warn.bg : color.raised, borderRadius: 10, paddingHorizontal: 9, minHeight: 24, justifyContent: 'center' }}><Text style={{ color: storeLate ? alertTone.warn.fg : color.muted, fontSize: 12, fontWeight: '900' }}>ناطر من {storeWaited} د</Text></View>
            </View>
            {storeLate ? alert('warn', `صاحب المحل ما رد من ${storeWaited} دقيقة. تواصل معو، أو اقبل الطلب عنو.`) : <Text style={{ color: color.muted, fontSize: 13, lineHeight: 21, ...rtlText }}>جوال صاحب المحل عم يرن لحتى يقبل أو يرفض، وبس يرد بيوصلك إشعار.</Text>}
            {storeReach ? <View style={{ direction: 'rtl', flexDirection: 'row', gap: 8 }}>
              <Pressable onPress={() => dial(storeReach)} accessibilityRole="button" accessibilityLabel="اتصال بالمحل" style={({ pressed }) => ({ flex: 1, minHeight: 46, borderRadius: 14, borderWidth: 1, borderColor: color.border, backgroundColor: color.raised, flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.8 : 1 })}><SymbolView name={{ ios: 'phone', android: 'call', web: 'call' }} tintColor={color.primary} size={17} /><Text style={{ color: color.text, fontSize: 14.5, fontWeight: '900' }}>اتصال</Text></Pressable>
              <Pressable onPress={() => void Linking.openURL(whatsappUrl(syrianInternational(storeReach))).catch(() => setMessage('ما قدرنا نفتح واتساب.'))} accessibilityRole="button" accessibilityLabel="واتساب المحل" style={({ pressed }) => ({ flex: 1, minHeight: 46, borderRadius: 14, backgroundColor: '#25D366', alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.8 : 1 })}><Text style={{ color: '#06301A', fontSize: 14.5, fontWeight: '900' }}>واتساب</Text></Pressable>
              {ringButton}
            </View> : <><Text style={{ color: color.muted, fontSize: 12.5, lineHeight: 20, ...rtlText }}>ما في رقم مسجّل للمحل ولا لصاحبو. أضفو من المتاجر.</Text><View style={{ flexDirection: 'row' }}>{ringButton}</View></>}
            {ringLeft > 0 ? <Text style={{ color: ringTint, fontSize: 12.5, fontWeight: '800', lineHeight: 20, ...rtlText }}>{ring?.note}</Text> : null}
            <Pressable disabled={storeBusy || !online} onPress={() => setStoreAcceptOpen(true)} accessibilityRole="button" style={({ pressed }) => ({ minHeight: 50, borderRadius: 16, backgroundColor: storeLate ? color.primary : color.surface, borderWidth: storeLate ? 0 : 1.5, borderColor: color.border, alignItems: 'center', justifyContent: 'center', opacity: storeBusy || !online ? 0.55 : pressed ? 0.8 : 1 })}><Text style={{ color: storeLate ? color.background : color.text, fontSize: 15, fontWeight: '900' }}>اقبل الطلب عن المحل</Text></Pressable>
            <Pressable onPress={() => setPricingOpen(true)} accessibilityRole="button" hitSlop={6} style={{ alignSelf: 'center', minHeight: 34, justifyContent: 'center' }}><Text style={{ color: color.muted, fontSize: 13, fontWeight: '800', textDecorationLine: 'underline' }}>تعديل أجرة التوصيل</Text></Pressable>
          </View> : null}
          {storeInfo?.sentAt && (storeInfo.status === 'preparing' || storeInfo.status === 'ready') && !delivered && !cancelled ? alert(storeInfo.status === 'preparing' && prepPassed !== null && storeInfo.prep && prepPassed > storeInfo.prep ? 'warn' : 'ok', storeInfo.status === 'ready' ? `الطلب جاهز عند ${shopName}${storeInfo.price ? ` · ${syp(storeInfo.price)}` : ''}. ناطر السائق يستلمو.` : `${shopName} قبل الطلب${storeInfo.price ? `: ${syp(storeInfo.price)}` : ''}${storeInfo.prep ? ` · جاهز خلال ${storeInfo.prep} دقيقة` : ''}${storeInfo.byAdmin ? ' (قبلتو الإدارة عن المحل)' : ''}.${storeInfo.prep && prepPassed !== null ? `\n⏱ مضى ${prepPassed} د من ${storeInfo.prep} · ${prepPassed > storeInfo.prep ? `متأخر ${prepPassed - storeInfo.prep} د` : prepPassed === storeInfo.prep ? 'خلص الوقت' : `باقي ${storeInfo.prep - prepPassed} د`}` : ''}`) : null}
          {delivered ? alert('ok', 'تم تسليم الطلب') : null}
          {disputedNow ? <View style={[card, { padding: 14, gap: 6, borderColor: alertTone.warn.line }]}>
            <View style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ backgroundColor: alertTone.warn.bg, borderRadius: 10, paddingHorizontal: 9, minHeight: 24, justifyContent: 'center' }}><Text style={{ color: alertTone.warn.fg, fontSize: 12, fontWeight: '900' }}>بلاغ مفتوح</Text></View>
              {dispute ? <Text style={{ flex: 1, color: color.muted, fontSize: 12.5, ...rtlText }}>من {dispute.opened_by === userId ? 'الإدارة' : (dispute.opened_by === sheet.customer_id ? 'الزبون' : 'السائق') + ' ' + nameOf(dispute.opened_by)} · {timeAgo(dispute.created_at)}</Text> : null}
            </View>
            {dispute ? <>
              <Text style={{ color: color.text, fontSize: 15, fontWeight: '900', ...rtlText }}>{dispute.reason}</Text>
              {dispute.details ? <Text selectable style={{ color: color.muted, fontSize: 13.5, lineHeight: 22, ...rtlText }}>{dispute.details}</Text> : null}
              <Text style={{ color: color.muted, fontSize: 12.5, lineHeight: 19, ...rtlText }}>{delivered || cancelled ? 'إذا انحلّ الموضوع مع الزبون اضغط «تمت التسوية» واكتب شو صار. البلاغ بيتسكّر والطلب ومبالغو ما بيتغيروا.' : canConfirmDisputedDelivery ? 'اتصل بالزبون أول. إذا أكّد الاستلام اضغط «أكّد التسليم»، وإذا لا ألغِ مع السبب. وإذا انحلّ الموضوع والطلب مكمّل عادي اضغط «تمت التسوية».' : 'إذا انحلّ الموضوع اضغط «تمت التسوية» واكتب شو صار. تأكيد التسليم متاح بعد بدء التوصيل والتأكد من الزبون أنه استلم الطلب.'}</Text>
              <Pressable disabled={resolving || !online} onPress={() => { setSettleNote(''); setSettleOpen(true); }} accessibilityRole="button" accessibilityLabel="تمت التسوية" style={{ minHeight: 46, marginTop: 4, borderRadius: 13, backgroundColor: color.primary, alignItems: 'center', justifyContent: 'center', opacity: resolving || !online ? 0.55 : 1 }}><Text style={{ color: color.background, fontSize: 14.5, fontWeight: '900' }}>تمت التسوية</Text></Pressable>
              <Pressable disabled={resolving} onPress={keepDisputeOpen} accessibilityRole="button" style={{ minHeight: 42, marginTop: 4, borderRadius: 13, borderWidth: 1, borderColor: color.border, alignItems: 'center', justifyContent: 'center', opacity: resolving ? 0.55 : 1 }}><Text style={{ color: color.text, fontSize: 13.5, fontWeight: '800' }}>إبقاء البلاغ مفتوحاً بدون تغيير</Text></Pressable>
            </> : <Text style={{ color: color.muted, fontSize: 13, ...rtlText }}>عم نحمّل تفاصيل البلاغ…</Text>}
          </View> : null}
          {!delivered && !cancelled ? <View style={[card, { paddingHorizontal: 14, paddingVertical: 12, gap: 8 }]}>
            <View style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <Text style={{ color: color.text, fontSize: 14.5, fontWeight: '900', ...rtlText }}>وين وصل</Text>
              {hasCountdown(sheet.status, sheet.accepted_at) ? <DeliveryCountdownChip acceptedAt={sheet.accepted_at} status={sheet.status} audience="admin" /> : <Text style={{ color: color.muted, fontSize: 12.5, ...rtlText }}>{adminStages[Math.min(step, 4)]}</Text>}
            </View>
            <View style={{ direction: 'rtl', flexDirection: 'row', gap: 4 }}>{adminStages.map((label, index) => <View key={label} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: index < step ? color.primary : index === step ? (light ? '#9CB08F' : '#5E7A3A') : color.raised }} />)}</View>
            <View style={{ direction: 'rtl', flexDirection: 'row' }}>{adminStages.map((label, index) => <Text key={label} style={{ flex: 1, color: index <= step ? color.text : color.muted, fontSize: 10.5, fontWeight: index === step ? '900' : '500', textAlign: 'center' }}>{label}</Text>)}</View>
            {sheet.status === 'searching' && noResponse(sheet) ? alert('warn', 'ما حدا من السائقين رد. أعد الإرسال للكل أو أسنده لسائق محدد.') : null}
            {sheet.status === 'searching' ? liveOffers(sheet.id).map((offer) => <Text key={offer.driver_id} style={{ color: alertTone.warn.fg, fontSize: 13, fontWeight: '800', ...rtlText }}>بانتظار رد {nameOf(offer.driver_id)}</Text>) : null}
            {sheet.status === 'searching' ? (declines[sheet.id] ?? []).map((id) => <Text key={id} style={{ color: alertTone.bad.fg, fontSize: 13, fontWeight: '800', ...rtlText }}>{nameOf(id)} اعتذر</Text>) : null}
          </View> : null}
          {sec('الأطراف', canArchive ? (
            <Pressable onPress={() => void toggleArchive()} disabled={archiving || !online || busy}
              accessibilityRole="button" hitSlop={5} style={({ pressed }) => ({
                flexDirection: 'row', direction: 'rtl', alignItems: 'center', gap: 6, minHeight: 34,
                paddingHorizontal: 10, borderRadius: 12, backgroundColor: color.raised,
                opacity: archiving || !online || busy || pressed ? 0.55 : 1,
              })}>
              <SymbolView name={sheet.archived ? { ios: 'arrow.uturn.backward', android: 'unarchive', web: 'unarchive' } : { ios: 'archivebox', android: 'archive', web: 'archive' }} size={17} tintColor={color.primary} />
              <Text style={{ color: color.primary, fontSize: 13, fontWeight: '800', ...rtlText }}>{sheet.archived ? 'استعادة من الأرشيف' : 'أرشفة الطلب'}</Text>
            </Pressable>
          ) : null)}
          <View style={card}>
            {party({ ios: 'person.crop.circle.fill', android: 'person', web: 'person' }, 'الزبون', customerTitle(sheet), <>
              {addressLine ? subLine(addressLine) : null}
              {addressMore ? subLine(addressMore) : null}
              {address?.contact_phone ? subLine(ltrPhone(address.contact_phone), true) : null}
            </>, address?.contact_phone ? callButton('اتصال بالزبون', () => dial(address.contact_phone!)) : null, true)}
            {party({ ios: 'storefront', android: 'storefront', web: 'storefront' }, 'الشراء من', sheetStoreId ? storeNames[sheetStoreId] ?? 'المحل' : 'أقرب محل للسائق', sheetStoreId ? <>
              {storeAreas[sheetStoreId] ? subLine(storeAreas[sheetStoreId]) : null}
              {!storePhone ? subLine('ما في رقم لهالمحل. أضفه من المتاجر ليقدر السائق يتصل.') : null}
              {storeStatusText ? subLine(storeStatusText, false, storeInfo?.status === 'rejected' ? alertTone.bad.fg : undefined) : null}
            </> : subLine('طلب عادي، السائق بيختار المحل'), sheetStoreId && storePhone ? callButton('اتصل بالمحل', () => callStore(sheet)) : null)}
            {party({ ios: 'scooter', android: 'two_wheeler', web: 'two_wheeler' }, 'السائق', sheet.driver_id ? nameOf(sheet.driver_id) : 'لسا ما في سائق', sheet.driver_id ? subLine(driverPhone ? ltrPhone(driverPhone) : 'ما في رقم مسجّل', !!driverPhone) : null, driverPhone ? callButton('اتصال بالسائق', () => dial(driverPhone)) : null)}
            {sheet.driver_id && ['accepted', 'assigned', 'shopping', 'awaiting_approval', 'purchased', 'delivering'].includes(sheet.status) ? <View style={{ paddingHorizontal: 14, paddingBottom: 12 }}><Pressable disabled={!online} onPress={() => { setTransferTo(''); setTransferOpen(true); }} accessibilityRole="button" accessibilityLabel="تحويل الطلب لسائق تاني" style={{ minHeight: 44, borderRadius: 13, borderWidth: 1, borderColor: color.border, backgroundColor: color.raised, alignItems: 'center', justifyContent: 'center', opacity: online ? 1 : 0.55 }}><Text style={{ color: color.text, fontSize: 13.5, fontWeight: '800' }}>تحويل الطلب لسائق تاني</Text></Pressable>{dispute || !stepKind ? null : <View style={{ marginTop: 10, gap: 6 }}><Text style={{ color: color.muted, fontSize: 12.5, textAlign: 'right', writingDirection: 'rtl' }}>السائق معلّق أو بلا نت؟ كمّل الخطوة الجاية عنو:</Text><Pressable disabled={!online || completing} onPress={() => void pressStep()} accessibilityRole="button" accessibilityLabel={`كمّل عن السائق: ${stepLabel}`} style={{ minHeight: 46, borderRadius: 13, backgroundColor: color.primary, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, opacity: !online || completing ? 0.55 : 1 }}>{completing && !completeOpen ? <ActivityIndicator size="small" color={color.background} /> : null}<Text style={{ color: color.background, fontSize: 14.5, fontWeight: '900' }}>{stepLabel}</Text></Pressable></View>}</View> : null}
          </View>
          {sec('الطلب')}
          <View style={[card, { paddingHorizontal: 14, paddingVertical: 12, gap: 10 }]}>
            <OrderItemRows body={body}><Text selectable style={{ color: color.text, fontSize: 15, fontWeight: '700', lineHeight: 25, ...rtlText }}>{body}</Text></OrderItemRows>
            <AdminImageStrip orderId={sheet.id} />
          </View>
          {feeAmount !== null || purchase !== null ? <>
            {sec('الحساب')}
            <View style={[card, { paddingHorizontal: 14, paddingVertical: 4 }]}>
              {purchase !== null ? moneyRow('المشتريات', syp(purchase), false, true) : null}
              {feeAmount !== null ? moneyRow('أجرة التوصيل', syp(feeAmount), false, purchase === null) : null}
              {pricedBy ? <Text style={{ color: color.muted, fontSize: 12.5, fontWeight: '800', paddingBottom: 8, ...rtlText }}>سعّرها: {nameOf(pricedBy)}</Text> : null}
              {discount > 0 ? moneyRow(sheetWelcome || isFreeDelivery(sheet.delivery_fee_minor, discount) ? 'هدية لَبّيك: توصيل ببلاش' : 'خصم على التوصيل', `− ${syp(discount)}`) : null}
              {purchase !== null ? moneyRow('المطلوب من الزبون', syp(purchase + (feeAmount ?? 0) - discount), true) : null}
              {delivered && cashCollected[sheet.id] != null ? moneyRow('استلم السائق', syp(cashCollected[sheet.id] as number)) : null}
            </View>
          </> : null}
          {sec('سجل الطلب', timeline && timeline.length > 3 ? <Pressable onPress={() => setTimelineOpen((value) => !value)} accessibilityRole="button" accessibilityState={{ expanded: timelineOpen }} hitSlop={6} style={{ minHeight: 36, paddingHorizontal: 10, justifyContent: 'center' }}><Text style={{ color: light ? '#365600' : color.primary, fontSize: 13, fontWeight: '900' }}>{timelineOpen ? 'آخر 3 بس' : `عرض الكل (${timeline.length})`}</Text></Pressable> : null)}
          <View style={[card, { paddingHorizontal: 14, paddingVertical: 4 }]}>
            {timeline === null ? <View style={{ paddingVertical: 10, gap: 8 }}><SkeletonBlock width="70%" height={14} /><SkeletonBlock width="55%" height={14} /></View> : timeline.length ? (timelineOpen ? timeline : timeline.slice(0, 3)).map((event, index) => eventLine(event, index === 0)) : <Text style={{ color: color.muted, fontSize: 13, paddingVertical: 10, ...rtlText }}>ما في أحداث مسجّلة.</Text>}
          </View>
          {canCancel ? <>
            {sec('إجراءات أخرى')}
            <View style={card}>
              {canReview ? otherRow(openingAdminReview ? 'عم نفتح المتابعة…' : 'فتح متابعة إدارية', 'إذا تأخر السائق بعد الشراء وما عاد يرد: يوقف الطلب مؤقتاً بدون ما يلغيه أو يمسح المبالغ', alertTone.warn.fg, { ios: 'flag', android: 'flag', web: 'flag' }, () => void openAdminReview(), openingAdminReview || !online, true) : null}
              {otherRow('إلغاء الطلب', 'لازم تكتب السبب، وبيوصل للزبون', alertTone.bad.fg, { ios: 'exclamationmark.triangle.fill', android: 'warning', web: 'warning' }, () => setCancelOpen(true), cancelling || !online, !canReview)}
            </View>
          </> : null}
          {storeAcceptOpen && atStore ? <AcceptForStoreSheet theme={light ? 'light' : 'dark'} shopName={shopName} requestText={body} busy={storeBusy} onClose={() => setStoreAcceptOpen(false)} onAccept={(prep, price) => void acceptForStore(prep, price)} /> : null}
          <CancelReasonSheet quickReasons={['الزبون طلب الإلغاء', 'ما في سائق', 'المحل سكّر']} target={cancelOpen ? { id: sheet.id, label: `#${sheet.id.slice(0, 6)} · ${orderTextInPounds(sheet.request_text)}` } : null} busy={cancelling} warning={sheet.purchase_amount_minor !== null || ['purchased', 'delivering', 'disputed'].includes(sheet.status) ? 'السائق اشترى. المبالغ بتضل للمراجعة اليدوية وما بتنسجل كتسليم.' : undefined} onClose={() => setCancelOpen(false)} onConfirm={(reason) => void cancelOrder(reason)} />
          <Modal visible={completeOpen && !!sheet} transparent statusBarTranslucent navigationBarTranslucent animationType="slide" onRequestClose={() => { if (!completing) setCompleteOpen(false); }}>
            <KeyboardAvoidingView style={{ flex: 1, justifyContent: 'flex-end' }} behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}>
              <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' }} onPress={() => { if (!completing) setCompleteOpen(false); }} accessibilityRole="button" accessibilityLabel="إغلاق" />
              <View style={{ backgroundColor: color.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, borderTopWidth: 1, borderColor: color.border, maxHeight: '86%', paddingBottom: 18 + insets.bottom }}>
                <View style={{ alignSelf: 'center', width: 42, height: 4, borderRadius: 2, backgroundColor: color.border, marginTop: 10 }} />
                <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 10 }}>
                  <Text style={{ color: color.text, fontSize: 18, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl' }}>{stepKind === 'deliver' ? 'تم التسليم عن السائق' : stepKind === 'collect' ? 'استلام الطلب من المحل عن السائق' : 'تم الشراء عن السائق'}</Text>
                  <Text style={{ color: color.text, fontSize: 13, fontWeight: '800', textAlign: 'right', writingDirection: 'rtl' }}>{stepKind === 'deliver' ? 'المبلغ اللي استلمو السائق من الزبون (بالليرة الجديدة)' : stepKind === 'collect' ? 'المبلغ اللي دفعو السائق للمحل (بالليرة الجديدة)' : 'ثمن المشتريات اللي دفعو السائق (بالليرة الجديدة)'}</Text>
                  <TextInput value={completePurchase} onChangeText={(value) => setCompletePurchase(amountFieldText(value))} keyboardType="number-pad" placeholder={stepKind === 'deliver' ? 'المشتريات + أجرة التوصيل' : 'قديش دفع عند المحل'} placeholderTextColor={color.muted} style={{ minHeight: 50, borderRadius: 12, borderWidth: 1, borderColor: color.border, backgroundColor: color.raised, color: color.text, paddingHorizontal: 12, fontSize: 16, textAlign: 'right', writingDirection: 'rtl' }} accessibilityLabel={stepKind === 'deliver' ? 'المبلغ المستلم من الزبون' : 'ثمن المشتريات'} />
                  <MoneyFieldHint text={completePurchase} color={color.muted} />
                  {stepKind === 'deliver' ? <Text style={{ color: color.muted, fontSize: 12.5, textAlign: 'right', writingDirection: 'rtl' }}>المشتريات {sheet?.purchase_amount_minor != null ? poundsText(sheet.purchase_amount_minor) : '—'} + أجرة التوصيل {poundsText(stepFee)} ل.س</Text> : null}
                  {stepKind === 'deliver' ? <TextInput value={completeNote} onChangeText={(value) => setCompleteNote(value.slice(0, 300))} placeholder="ملاحظة (اختياري)" placeholderTextColor={color.muted} style={{ minHeight: 50, borderRadius: 12, borderWidth: 1, borderColor: color.border, backgroundColor: color.raised, color: color.text, paddingHorizontal: 12, fontSize: 16, textAlign: 'right', writingDirection: 'rtl' }} accessibilityLabel="ملاحظة التسليم" /> : null}
                  <Pressable disabled={completing || !online || completePurchase === ''} onPress={() => void submitStepAmount()} accessibilityRole="button" style={{ minHeight: 52, borderRadius: 16, backgroundColor: color.primary, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, opacity: completing || !online || completePurchase === '' ? 0.5 : 1 }}>{completing ? <ActivityIndicator size="small" color={color.background} /> : null}<Text style={{ color: color.background, fontSize: 16, fontWeight: '900' }}>{completing ? 'لحظة…' : stepKind === 'deliver' ? 'سجّل التسليم' : stepKind === 'collect' ? 'سجّل الاستلام' : 'سجّل الشراء'}</Text></Pressable>
                </ScrollView>
              </View>
            </KeyboardAvoidingView>
          </Modal>
          <Modal visible={deliveryConfirmOpen && !!sheet && !!dispute} transparent statusBarTranslucent navigationBarTranslucent animationType="slide" onRequestClose={() => { if (!resolving) setDeliveryConfirmOpen(false); }}>
            <KeyboardAvoidingView style={{ flex: 1, justifyContent: 'flex-end' }} behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}>
              <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' }} onPress={() => { if (!resolving) setDeliveryConfirmOpen(false); }} accessibilityRole="button" accessibilityLabel="إغلاق" />
              <View style={{ backgroundColor: color.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, borderTopWidth: 1, borderColor: color.border, maxHeight: '86%', paddingBottom: 18 + insets.bottom }}>
                <View style={{ alignSelf: 'center', width: 42, height: 4, borderRadius: 2, backgroundColor: color.border, marginTop: 10 }} />
                <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 10 }}>
                  <Text style={{ color: color.text, fontSize: 18, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl' }}>تأكيد التسليم والتسوية</Text>
                  <Text style={{ color: color.muted, fontSize: 13, lineHeight: 21, textAlign: 'right', writingDirection: 'rtl' }}>استخدم هذا الإجراء فقط بعد أن يؤكد العميل استلام الطلب. سيُغلق البلاغ ويُسجل المبلغ.</Text>
                  <Text style={{ color: color.text, fontSize: 13, fontWeight: '800', textAlign: 'right', writingDirection: 'rtl' }}>المبلغ الذي استلمه السائق من العميل (بالليرة الجديدة)</Text>
                  <TextInput value={deliveryCashAmount} onChangeText={(value) => setDeliveryCashAmount(amountFieldText(value))} keyboardType="number-pad" placeholder="المبلغ المستلم" placeholderTextColor={color.muted} style={{ minHeight: 50, borderRadius: 12, borderWidth: 1, borderColor: color.border, backgroundColor: color.raised, color: color.text, paddingHorizontal: 12, fontSize: 16, textAlign: 'right', writingDirection: 'rtl' }} accessibilityLabel="المبلغ المستلم من العميل" />
                  <MoneyFieldHint text={deliveryCashAmount} color={color.muted} />
                  <Text style={{ color: color.text, fontSize: 13, fontWeight: '800', textAlign: 'right', writingDirection: 'rtl' }}>كيف تأكدت من استلام العميل؟</Text>
                  <TextInput value={deliveryVerificationNote} onChangeText={setDeliveryVerificationNote} multiline maxLength={2000} textAlign="right" textAlignVertical="top" placeholder="مثال: اتصلت بالعميل وأكد استلام كامل الطلب" placeholderTextColor={color.muted} style={{ minHeight: 76, borderRadius: 12, borderWidth: 1, borderColor: color.border, backgroundColor: color.raised, color: color.text, padding: 10, fontSize: 14, lineHeight: 22, writingDirection: 'rtl' }} accessibilityLabel="ملاحظة التحقق من التسليم" />
                  <Pressable disabled={resolving || !online} onPress={() => void confirmDisputedDelivery()} accessibilityRole="button" style={{ minHeight: 50, borderRadius: 12, backgroundColor: '#B7FF30', alignItems: 'center', justifyContent: 'center', opacity: resolving || !online ? 0.55 : 1 }}><Text style={{ color: '#0B1411', fontSize: 14, fontWeight: '900' }}>{resolving ? 'عم نسجل التسليم والتسوية…' : 'تأكيد التسليم وإقفال البلاغ'}</Text></Pressable>
                </ScrollView>
              </View>
            </KeyboardAvoidingView>
          </Modal>
          <Modal visible={transferOpen && !!sheet.driver_id} transparent statusBarTranslucent navigationBarTranslucent animationType="slide" onRequestClose={() => { if (!transferring) setTransferOpen(false); }}>
            <View style={{ flex: 1, justifyContent: 'flex-end' }}>
              <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' }} onPress={() => { if (!transferring) setTransferOpen(false); }} accessibilityRole="button" accessibilityLabel="إغلاق" />
              <View style={{ backgroundColor: color.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, borderTopWidth: 1, borderColor: color.border, maxHeight: '86%', paddingBottom: 18 + insets.bottom }}>
                <View style={{ alignSelf: 'center', width: 42, height: 4, borderRadius: 2, backgroundColor: color.border, marginTop: 10 }} />
                <ScrollView contentContainerStyle={{ padding: 16, gap: 10 }}>
                  <Text style={{ color: color.text, fontSize: 18, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl' }}>تحويل الطلب لسائق تاني</Text>
                  <Text style={{ color: color.muted, fontSize: 13, lineHeight: 21, textAlign: 'right', writingDirection: 'rtl' }}>الطلب هلق مع {sheet.driver_id ? nameOf(sheet.driver_id) : ''} ({adminShortStatus[sheet.status] ?? statusLabel(sheet)}). بينتقل فوراً للسائق يلي بتختارو بنفس المرحلة، وبينحسب للي بيوصّلو.</Text>
                  {sheet.purchase_amount_minor !== null ? <View style={{ borderRadius: 12, borderWidth: 1, borderColor: alertTone.warn.line, backgroundColor: alertTone.warn.bg, padding: 10 }}><Text style={{ color: alertTone.warn.fg, fontSize: 13, fontWeight: '800', lineHeight: 21, textAlign: 'right', writingDirection: 'rtl' }}>{sheet.driver_id ? nameOf(sheet.driver_id) : 'السائق'} دفع {poundsText(sheet.purchase_amount_minor)} ل.س حق الأغراض. السائق الجديد لازم يعطيه ياهن باليد وقت يستلم الأغراض منو. التطبيق ما بينقل مصاري بيناتهن.</Text></View> : null}
                  <Text style={{ color: color.text, fontSize: 13, fontWeight: '800', textAlign: 'right', writingDirection: 'rtl' }}>لمين نحوّلو؟</Text>
                  {drivers.some((driver) => driver.user_id !== sheet.driver_id) ? <View style={{ gap: 6 }}>{drivers.filter((driver) => driver.user_id !== sheet.driver_id).map((driver) => { const on = transferTo === driver.user_id; return <Pressable key={driver.user_id} onPress={() => setTransferTo(driver.user_id)} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={nameOf(driver.user_id)} style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 46, paddingHorizontal: 11, borderRadius: 12, borderWidth: 1, borderColor: on ? color.primary : color.border, backgroundColor: on ? color.raised : color.surface }}><View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: on ? color.primary : color.border, alignItems: 'center', justifyContent: 'center' }}>{on ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color.primary }} /> : null}</View><View style={{ flex: 1, alignItems: 'flex-start' }}><Text style={{ color: color.text, fontSize: 14, fontWeight: '900' }}>{nameOf(driver.user_id)}</Text><Text style={{ color: color.muted, fontSize: 12 }}>{driver.vehicle_description || 'بدون وصف'} · متصل</Text></View></Pressable>; })}</View> : <Text style={{ color: alertTone.warn.fg, fontSize: 13, lineHeight: 21, textAlign: 'right', writingDirection: 'rtl' }}>ما في سائق تاني متصل هلق. خلّي السائق يلي بدك ياه يشغّل «متصل» وارجع جرّب.</Text>}
                  <Pressable disabled={!transferTo || transferring || !online} onPress={() => void transferOrder()} accessibilityRole="button" accessibilityLabel="تأكيد تحويل الطلب" style={{ minHeight: 50, borderRadius: 12, backgroundColor: '#B7FF30', alignItems: 'center', justifyContent: 'center', opacity: !transferTo || transferring || !online ? 0.55 : 1 }}><Text style={{ color: '#0B1411', fontSize: 14, fontWeight: '900' }}>{transferring ? 'عم نحوّل الطلب…' : transferTo ? `حوّل لـ${nameOf(transferTo)}` : 'اختار سائق'}</Text></Pressable>
                </ScrollView>
              </View>
            </View>
          </Modal>
          <Modal visible={settleOpen && !!sheet && !!dispute} transparent statusBarTranslucent navigationBarTranslucent animationType="slide" onRequestClose={() => { if (!resolving) setSettleOpen(false); }}>
            <KeyboardAvoidingView style={{ flex: 1, justifyContent: 'flex-end' }} behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}>
              <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' }} onPress={() => { if (!resolving) setSettleOpen(false); }} accessibilityRole="button" accessibilityLabel="إغلاق" />
              <View style={{ backgroundColor: color.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, borderTopWidth: 1, borderColor: color.border, maxHeight: '86%', paddingBottom: 18 + insets.bottom }}>
                <View style={{ alignSelf: 'center', width: 42, height: 4, borderRadius: 2, backgroundColor: color.border, marginTop: 10 }} />
                <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 10 }}>
                  <Text style={{ color: color.text, fontSize: 18, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl' }}>تمت التسوية</Text>
                  <Text style={{ color: color.muted, fontSize: 13, lineHeight: 21, textAlign: 'right', writingDirection: 'rtl' }}>البلاغ بيتسكّر وملاحظتك بتنحفظ بسجل الطلب. حالة الطلب ومبالغو ما بيتغيروا.</Text>
                  <Text style={{ color: color.text, fontSize: 13, fontWeight: '800', textAlign: 'right', writingDirection: 'rtl' }}>شو صار وكيف انحلّ الموضوع؟</Text>
                  <TextInput value={settleNote} onChangeText={setSettleNote} multiline maxLength={2000} textAlign="right" textAlignVertical="top" placeholder="مثال: حكينا مع الزبون واعتذرنا منو وانحلّ الموضوع" placeholderTextColor={color.muted} style={{ minHeight: 90, borderRadius: 12, borderWidth: 1, borderColor: color.border, backgroundColor: color.raised, color: color.text, padding: 10, fontSize: 14, lineHeight: 22, writingDirection: 'rtl' }} accessibilityLabel="ملاحظة التسوية" />
                  <Pressable disabled={resolving || !online} onPress={() => void settleDispute()} accessibilityRole="button" accessibilityLabel="تأكيد التسوية وإقفال البلاغ" style={{ minHeight: 50, borderRadius: 12, backgroundColor: '#B7FF30', alignItems: 'center', justifyContent: 'center', opacity: resolving || !online ? 0.55 : 1 }}><Text style={{ color: '#0B1411', fontSize: 14, fontWeight: '900' }}>{resolving ? 'عم نسكّر البلاغ…' : 'تأكيد التسوية وإقفال البلاغ'}</Text></Pressable>
                </ScrollView>
              </View>
            </KeyboardAvoidingView>
          </Modal>
          <Modal visible={actionable && pricingOpen} transparent statusBarTranslucent navigationBarTranslucent animationType="slide" onRequestClose={() => setPricingOpen(false)}>
          <KeyboardAvoidingView style={{ flex: 1, justifyContent: 'flex-end' }} behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}>
          <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' }} onPress={() => setPricingOpen(false)} accessibilityRole="button" accessibilityLabel="إغلاق" />
          <View style={{ backgroundColor: color.surface, borderTopLeftRadius: 26, borderTopRightRadius: 26, borderTopWidth: 1, borderColor: color.border, maxHeight: '88%' }}>
          <View style={{ alignSelf: 'center', width: 42, height: 4, borderRadius: 2, backgroundColor: color.border, marginTop: 10 }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 6 }}><View style={{ flex: 1, alignItems: 'flex-start' }}><Text style={{ color: color.text, fontSize: 19, fontWeight: '900' }}>سعّر وأرسل</Text><Text numberOfLines={1} style={{ color: color.muted, fontSize: 13 }}>طلب #{sheet.id.slice(0, 6)} · {customerTitle(sheet)}{addressLine ? ` · ${addressLine.split(' · ')[0]}` : ''}</Text></View><Pressable onPress={() => setPricingOpen(false)} accessibilityRole="button" accessibilityLabel="إغلاق" style={{ width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: color.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: color.text, fontSize: 18 }}>✕</Text></Pressable></View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 10 }}>
            {shopFace ? <>
              <Text style={{ color: color.text, fontSize: 15.5, fontWeight: '900', textAlign: 'left' }}>اختار المحل</Text>
              <TextInput value={shopQuery} onChangeText={setShopQuery} placeholder="ابحث باسم المحل" placeholderTextColor={color.muted} accessibilityLabel="ابحث باسم المحل" style={{ minHeight: 48, borderRadius: 13, borderWidth: 1, borderColor: color.border, backgroundColor: color.raised, color: color.text, fontSize: 15, paddingHorizontal: 13, textAlign: 'right', writingDirection: 'rtl' }} />
              {shopChoices === 'loading' || shopChoices === null ? <ActivityIndicator color={color.primary} style={{ marginVertical: 18 }} />
                : shopChoices === 'missing' ? alert('warn', 'تحويل الطلب لمحل بدو تحديث لقاعدة البيانات أول (admin_sends_order_to_store).')
                : shopChoices === 'failed' ? <View style={{ gap: 8 }}>{alert('bad', 'ما قدرنا نجيب المحلات. تأكد من الاتصال.')}<Pressable onPress={() => { setShopChoices(null); void loadShopChoices(); }} accessibilityRole="button" style={{ minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: color.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: color.text, fontSize: 14, fontWeight: '800' }}>جرّب مرة تانية</Text></Pressable></View>
                : (() => {
                  const query = shopQuery.trim();
                  const refusedBy = storeRefused ? sheetShop?.storeId : null;
                  const list = shopChoices.filter((shop) => !query || shop.name.includes(query) || shop.area.includes(query));
                  if (!list.length) return <Text style={{ color: color.muted, fontSize: 13.5, textAlign: 'left', paddingVertical: 10 }}>{shopChoices.length ? 'ما في محل بهالاسم.' : 'ما في محلات ظاهرة هلق.'}</Text>;
                  return <View style={{ gap: 7 }}>{list.map((shop) => {
                    const refused = shop.id === refusedBy; const usable = shop.open && !refused; const on = shop.id === destStoreId;
                    return <Pressable key={shop.id} disabled={!usable} onPress={() => { setDestStoreId(shop.id); setShopFace(false); }} accessibilityRole="button" accessibilityLabel={`اختار ${shop.name}`} accessibilityState={{ disabled: !usable, selected: on }} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 60, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 13, borderWidth: 1, borderColor: on ? color.primary : color.border, backgroundColor: on ? color.raised : color.surface, opacity: !usable ? 0.5 : pressed ? 0.8 : 1 })}>
                      <View style={{ flex: 1, minWidth: 0, alignItems: 'flex-start' }}><Text numberOfLines={1} style={{ color: color.text, fontSize: 15, fontWeight: '900' }}>{shop.name}</Text><Text numberOfLines={1} style={{ color: color.muted, fontSize: 12.5 }}>{refused ? 'رفض هالطلب' : shop.owner_answers ? 'صاحبو بيستقبل الطلبات' : 'بيروح للسائقين دغري'}{shop.area ? ` · ${shop.area}` : ''}</Text></View>
                      <View style={{ paddingHorizontal: 10, minHeight: 26, borderRadius: 9, justifyContent: 'center', backgroundColor: shop.open ? adminTone.ok.bg : adminTone.bad.bg }}><Text style={{ color: shop.open ? adminTone.ok.fg : adminTone.bad.fg, fontSize: 12, fontWeight: '900' }}>{shop.open ? 'مفتوح' : 'مسكّر'}</Text></View>
                    </Pressable>; })}</View>;
                })()}
              <Pressable onPress={() => setShopFace(false)} accessibilityRole="button" style={{ minHeight: 46, borderRadius: 13, borderWidth: 1, borderColor: color.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: color.text, fontSize: 14.5, fontWeight: '800' }}>رجوع</Text></Pressable>
            </> : <>
            {canPickShop ? <>
              <Text style={{ color: color.muted, fontSize: 12.5, fontWeight: '800', textAlign: 'left' }}>{storeRefused ? 'ابعتو لمحل تاني' : 'وين يروح الطلب؟'}</Text>
              {storeRefused ? null : <View style={{ flexDirection: 'row', gap: 7 }}>
                <Pressable onPress={() => setDest('plain')} accessibilityRole="radio" accessibilityState={{ selected: dest === 'plain' }} style={segment(dest === 'plain')}><Text style={{ color: dest === 'plain' ? color.background : color.text, fontSize: 13.5, fontWeight: '800' }}>طلب عادي</Text></Pressable>
                <Pressable onPress={() => { setDest('shop'); if (!destStoreId) openShopFace(); }} accessibilityRole="radio" accessibilityState={{ selected: dest === 'shop' }} style={segment(dest === 'shop')}><Text style={{ color: dest === 'shop' ? color.background : color.text, fontSize: 13.5, fontWeight: '800' }}>من محل معيّن</Text></Pressable>
              </View>}
              {viaShop ? <Pressable onPress={openShopFace} accessibilityRole="button" accessibilityLabel={pickedShop ? `المحل: ${pickedShop.name}، تغيير` : 'اختار المحل'} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 52, paddingHorizontal: 13, borderRadius: 13, borderWidth: 1, borderColor: pickedShop ? color.primary : color.border, backgroundColor: color.raised, opacity: pressed ? 0.8 : 1 })}>
                <Text numberOfLines={1} style={{ flex: 1, color: pickedShop ? color.text : color.muted, fontSize: 15, fontWeight: '900', textAlign: 'left' }}>{pickedShop ? `🏪 ${pickedShop.name}` : 'اختار المحل'}</Text>
                <Text style={{ color: color.muted, fontSize: 13, fontWeight: '800' }}>{pickedShop ? 'تغيير' : 'اختيار'}</Text>
              </Pressable> : null}
              {viaShop && pickedShop ? <>
                <Text style={{ color: color.muted, fontSize: 12.5, fontWeight: '800', textAlign: 'left' }}>نص الطلب للمحل · فيك تعدّلو</Text>
                <TextInput value={destText} onChangeText={(value) => setDestText(value.slice(0, 4000))} multiline maxLength={4000} placeholder="شو لازم المحل يجهّز" placeholderTextColor={color.muted} accessibilityLabel="نص الطلب للمحل" style={{ minHeight: 64, maxHeight: 150, borderRadius: 13, borderWidth: 1, borderColor: color.border, backgroundColor: color.raised, color: color.text, fontSize: 15, lineHeight: 23, paddingHorizontal: 13, paddingVertical: 10, textAlign: 'right', writingDirection: 'rtl', textAlignVertical: 'top' }} />
                {destText.trim() !== orderTextInPounds(sheet.request_text).trim() ? <Text style={{ color: color.muted, fontSize: 12, lineHeight: 19, textAlign: 'left' }}>عدّلت النص: المحل والسائق والزبون رح يشوفو النص الجديد.</Text> : null}
              </> : null}
              <View style={{ height: 1, backgroundColor: color.border, marginVertical: 2 }} />
            </> : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <Text style={{ color: color.muted, fontSize: 12.5, fontWeight: '800', textAlign: 'left' }}>أجرة التوصيل</Text>
              {offerFee !== null ? <Pressable onPress={() => setFee(poundsField(offerFee))} accessibilityRole="button" accessibilityLabel={`عرض الوقت: التوصيل بـ ${poundsText(offerFee)} ليرة. اكبس لتحط السعر`} style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: color.raised, borderWidth: 1, borderColor: color.primary }}><Text style={{ color: color.primary, fontSize: 12, fontWeight: '900' }}>🛵 عرض الوقت · {poundsText(offerFee)} ل.س</Text></Pressable> : null}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: color.border, backgroundColor: color.raised, borderRadius: 13, paddingHorizontal: 8 }}>
              <Pressable onPress={() => setFee(poundsField(Math.min(100000000, (minorFromField(fee) ?? 0) + 1000)))} accessibilityRole="button" accessibilityLabel="زِد عشر ليرات" style={{ width: 44, height: 44, borderRadius: 12, borderWidth: 1, borderColor: color.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: color.text, fontSize: 22, fontWeight: '900' }}>+</Text></Pressable>
              <TextInput value={fee} onChangeText={(value) => setFee(amountFieldText(value))} keyboardType="number-pad" placeholder="مثال: 150" placeholderTextColor={color.muted} style={{ flex: 1, minWidth: 0, width: '100%', minHeight: 50, color: color.primary, fontSize: 20, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl' }} accessibilityLabel="أجرة التوصيل" />
              <Text style={{ color: color.muted, fontSize: 13, fontWeight: '700' }}>ل.س</Text>
              <Pressable onPress={() => setFee(poundsField(Math.max(0, (minorFromField(fee) ?? 0) - 1000)))} accessibilityRole="button" accessibilityLabel="نقّص عشر ليرات" style={{ width: 44, height: 44, borderRadius: 12, borderWidth: 1, borderColor: color.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: color.text, fontSize: 22, fontWeight: '900' }}>−</Text></Pressable>
            </View>
            <MoneyFieldHint text={fee} color={color.muted} align="center" />
            <View style={{ flexDirection: 'row', gap: 6 }}>{[10000, 15000, 20000, 25000].map((amount) => <Pressable key={amount} onPress={() => setFee(poundsField(amount))} accessibilityRole="button" style={{ flex: 1, minHeight: 38, borderRadius: 10, borderWidth: 1, borderColor: fee === poundsField(amount) ? color.primary : color.border, backgroundColor: fee === poundsField(amount) ? color.raised : color.surface, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: fee === poundsField(amount) ? color.primary : color.muted, fontSize: 12.5, fontWeight: '800' }}>{poundsText(amount)}</Text></Pressable>)}</View>
            <View style={{ height: 1, backgroundColor: color.border, marginVertical: 2 }} />
            {toStore ? alert('warn', `صاحب ${shopName} بيقبل الطلبات: بعد التسعير بيروح الطلب لصاحب المحل ليقبلو أو يرفضو، وبس يقبل بيروح للسائق يلي بتختارو هون.`) : null}
            {viaShop && pickedShop ? alert('warn', pickedShop.owner_answers ? `صاحب ${pickedShop.name} بيقبل الطلبات: الطلب بيروح لعندو أول وبيرن جوالو، وبس يقبل ويحط السعر بيروح للسائق يلي بتختارو هون.` : `صاحب ${pickedShop.name} ما بيستقبل طلبات: الطلب بيروح للسائقين دغري كطلب من هالمحل.`) : null}
            <Text style={{ color: color.muted, fontSize: 12.5, fontWeight: '800', textAlign: 'left' }}>لمين نبعتو؟</Text>
            <View style={{ flexDirection: 'row', gap: 7 }}>
              <Pressable onPress={() => setMode('all')} accessibilityRole="radio" accessibilityState={{ selected: mode === 'all' }} style={segment(mode === 'all')}><Text style={{ color: mode === 'all' ? color.background : color.text, fontSize: 13.5, fontWeight: '800' }}>كل المتاحين · {drivers.length}</Text></Pressable>
              <Pressable onPress={() => setMode('driver')} accessibilityRole="radio" accessibilityState={{ selected: mode === 'driver' }} style={segment(mode === 'driver')}><Text style={{ color: mode === 'driver' ? color.background : color.text, fontSize: 13.5, fontWeight: '800' }}>سائق محدد</Text></Pressable>
            </View>
            {mode === 'driver' && (drivers.length ? <View style={{ gap: 6 }}>{drivers.map((driver) => { const on = driverId === driver.user_id; return <Pressable key={driver.user_id} onPress={() => setDriverId(driver.user_id)} accessibilityRole="radio" accessibilityState={{ selected: on }} style={{ flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 46, paddingHorizontal: 11, borderRadius: 12, borderWidth: 1, borderColor: on ? color.primary : color.border, backgroundColor: on ? color.raised : color.surface }}><View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: on ? color.primary : color.border, alignItems: 'center', justifyContent: 'center' }}>{on ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color.primary }} /> : null}</View><View style={{ flex: 1, alignItems: 'flex-start' }}><Text style={{ color: color.text, fontSize: 14, fontWeight: '900' }}>{nameOf(driver.user_id)}</Text><Text style={{ color: color.muted, fontSize: 12 }}>{driver.vehicle_description || 'بدون وصف'} · متصل</Text></View></Pressable>; })}</View> : <Text style={{ color: '#F0CC83', fontSize: 13, textAlign: 'left' }}>ما في سائق متاح حالياً. فيك ترسل للجميع لما يتوفر سائق.</Text>)}
          <Text style={{ color: color.muted, fontSize: 12.5, lineHeight: 20, textAlign: 'left' }}>{(() => { const f = minorFromField(fee) ?? 0; const ownerFirst = viaShop ? !!pickedShop?.owner_answers : toStore; const lead = ownerFirst ? 'بس يقبل صاحب المحل، ' : ''; const who = mode === 'driver' ? (chosenDriver ? `${lead}بيوصل العرض لـ${nameOf(chosenDriver.user_id)} بس، وعنده 10 دقايق يرد.` : 'اختار السائق اللي بدك تبعتلو.') : `${lead}بيوصل العرض لكل السائقين المتاحين، وأول واحد بيقبل بياخدو.`; return (sheetWelcome ? `هدية لَبّيك: توصيل هالطلب ببلاش للزبون، بيدفع ثمن المشتريات بس، وإنت بتتفاهم مع السائق يدوياً.` : `الزبون بيدفع ثمن المشتريات + ${f > 0 ? `${poundsText(f)} ل.س ` : ''}أجرة توصيل.`) + '\n' + who; })()}</Text>
            </>}
          </ScrollView>
          {shopFace ? null : <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 18 + insets.bottom, borderTopWidth: 1, borderTopColor: color.border }}>
            <Pressable disabled={busy || !online} onPress={() => void priceAndRoute()} accessibilityRole="button" style={{ minHeight: 54, borderRadius: 17, backgroundColor: color.primary, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, opacity: busy || !online ? 0.55 : 1 }}>{busy ? <ActivityIndicator size="small" color={color.background} /> : null}<Text style={{ color: color.background, fontSize: 16, fontWeight: '900' }}>{busy ? 'عم نحفظ ونرسل…' : viaShop ? (pickedShop ? `سعّر وابعت لـ${pickedShop.name}` : 'اختار المحل أول') : toStore ? 'سعّر وابعت للمحل' : mode === 'driver' ? (chosenDriver ? `سعّر وأسند لـ${nameOf(chosenDriver.user_id)}` : 'سعّر وأسند للسائق') : 'سعّر وأرسل للكل'}</Text></Pressable>
          </View>}
          </View>
          </KeyboardAvoidingView>
          </Modal>
        </ScrollView>
        {footer.length || receipt ? <View testID="admin-footbar" style={{ direction: 'rtl', flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 12, borderTopWidth: 1, borderTopColor: color.border, backgroundColor: color.background }}>
          {footer}
          {receipt ? <View style={{ flex: 1 }}>{receipt}</View> : null}
        </View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>;
  }
  // ---------- the list: three lanes and one line per order ----------
  const firstItem = (order: AdminMobileOrder) => {
    const text = splitPickup(order.request_text).body.trim();
    const info = storeOrders[order.id];
    const { items } = parseOrderText(text);
    if (info) return `🏪 ${storeNames[info.storeId] ?? 'محل'}${items.length ? ` · ${items.length} صنف` : ''}`;
    if (items.length) return `${items[0].qty ? items[0].qty + ' × ' : ''}${items[0].name}`;
    return (text.split(/[،,\n]/)[0] || text).trim();
  };
  const areaOf = (order: AdminMobileOrder) => order.address_id && addresses[order.address_id] ? addresses[order.address_id].neighborhood || addresses[order.address_id].city : '';
  const decisionOf = (order: AdminMobileOrder): { title: string; button: string; tone: { bg: string; fg: string }; act: 'price' | 'send' | 'resend' | 'open' } => {
    if (openDisputes[order.id] || order.status === 'disputed') return { title: 'بلاغ مفتوح', button: 'افتح', tone: adminTone.warn, act: 'open' };
    if (order.status === 'requested') return { title: 'بدها أجرة', button: 'سعّر', tone: adminTone.warn, act: 'price' };
    // an order the shop's owner answers first: it waits at the shop, or the shop refused it and it waits for the admin
    if (order.status === 'quoted' && !order.driver_id && storeOrders[order.id]?.status === 'new') return { title: 'عند صاحب المحل', button: 'افتح', tone: adminTone.info, act: 'open' };
    if (order.status === 'quoted' && !order.driver_id && storeOrders[order.id]?.status === 'rejected') return { title: 'المحل رفض الطلب', button: 'افتح', tone: adminTone.bad, act: 'open' };
    if (order.status === 'quoted') return { title: 'مسعّرة · ما انبعتت', button: 'أرسل', tone: adminTone.warn, act: 'send' };
    if (noResponse(order)) return { title: 'ما حدا رد', button: 'أعد الإرسال', tone: adminTone.warn, act: 'resend' };
    if ((declines[order.id]?.length ?? 0) > 0) return { title: 'سائق اعتذر', button: 'أعد الإرسال', tone: adminTone.warn, act: 'resend' };
    return { title: statusLabel(order), button: 'افتح', tone: adminTone.warn, act: 'open' };
  };
  const shortStatus = (order: AdminMobileOrder) => order.status === 'quoted' && !order.driver_id && storeOrders[order.id]?.status === 'new' ? 'عند صاحب المحل' : order.status === 'quoted' && !order.driver_id && storeOrders[order.id]?.status === 'rejected' ? 'المحل رفض' : order.status === 'searching' && liveOffers(order.id).length === 1 ? 'بانتظار رد السائق' : adminShortStatus[order.status] ?? statusLabel(order);
  const queue = activeList.filter((order) => groupOf(order) === 'action').sort((x, y) => Date.parse(x.created_at) - Date.parse(y.created_at));
  const running = activeList.filter((order) => groupOf(order) !== 'action');
  const lane = laneChoice === 'archive' && !canArchive ? 'done' : laneChoice ?? (queue.length ? 'q' : 'live');
  const historyList = lane === 'archive' ? archivedList : finishedList;
  const moreHistory = lane === 'archive' ? archiveTotal > filterOrders.length : finishedHasMore;
  const act = (order: AdminMobileOrder, kind: ReturnType<typeof decisionOf>['act']) => {
    openSheet(order);
    if (kind === 'price' || kind === 'send' || kind === 'resend') setPricingOpen(true);
  };
  const box = { backgroundColor: color.surface, borderColor: color.border, borderWidth: 1, borderRadius: 18, overflow: 'hidden' } as const;
  const dot = (fg: string) => <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: fg }} />;
  const line = (order: AdminMobileOrder, index: number, title: string, sub: string, end: ReactNode, fg: string, onPress?: () => void) => <Pressable key={order.id} onPress={onPress ?? (() => openSheet(order))} accessibilityRole="button" accessibilityLabel={`طلب ${title}، ${sub}`} style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 14, paddingVertical: 12, borderTopWidth: index ? 1 : 0, borderTopColor: color.border }}>
    {dot(fg)}
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text numberOfLines={1} style={{ color: color.text, fontSize: 14.5, fontWeight: '900', lineHeight: 20, textAlign: 'right', writingDirection: 'rtl' }}>{title}</Text>
      <Text numberOfLines={1} style={{ color: color.muted, fontSize: 12.5, lineHeight: 17, textAlign: 'right', writingDirection: 'rtl' }}>{sub}</Text>
      {pricers[order.id] ? <Text numberOfLines={1} style={{ color: color.muted, fontSize: 12, lineHeight: 17, fontWeight: '800', textAlign: 'right', writingDirection: 'rtl' }}>سعّرها: {nameOf(pricers[order.id])}</Text> : null}
    </View>
    {end}
  </Pressable>;
  const laneButton = (key: 'q' | 'live' | 'done' | 'archive', label: string, n: number) => { const on = lane === key; const hot = key === 'q' && n > 0; return <Pressable key={key} onPress={() => { setLaneChoice(key); setVisible(25); setFinishedShown(12); }} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={`${label}، ${n}`} style={{ flex: 1, gap: 2, minWidth: 0, paddingHorizontal: canArchive ? 5 : 12, paddingVertical: 10, borderRadius: 18, borderWidth: on ? 2 : 1, borderColor: on ? (color.primary === '#343A32' ? '#3D6B12' : '#B7FF30') : color.border, backgroundColor: color.surface }}>
    <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: hot ? adminTone.warn.fg : color.text, fontSize: 28, lineHeight: 32, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl' }}>{n}</Text>
    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ color: color.muted, fontSize: 12.5, fontWeight: '800', textAlign: 'right', writingDirection: 'rtl' }}>{label}</Text>
  </Pressable>; };
  const filtersOn = !!filterDriver || filterPeriod !== 'all' || filterSource !== 'all';
  const clearFilters = () => { setFilterDriver(''); setFilterPeriod('all'); setFilterSource('all'); setVisible(25); setFinishedShown(12); };
  const filterChip = (key: 'driver' | 'period' | 'source', label: string, on: boolean) => <Pressable key={key} onPress={() => setOpenFilter(key)} accessibilityRole="button" accessibilityLabel={label} style={{ minHeight: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: on ? color.text : color.border, backgroundColor: color.surface, flexDirection: 'row', alignItems: 'center', gap: 5 }}><Text numberOfLines={1} style={{ color: color.text, fontSize: 13, fontWeight: on ? '900' : '700' }}>{label}</Text><SymbolView name={{ ios: 'chevron.down', android: 'expand_more', web: 'expand_more' }} tintColor={color.muted} size={14} /></Pressable>;
  const sourceLabel = filterSource === 'all' ? 'المصدر' : filterSource === 'normal' ? 'طلبات عادية' : filterSource === 'stores' ? 'كل المحلات' : storeNames[filterSource] ?? 'محل';
  const searchActive = searchOpen || !!search || filtersOn;
  const totalOf = (order: AdminMobileOrder) => { if (order.status === 'cancelled') return null; const collected = cashCollected[order.id] ?? order.cash_collected_minor ?? null; return collected ?? (order.purchase_amount_minor === null ? null : order.purchase_amount_minor + order.delivery_fee_minor - order.loyalty_discount_minor); };
  let body: ReactNode;
  if (loading) body = <AdminOrderRowsSkeleton />;
  else if (lane === 'q') body = queue.length ? <View style={box}>{queue.slice(0, visible).map((order, index) => {
    const decision = decisionOf(order);
    const primary = decision.act !== 'open';
    const button = <Pressable onPress={() => act(order, decision.act)} accessibilityRole="button" accessibilityLabel={`${decision.button}، طلب ${firstItem(order)}`} hitSlop={4} style={{ minHeight: 36, paddingHorizontal: 12, borderRadius: 12, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: primary ? color.primary : color.surface, borderWidth: primary ? 0 : 1, borderColor: color.border }}><Text style={{ color: primary ? color.background : color.text, fontSize: 13, fontWeight: '900' }}>{decision.button}</Text></Pressable>;
    return line(order, index, decision.title, `${firstItem(order)} · ${timeAgo(order.created_at)}`, button, decision.tone.fg);
  })}</View> : <AdminEmpty title="ما في شي بدو قرارك" hint="الطلبات اللي بدها أجرة، أو ما حدا رد عليها، أو فيها بلاغ، بتطلع هون." />;
  else if (lane === 'live') body = running.length ? <View style={box}>{running.slice(0, visible).map((order, index) => {
    const tone = toneForOrder(order);
    const sub = [areaOf(order), order.driver_id ? nameOf(order.driver_id) : '', timeAgo(order.created_at)].filter(Boolean).join(' · ');
    return line(order, index, firstItem(order), sub, <Text numberOfLines={1} style={{ maxWidth: 120, color: tone.fg, fontSize: 12.5, fontWeight: '900' }}>{shortStatus(order)}</Text>, tone.fg);
  })}</View> : <AdminEmpty title="ما في طلبات ماشية" hint={search || filtersOn ? 'ما لقينا نتيجة. جرّب تمسح البحث أو الفلاتر.' : 'الطلبات اللي عند السائقين بتطلع هون.'} />;
  else {
    const shown = historyList.slice(0, finishedShown);
    const groups: { label: string; items: AdminMobileOrder[] }[] = [];
    for (const order of shown) { const label = dayLabel(lane === 'archive' || order.status === 'cancelled' ? order.created_at : order.delivered_at ?? order.created_at); const last = groups[groups.length - 1]; if (last && last.label === label) last.items.push(order); else groups.push({ label, items: [order] }); }
    body = shown.length ? <>{groups.map((group) => <View key={group.label} style={{ gap: 6 }}>
      <Text style={{ color: color.muted, fontSize: 12.5, fontWeight: '800', textAlign: 'right', writingDirection: 'rtl', paddingHorizontal: 4 }}>{group.label}</Text>
      <View style={box}>{group.items.map((order, index) => { const cancelled = order.status === 'cancelled'; const total = totalOf(order); return line(order, index, firstItem(order), `${shortStatus(order)} · ${timeAgo(cancelled ? order.created_at : order.delivered_at ?? order.created_at)}`, <Text style={{ color: color.text, fontSize: 14, fontWeight: '900', writingDirection: 'ltr' }}>{total === null ? '—' : poundsText(total)}</Text>, lane === 'archive' ? toneForOrder(order).fg : cancelled ? adminTone.bad.fg : adminTone.ok.fg); })}</View>
    </View>)}</> : lane === 'archive' ? <AdminEmpty title="ما في طلبات بالأرشيف" hint={search || filtersOn ? 'جرّب تمسح البحث أو الفلاتر.' : 'الطلبات اللي بتأرشفها بتطلع هون.'} /> : <AdminEmpty title="ما في طلبات خلصت"  hint={search || filtersOn ? 'ما لقينا نتيجة. جرّب تمسح البحث أو الفلاتر.' : 'الطلبات المسلّمة والملغية بتطلع هون، مقسومة حسب اليوم.'} />;
  }
  const laneSize = lane === 'q' ? queue.length : lane === 'live' ? running.length : 0;
  if (phoneOrderOpen) return <AdminPhoneOrderPage onBack={() => setPhoneOrderOpen(false)} onDone={() => { setPhoneOrderOpen(false); setLaneChoice('q'); setMessage('انسجّل الطلب الهاتفي. حدّد أجرة التوصيل.'); void refresh(); }} />;
  return <SafeAreaView edges={['top']} style={[style.safe, { flex: 1 }]}>
    <AdminHeader title="الطلبات" actions={<><Pressable onPress={() => setPhoneOrderOpen(true)} accessibilityRole="button" accessibilityLabel="طلب هاتفي جديد" hitSlop={4} style={{ height: 42, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface, flexDirection: 'row', alignItems: 'center', gap: 6 }}><SymbolView name={{ ios: 'phone.badge.plus', android: 'add_call', web: 'add_call' }} tintColor={color.primary} size={18} /><Text style={{ color: color.text, fontSize: 13.5, fontWeight: '900' }}>طلب هاتفي</Text></Pressable><AdminIconButton label={searchActive ? 'إغلاق البحث والفلاتر' : 'بحث وفلترة'} symbol={searchActive ? { ios: 'xmark', android: 'close', web: 'close' } : { ios: 'magnifyingglass', android: 'search', web: 'search' }} onPress={() => { if (searchActive) { setSearchOpen(false); setSearch(''); clearFilters(); } else setSearchOpen(true); }} /></>} />
    <KeyboardScroll contentContainerStyle={{ paddingHorizontal: 14, paddingTop: 2, paddingBottom: 112, gap: 12 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void manualRefresh()} tintColor={color.primary} colors={[color.primary]} progressBackgroundColor={color.surface} />}>
      {searchActive ? <View style={{ gap: 8 }}>
        <TextInput value={search} autoFocus={searchOpen && !search} onChangeText={(value) => { setSearch(value); setVisible(25); setFinishedShown(12); }} placeholder="ابحث برقم الطلب أو النص أو اسم الزبون" placeholderTextColor={color.muted} style={[input, { textAlign: 'right' }]} accessibilityLabel="بحث في الطلبات" />
        <View style={{ direction: 'rtl', flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {filterChip('period', filterPeriod === 'all' ? 'الفترة' : adminPeriodLabels[filterPeriod], filterPeriod !== 'all')}
          {filterChip('driver', filterDriver ? nameOf(filterDriver).split(' ')[0] : 'السائق', !!filterDriver)}
          {sourceChips.stores.length ? filterChip('source', sourceLabel, filterSource !== 'all') : null}
          {filtersOn ? <Pressable onPress={clearFilters} accessibilityRole="button" hitSlop={6} style={{ minHeight: 36, paddingHorizontal: 8, justifyContent: 'center' }}><Text style={{ color: color.primary, fontSize: 13, fontWeight: '900' }}>مسح الفلاتر</Text></Pressable> : null}
        </View>
      </View> : null}
      <View accessibilityRole="tablist" style={{ direction: 'rtl', flexDirection: 'row', gap: 8 }}>
        {laneButton('q', 'بدها قرارك', queue.length)}
        {laneButton('live', 'ماشية', running.length)}
        {laneButton('done', 'خلصت', search.trim() || filtersOn ? finishedList.length : finishedTotal)}
        {canArchive ? laneButton('archive', 'الأرشيف', search.trim() || filtersOn ? archivedList.length : archiveTotal) : null}
      </View>
      {body}
      {lane !== 'done' && laneSize > visible ? <Pressable onPress={() => setVisible((value) => value + 25)} accessibilityRole="button" style={{ minHeight: 44, borderRadius: 14, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: color.text, fontSize: 13.5, fontWeight: '800' }}>عرض المزيد ({laneSize - visible})</Text></Pressable> : null}
      {(lane === 'done' || lane === 'archive') && historyList.length > finishedShown ? <Pressable onPress={() => setFinishedShown((value) => value + 25)} accessibilityRole="button" style={{ minHeight: 44, borderRadius: 14, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: color.text, fontSize: 13.5, fontWeight: '800' }}>عرض المزيد ({historyList.length - finishedShown})</Text></Pressable> : null}
      {(lane === 'done' || lane === 'archive') && historyList.length <= finishedShown && moreHistory ? <Pressable disabled={loadingOlder} onPress={() => { void loadOlderFinished(); }} accessibilityRole="button" style={{ minHeight: 44, borderRadius: 14, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: color.text, fontSize: 13.5, fontWeight: '800' }}>{loadingOlder ? 'عم نحمّل…' : 'تحميل طلبات أقدم'}</Text></Pressable> : null}
      {openFilter === 'driver' ? <FilterSheet title="السائق" value={filterDriver} options={[{ key: '', label: 'كل السائقين', sub: String(filterOrders.filter((order) => order.driver_id).length) }, ...Object.keys(driverCounts).map((id) => ({ key: id, label: nameOf(id), sub: String(driverCounts[id]), initial: nameOf(id).slice(0, 1) }))]} onSelect={(key) => { setFilterDriver(key); setVisible(25); setFinishedShown(12); }} onClose={() => setOpenFilter(null)} /> : null}
      {openFilter === 'period' ? <FilterSheet title="الفترة" value={filterPeriod} options={(Object.keys(adminPeriodLabels) as AdminPeriod[]).map((key) => ({ key, label: adminPeriodLabels[key] }))} onSelect={(key) => { setFilterPeriod(key as AdminPeriod); setVisible(25); setFinishedShown(12); }} onClose={() => setOpenFilter(null)} /> : null}
      {openFilter === 'source' ? <FilterSheet title="المصدر" value={filterSource} options={[{ key: 'all', label: 'كل الطلبات', sub: String(filterOrders.length) }, { key: 'normal', label: 'طلبات عادية', sub: String(sourceChips.normal) }, { key: 'stores', label: 'كل المحلات', sub: String(filterOrders.length - sourceChips.normal) }, ...sourceChips.stores.map(([id, n]) => ({ key: id, label: storeNames[id] ?? 'محل', sub: String(n) }))]} onSelect={(key) => { setFilterSource(key); setVisible(25); setFinishedShown(12); }} onClose={() => setOpenFilter(null)} /> : null}
    </KeyboardScroll>
  </SafeAreaView>;
}

// Short status words in the admin's terms (who is doing what), for the one-line order rows.
const adminShortStatus: Record<string, string> = { requested: 'بدها أجرة', quoted: 'مسعّر · بلا سائق', searching: 'عم ندوّر سائق', accepted: 'قبلها السائق', assigned: 'قبلها السائق', shopping: 'عم يشتري', awaiting_approval: 'بانتظار موافقة الزبون', purchased: 'اشترى', delivering: 'بالطريق للزبون', disputed: 'فيه بلاغ', delivered: 'تسلّم', settled: 'تسوّى', cancelled: 'ملغي' };

function CustomerHome({ onSignOut, userId, email, inviteToken, openOrderId, showDriverFlow, driverStatus = null, onDriverApplied, theme, onToggleTheme, onShowGuide, onRegisterBackAction }: { onShowGuide?: () => void; driverStatus?: string | null; onDriverApplied?: () => void; onSignOut: () => void; userId: string; email: string; inviteToken?: string; openOrderId?: string; showDriverFlow: boolean; theme: 'dark' | 'light'; onToggleTheme: () => void; onRegisterBackAction: (action: (() => boolean) | null) => void }) {
  const { colors: c, styles: s } = useMobileTheme();
  const online = useInternetAvailable();
  const [request, setRequest] = useState('');
  // Welcome offer (first orders delivered for free): what is left, and whether the pop-up is open.
  const [welcomeOffer, setWelcomeOffer] = useState<WelcomeOffer | null>(null);
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const welcomeFresh = useRef(false);
  // 'on' re-reads with every orders fetch (it changes with each order); the rest only every few minutes.
  const welcomeState = useRef<'unknown' | 'on' | 'off' | 'failed'>('unknown');
  const offerSequence = useRef(0);
  const [submittedGiftOrder, setSubmittedGiftOrder] = useState<string | null>(null);
  const requestKey = useRef(newRequestKey());
  const [focusedField, setFocusedField] = useState<'request' | null>(null);
  // Field border: strong lime while typing, soft green once it has a value.
  const fieldBorder = (filled: boolean) => focusedField === 'request' ? { borderColor: '#B7FF30', borderWidth: 1.5 } : filled ? { borderColor: 'rgba(183,255,48,0.38)' } : null;
  const [addressesDone, setAddressesDone] = useState(false);
  const [homeSettled, setHomeSettled] = useState(false);
  const [homeTimedOut, setHomeTimedOut] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setHomeTimedOut(true), 2500); return () => clearTimeout(timer); }, []);
  // ----- partner stores: the stores tab, one open store, its basket, and the order the basket filled in -----
  const storesData = useStores(userId);
  // The home page's «خصم» card opens a store on one item: the store page goes to that item once its menu is there.
  const [storeFocus, setStoreFocus] = useState<{ storeId: string; itemId: string } | null>(null);
  // «محلّي»: the page of the shop this account was linked to by the administrators (covers the customer screens).
  const [myStoreOpen, setMyStoreOpen] = useState(false);
  // «طلبات المحل»: only for the owner of a shop whose orders the administrators route to the shop first.
  // After a new app version took over by itself: back to where the person was (see resume-point.ts).
  const [startTab] = useState(() => inviteToken ? 'profile' : resumeTab('customer', ['home', 'stores', 'orders', 'notifications', 'profile', 'shop'] as const, 'home'));
  const [shopOrdersOpen, setShopOrdersOpen] = useState(startTab === 'shop');
  const openShopOrders = useCallback(() => setShopOrdersOpen(true), []);
  const closeShopOrders = useCallback(() => setShopOrdersOpen(false), []);
  const [footerHeight, setFooterHeight] = useState(0);
  const shopOrders = useMyStoreOrders(userId, openShopOrders);
  const pokeShopOrders = shopOrders.poke;
  const pokeShopOrdersRef = useRef(pokeShopOrders);
  useEffect(() => { pokeShopOrdersRef.current = pokeShopOrders; }, [pokeShopOrders]);
  const [openStoreId, setOpenStoreId] = useState<string | null>(null);
  const openStoreFromList = useCallback((id: string | null) => { setStoreFocus(null); setOpenStoreId(id); }, []);
  const [storeCart, setStoreCart] = useState<{ storeId: string | null; lines: StoreLine[] }>({ storeId: null, lines: [] });
  const [celebration, setCelebration] = useState<Celebration | null>(null);
  const celebrationSeq = useRef(0);
  const [storeOrder, setStoreOrder] = useState<CustomerOrderStoreDraft | null>(null);
  const [tab, setTab] = useState<string>(startTab === 'shop' ? 'home' : startTab);
  useEffect(() => { noteScreen('customer', shopOrdersOpen ? 'shop' : tab); }, [tab, shopOrdersOpen]);
  const [tabHistory, setTabHistory] = useState<string[]>([]);
  const handledOpenOrderId = useRef<string | null>(null);
  const [notificationCount,setNotificationCount]=useState(0);
  const [notificationOrderId,setNotificationOrderId]=useState<string|null>(null);
  const [orderFilter,setOrderFilter]=useState<'all'|'live'|'done'>('all');
  const [addressSummary, setAddressSummary] = useState('ما تحدد لسه');
  // The check-before-sending window: 'ask' before the order goes, 'done' once it has arrived.
  const [confirm, setConfirm] = useState<'ask' | 'done' | null>(null);
  const delivery = useDeliveryStatus(true);
  const living = useLivingLook();
  const [shakeX, shakeOrderField] = useShake();
  // «تغيير» in that window opens the address page; coming back from it reopens the window.
  const [confirmReturn, setConfirmReturn] = useState(false);
  const [addressId, setAddressId] = useState('');
  const addressIdRef = useRef('');
  const [selectedAddress, setSelectedAddress] = useState<SavedAddress | null>(null);
  // Several addresses per customer need the database change that marks old copies; without it the app keeps one address as before.
  const [addressList, setAddressList] = useState<SavedAddress[]>([]);
  const [multiAddresses, setMultiAddresses] = useState(false);
  const archiveColumn = useRef<boolean | null>(null);
  const [addressSheet, setAddressSheet] = useState<'pick' | 'confirm' | null>(null);
  const [addressFormTarget, setAddressFormTarget] = useState<SavedAddress | 'new' | null>(null);
  const [addressKnown, setAddressKnown] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [profileNameDraft, setProfileNameDraft] = useState('');
  const [profileBusy, setProfileBusy] = useState(false);
  const [, setProfileMessage] = useToastMessage();
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  // What the partner store says about each order that was placed with one (a separate query: older databases lack the columns).
  // Orders older than the newest page, loaded only when the customer scrolls past the end of the list.
  const [olderOrders, setOlderOrders] = useState<CustomerOrder[]>([]);
  const [olderOrdersState, setOlderOrdersState] = useState<'idle' | 'loading' | 'end'>('idle');
  const ordersRef = useRef<CustomerOrder[]>([]);
  const olderOrdersRef = useRef<CustomerOrder[]>([]);
  useEffect(() => { ordersRef.current = orders; olderOrdersRef.current = olderOrders; }, [orders, olderOrders]);
  const [storeInfo, setStoreInfo] = useState<Record<string, { storeId: string; status: string | null; prep: number | null; price: number | null; reason: string | null }>>({});
  const [ordersLoading, setOrdersLoading] = useState(false);
  const ordersLoaded = useRef(false);
  const [notificationsRefreshKey, setNotificationsRefreshKey] = useState(0);
  const [ordersSyncedAt, setOrdersSyncedAt] = useState('');
  const [ordersAreStale, setOrdersAreStale] = useState(false);
  const [orderActionBusy, setOrderActionBusy] = useState('');
  const [, setOrderActionMessage] = useToastMessage();
  const [sending, setSending] = useState(false);
  // An order on its way out: a new app version never takes over in the middle of it.
  useAppUpdateHold('customer-order', sending);
  // A basket is kept on the phone and comes back after a restart, so it does not block a new version for
  // days. It only keeps the screens from restarting while the person is around: a shop page, an address
  // form or a filled basket waits until the app has been left alone for a long while.
  useAppUpdateHold('basket', storeCart.lines.length > 0, 'soft');
  useAppUpdateHold('customer-page', !!openStoreId || !['home', 'stores', 'orders', 'notifications', 'profile'].includes(tab), 'soft');
  const [, setRequestMessage] = useToastMessage();
  const [orderImages, setOrderImages] = useState<OrderImage[]>([]);
  const [pendingOrderId, setPendingOrderId] = useState('');
  // Set when a send went out but no answer came back (weak connection): the order may already exist,
  // so the form stays exactly as sent and the next tap repeats the same request (the server returns
  // the existing order instead of creating a second one).
  const [awaitingConfirm, setAwaitingConfirm] = useState(false);
  // Sent on a weak connection with no answer yet, or created and still missing its photos: the person is told to press send again.
  useAppUpdateHold('order-unconfirmed', awaitingConfirm || !!pendingOrderId, 'soft');
  const [uploadStep, setUploadStep] = useState<{ index: number; total: number } | null>(null);
  const [preparingPhotos, setPreparingPhotos] = useState(false);
  // Photo tiles sit beside the order box title; while there are any, the title gives them room (more on a narrow phone).
  const hasPhotoTiles = orderImages.length > 0 || preparingPhotos;
  const narrowPhone = useWindowDimensions().width < 350;
  const photoTile = narrowPhone ? 32 : 38;
  const [draftLoadedFor, setDraftLoadedFor] = useState('');
  const draftReady = draftLoadedFor === userId;
  const [draftSaveError, setDraftSaveError] = useState(false);
  const navigate = useCallback((nextTab: string) => {
    if (nextTab === tab) return;
    if (nextTab !== 'orders') setNotificationOrderId(null);
    if (nextTab !== 'addresses') setConfirmReturn(false);
    if (nextTab !== tab) setTabHistory((history) => [...history, tab]);
    setTab(nextTab);
  }, [tab]);
  const openStoreObj = storesData.stores?.find((store) => store.id === openStoreId) ?? null;
  const linesForOpenStore: StoreLine[] = storeCart.storeId === openStoreId ? storeCart.lines : [];
  const lineSeq = useRef(0);
  // An item the shop ran out of leaves the basket and the customer is told, instead of it vanishing from the
  // order without a word (the basket is kept for two days, so this happens).
  useEffect(() => {
    if (!openStoreObj || storeCart.storeId !== openStoreObj.id || !storeCart.lines.length) return;
    const gone = storeCart.lines.flatMap((line) => { const item = openStoreObj.items.find((entry) => entry.id === line.itemId); return item && isSoldOut(item) ? [{ id: line.id, name: item.name }] : []; });
    if (!gone.length) return;
    const ids = new Set(gone.map((entry) => entry.id));
    const notice = `${[...new Set(gone.map((entry) => entry.name))].join('، ')}: خلص من ${openStoreObj.name} وانشال من سلتك.`;
    void Promise.resolve().then(() => {
      setStoreCart((cart) => ({ ...cart, lines: cart.lines.filter((line) => !ids.has(line.id)) }));
      setRequestMessage(notice);
    });
  }, [openStoreObj, storeCart, setRequestMessage]);
  // A price that moved while the item sat in the basket (an offer started or ended) is brought to today's price,
  // and the customer is told: the basket never orders at a price the shop no longer has.
  useEffect(() => {
    if (!openStoreObj || storeCart.storeId !== openStoreObj.id || !storeCart.lines.length) return;
    const { changes } = repriceLines(openStoreObj, storeCart.lines);
    if (!changes.length) return;
    const store = openStoreObj;
    void Promise.resolve().then(() => {
      setStoreCart((cart) => cart.storeId === store.id ? { ...cart, lines: repriceLines(store, cart.lines).lines } : cart);
      setRequestMessage(priceChangeNotice(changes, 'عدّلناه بسلتك.'));
    });
  }, [openStoreObj, storeCart, setRequestMessage]);
  // The basket survives closing the app (or the system killing it on a low-memory phone) for two days.
  const cartRestored = useRef(false);
  useEffect(() => {
    let active = true;
    cartRestored.current = false;
    void readPersisted<{ storeId: string | null; lines: StoreLine[] }>(cacheKey(userId, 'store-cart'), 2 * 24 * 60 * 60 * 1000).then((saved) => {
      if (!active) return;
      const value = saved?.value;
      if (value && typeof value.storeId === 'string' && Array.isArray(value.lines) && value.lines.length) {
        const lines = value.lines.filter((line) => line && typeof line.id === 'string' && typeof line.qty === 'number' && typeof line.value === 'number');
        // New lines must not reuse a restored line's id.
        lineSeq.current = Math.max(lineSeq.current, ...lines.map((line) => Number(/(\d+)$/.exec(line.id)?.[1] ?? 0)));
        if (lines.length) setStoreCart((current) => current.lines.length ? current : { storeId: value.storeId, lines });
      }
      cartRestored.current = true;
    });
    return () => { active = false; };
  }, [userId]);
  useEffect(() => {
    if (!cartRestored.current) return;
    const timer = setTimeout(() => writePersisted(cacheKey(userId, 'store-cart'), storeCart), 600);
    return () => clearTimeout(timer);
  }, [storeCart, userId]);
  // Set when the basket sends the person back to the order form, so the page lands on the send button.
  const scrollToSendRef = useRef(false);
  const updateStoreLines = (store: Store, update: (base: StoreLine[]) => StoreLine[] | null) => {
    const base = storeCart.storeId === store.id ? storeCart.lines : [];
    const lines = update(base); if (!lines) return;
    const before = earnedOffers(store, qtyByItem(base)).map((offer) => offer.id);
    const fresh = earnedOffers(store, qtyByItem(lines)).find((offer) => !before.includes(offer.id));
    setStoreCart({ storeId: store.id, lines });
    if (fresh) { celebrationSeq.current += 1; setCelebration({ id: celebrationSeq.current, reward: fresh.reward }); }
  };
  const addStoreLine = (store: Store, itemId: string, mode: StoreMode, value: number, qty: number) => { lineSeq.current += 1; updateStoreLines(store, (base) => addLine(base, itemId, mode, value, qty, `l${lineSeq.current}`)); };
  const addCustomStoreLine = (store: Store, name: string, note: string, mode: Exclude<StoreMode, 'fixed'>, value: number, qty: number) => { lineSeq.current += 1; updateStoreLines(store, (base) => addCustomLine(base, name, note, mode, value, qty, `custom-${lineSeq.current}`)); };
  const changeStoreLine = (store: Store, lineId: string, delta: 1 | -1) => updateStoreLines(store, (base) => changeLineQty(base, lineId, delta));
  const setStoreLineNote = (store: Store, lineId: string, note: string) => updateStoreLines(store, (base) => setLineNote(base, lineId, note));
  const removeStoreLine = (store: Store, lineId: string) => updateStoreLines(store, (base) => base.filter((line) => line.id !== lineId));
  // Takes the order lines (and the store name) the basket wrote away again, leaving whatever the person typed.
  const dropStoreOrder = () => {
    if (!storeOrder) return;
    const block = storeOrder.block;
    setRequest((current) => stripOrderBlock(current, block));
    setStoreOrder(null);
  };
  const changeRequestText = (value: string) => {
    draftDirty.current = true; setRequest(value);
    if (!storeOrder) return;
    // The order stays tied to its store while any of its lines is left, also when the customer types inside them.
    const block = editedOrderBlock(request, storeOrder.block, value);
    if (block === null) setStoreOrder(null);
    else if (block !== storeOrder.block) setStoreOrder({ ...storeOrder, block });
  };
  const continueStoreOrder = () => {
    const store = openStoreObj; if (!store) return;
    const { text, count, gifts } = buildOrderBlock(store, linesForOpenStore);
    if (!text) return;
    const previous = storeOrder?.block ?? '';
    draftDirty.current = true;
    setRequest((current) => text + stripOrderBlock(current, previous));
    setStoreOrder({ block: text, store: store.name, storeId: store.id, priced: pricedLines(store, linesForOpenStore), summary: `${count} ${count === 1 ? 'صنف' : 'أصناف'}${gifts.length ? ' + ' + gifts.map((gift) => `${gift.emoji} ${gift.reward}`).join('، ') : ''}` });
    setStoreCart({ storeId: null, lines: [] }); setOpenStoreId(null);
    scrollToSendRef.current = true;
    navigate('home');
  };
  useEffect(() => {
    if (!openOrderId) { handledOpenOrderId.current = null; return; }
    if (handledOpenOrderId.current === openOrderId) return;
    handledOpenOrderId.current = openOrderId;
    setNotificationOrderId(openOrderId);
    navigate('orders');
  }, [openOrderId, navigate]);
  const goBack = () => {
    const previous = tabHistory[tabHistory.length - 1] ?? 'home';
    setTabHistory((history) => history.slice(0, -1));
    setTab(previous);
    if (confirmReturn) { setConfirmReturn(false); if (previous === 'home' && request.trim()) setConfirm('ask'); }
  };
  const openAddressForm = (target: SavedAddress | 'new' | null) => { setAddressFormTarget(target); navigate('addresses'); };
  // iOS cannot show one window while another is still closing.
  const afterWindow = (run: () => void) => { if (Platform.OS === 'ios') setTimeout(run, 320); else run(); };
  const saveAddressBook = (list: SavedAddress[]) => { setAddressList(list); writePersisted<AddressBookCache>(cacheKey(userId, 'customer-addresses'), { multi: multiAddresses, list }); };
  const applyAddress = (saved: SavedAddress) => {
    // A different address is a different order: it must not reuse the key of one already on its way.
    if (addressIdRef.current && addressIdRef.current !== saved.id && !pendingOrderId && !awaitingConfirm) requestKey.current = newRequestKey();
    addressIdRef.current = saved.id; setAddressId(saved.id); setAddressSummary(`${saved.label} · ${saved.neighborhood}`); setSelectedAddress(saved);
    writePersisted(cacheKey(userId, 'customer-address'), saved);
  };
  const openAddressPicker = () => {
    if (sending) return;
    if (multiAddresses && addressList.length) setAddressSheet('pick'); else openAddressForm(null);
  };
  const closeAddressSheet = () => {
    const back = addressSheet === 'confirm';
    setAddressSheet(null);
    return back;
  };
  useEffect(() => {
    onRegisterBackAction(() => {
      if (shopOrdersOpen) {
        setShopOrdersOpen(false);
        return true;
      }
      if (myStoreOpen) {
        setMyStoreOpen(false);
        return true;
      }
      if (tab === 'stores' && openStoreId) {
        setOpenStoreId(null);
        return true;
      }
      if (tab !== 'home' || tabHistory.length > 0) {
        goBack();
        return true;
      }
      return false;
    });
    return () => onRegisterBackAction(null);
  }, [goBack, myStoreOpen, shopOrdersOpen, onRegisterBackAction, openStoreId, tab, tabHistory]);
  const draftDirty = useRef(false);
  useEffect(() => {
    if (!supabase) return;
    let active = true;
    // The driver-application status is already known by SignedInHome; no extra request here.
    // Only someone who opened an invite link lands on «حسابي»; a customer who applied from the app
    // keeps opening on the home screen and sees the status card in «حسابي».
    if (active && driverStatus && inviteToken) setTab((current) => current === 'home' ? 'profile' : current);
    return () => { active = false; };
  }, [driverStatus, inviteToken]);
  useEffect(() => {
    let active = true;
    draftDirty.current = false;
    void Promise.all([loadCustomerOrderDraft(userId), readPersisted<SavedAddress | null>(cacheKey(userId, 'customer-address'), 60 * 24 * 60 * 60 * 1000), readPersisted<AddressBookCache | null>(cacheKey(userId, 'customer-addresses'), 60 * 24 * 60 * 60 * 1000)]).then(([draft, savedAddress, savedBook]) => {
      if (!active) return;
      if (draft && !draftDirty.current) {
        setRequest(orderTextInPounds(draft.request));
        addressIdRef.current = draft.addressId;
        setAddressId(draft.addressId);
        requestKey.current = draft.idempotencyKey;
        setPendingOrderId(draft.pendingOrderId ?? '');
        // Photos kept in the app's folder come back with the draft; others must be picked again.
        setOrderImages((draft.images ?? []).map((image) => ({ ...image, uri: findKeptOrderPhoto(userId, image.id, image.extension) ?? '' })));
        setStoreOrder(draft.storeOrder ? { ...draft.storeOrder, block: orderTextInPounds(draft.storeOrder.block) } : null);
      }
      // The last delivery address shows at once; the server copy replaces it when it answers.
      const known = savedAddress?.value;
      if (known && (!addressIdRef.current || addressIdRef.current === known.id)) {
        addressIdRef.current = known.id; setAddressId(known.id); setSelectedAddress(known);
        setAddressSummary(`${known.label} · ${known.neighborhood}`); setAddressKnown(true);
      }
      const book = savedBook?.value;
      if (book && Array.isArray(book.list)) { setAddressList(book.list); setMultiAddresses(!!book.multi); }
      setDraftLoadedFor(userId);
    });
    return () => { active = false; };
  }, [userId]);
  useEffect(() => {
    if (!draftReady) return;
    const timeout = setTimeout(() => {
      void saveCustomerOrderDraft(userId, { storeOrder: storeOrder ?? undefined, schemaVersion: 1, savedAt: new Date().toISOString(), request, addressId, idempotencyKey: requestKey.current, pendingOrderId: pendingOrderId || undefined, images: orderImages.map(({ id, mimeType, extension, uploaded }) => ({ id, mimeType, extension, uploaded })) })
        .then(() => setDraftSaveError(false))
        .catch(() => setDraftSaveError(true));
    }, 800); // saved after a pause in typing, not on nearly every keystroke
    return () => clearTimeout(timeout);
  }, [userId, draftReady, request, addressId, pendingOrderId, orderImages, storeOrder]);
  // The delivery address is re-read when coming back from the address book, otherwise at most once a minute.
  const addressesFetchedAt = useRef(0);
  const addressesDirty = useRef(true);
  const [addressLoadFailed, setAddressLoadFailed] = useState(false);
  const [addressRetryTick, setAddressRetryTick] = useState(0);
  const addressFailureShown = useRef(false);
  useRetryWhile(online && addressLoadFailed && tab === 'home', () => setAddressRetryTick((tick) => tick + 1));
  useEffect(() => { if (tab === 'addresses') addressesDirty.current = true; }, [tab]);
  useEffect(() => {
    if (!draftReady || tab !== 'home' || !supabase || !online) return;
    if (!addressesDirty.current && Date.now() - addressesFetchedAt.current < 60 * 1000) return;
    let active = true;
    const client = supabase;
    const read = (live: boolean) => {
      const query = client.from('addresses').select('id,label,city,neighborhood,is_default,street,contact_phone,building,landmark').eq('user_id', userId);
      return (live ? query.is('archived_at', null) : query).order('is_default', { ascending: false }).order('updated_at', { ascending: false }).limit(20);
    };
    void (async () => {
        let live = archiveColumn.current !== false;
        let { data, error } = await read(live);
        if (error && live && isSchemaError(error)) { archiveColumn.current = false; live = false; ({ data, error } = await read(false)); }
        if (!active) return;
        setAddressesDone(true);
        setAddressLoadFailed(!!error);
        // The first failure tells the person; the quiet retries after it do not repeat the message.
        if (error) { if (!addressFailureShown.current) { addressFailureShown.current = true; setRequestMessage('ما قدرنا نحمّل عنوان التوصيل. العنوان المحفوظ ما تغيّر؛ عم نعيد المحاولة.'); } return; }
        addressFailureShown.current = false;
        addressesDirty.current = false; addressesFetchedAt.current = Date.now();
        const rows = data ?? [];
        const currentAddressId = addressIdRef.current;
        const address = rows.find((row) => row.id === currentAddressId) ?? rows[0];
        const nextAddressId = address?.id ?? '';
        if (currentAddressId && currentAddressId !== nextAddressId) requestKey.current = newRequestKey();
        if (currentAddressId !== nextAddressId) { addressIdRef.current = nextAddressId; setAddressId(nextAddressId); }
        const nextSelected = address ? savedAddressOf(address) : null;
        setSelectedAddress(nextSelected);
        writePersisted(cacheKey(userId, 'customer-address'), nextSelected);
        const nextSummary = address ? `${address.label} · ${address.neighborhood}` : 'ما تحدد لسه';
        setAddressSummary((current) => current === nextSummary ? current : nextSummary);
        archiveColumn.current = live;
        const list = live ? rows.map(savedAddressOf) : nextSelected ? [nextSelected] : [];
        setAddressList(list); setMultiAddresses(live);
        writePersisted<AddressBookCache>(cacheKey(userId, 'customer-addresses'), { multi: live, list });
      })();
    return () => { active = false; };
  }, [draftReady, online, tab, userId, setRequestMessage, addressRetryTick]);
  useEffect(() => {
    if (!supabase) return;
    let active = true;
    let serverAnswered = false;
    // The name from the last visit first, so the header is not blank on a slow connection.
    // Customers have no profile photo (the first letter of the name stands in for it).
    void readPersisted<{ name: string }>(cacheKey(userId, 'customer-profile'), 60 * 24 * 60 * 60 * 1000).then((saved) => {
      if (!active || serverAnswered || !saved) return;
      setProfileName(saved.value.name); setProfileNameDraft((current) => current || saved.value.name);
    });
    const client = supabase;
    void (async () => {
      // The name rides with the request the app already made at open; only when that is not
      // available (older database, or this screen opened later) is it read on its own.
      const boot = await sharedAppBoot(userId);
      let name: string;
      if (boot?.ok) name = boot.boot.displayName ?? '';
      else {
        const { data, error } = await client.from('profiles').select('display_name').eq('id', userId).maybeSingle();
        // A failed read keeps what is on screen instead of blanking the name.
        if (error) return;
        name = data?.display_name ?? '';
      }
      if (!active) return;
      serverAnswered = true;
      writePersisted(cacheKey(userId, 'customer-profile'), { name });
      setProfileName(name); setProfileNameDraft(name);
    })();
    return () => { active = false; };
  }, [userId]);
  const saveProfile = async () => {
    if (!supabase || !online) { setProfileMessage('تعديل الحساب يحتاج اتصالاً بالإنترنت.'); return; }
    if (profileNameDraft.trim().length < 2) { setProfileMessage('اكتب اسمك بشكل صحيح.'); return; }
    setProfileBusy(true); setProfileMessage('');
    const { data, error } = await supabase.from('profiles').update({ display_name: profileNameDraft.trim() }).eq('id', userId).select('display_name').single();
    if (error || !data) { setProfileBusy(false); setProfileMessage('ما قدرنا نحفظ التعديلات. جرّب مرة ثانية.'); return; }
    setProfileName(data.display_name); setProfileNameDraft(data.display_name);
    writePersisted(cacheKey(userId, 'customer-profile'), { name: data.display_name });
    setProfileBusy(false); setProfileMessage('تم حفظ تعديلات الحساب.'); goBack();
  };
  const applyCustomerOrders = useCallback((rows: CustomerOrder[]) => {
    // Older pages are loaded: orders that new ones pushed out of the newest page move to the older list
    // instead of vanishing from the screen.
    if (olderOrdersRef.current.length) {
      const fresh = new Set(rows.map((order) => order.id));
      const dropped = ordersRef.current.filter((order) => !fresh.has(order.id));
      if (dropped.length) setOlderOrders((current) => { const ids = new Set(dropped.map((order) => order.id)); return [...dropped, ...current.filter((order) => !ids.has(order.id))]; });
    }
    setOrders(rows);
    setOrdersAreStale(false);
    void saveCustomerOrdersSnapshot(userId, rows).then((snapshot) => { if (snapshot) setOrdersSyncedAt(snapshot.syncedAt); }).catch(() => {});
  }, [userId]);
  const lastFlagCheck = useRef(0);
  const offersFetchedAt = useRef(0);
  const storeColumnsMissing = useRef(false);
  // Last known welcome offer, so it shows at once and offline.
  useEffect(() => {
    let active = true;
    void readPersisted<WelcomeOffer>(cacheKey(userId, 'customer-welcome'), 30 * 24 * 60 * 60 * 1000).then((welcome) => {
      if (active && welcome && !welcome.value.giftId && !welcomeFresh.current) setWelcomeOffer(welcome.value);
    });
    return () => { active = false; };
  }, [userId]);
  const fetchCustomerOrders = useCallback(async (forceOffers = false) => {
    if (!supabase || !online) return null;
    // A customer with an order that has waited 15+ minutes also triggers the server-side check (fallback when
    // pg_cron isn't available); at most once a minute.
    // The orders and the welcome offer go out together.
    // An offer that is off is re-read at most every 5 minutes, or when asked (force).
    const wantOffers = forceOffers || Date.now() - offersFetchedAt.current > 5 * 60 * 1000;
    const client = supabase;
    type StoreColumns = { store_id?: string | null; store_status?: string | null; store_prep_minutes?: number | null; store_price_minor?: number | null; store_reject_reason?: string | null };
    // Naming the customer lets the database go straight to their orders (its customer + date index) instead of
    // checking every order in the table against the access rules. Same for the points request below.
    const ordersRead = async (): Promise<{ data: (CustomerOrder & StoreColumns)[] | null; error: unknown; withStore: boolean }> => {
      if (!storeColumnsMissing.current) {
        // The store details of each order come in the same answer (they used to be a second request).
        const full = await client.from('orders').select(CUSTOMER_ORDER_STORE_COLUMNS).eq('customer_id', userId).order('created_at', { ascending: false }).limit(CUSTOMER_ORDERS_PAGE);
        if (!full.error || !isSchemaError(full.error)) return { data: full.data, error: full.error, withStore: true };
        // A database without the newer store columns: the plain list, and the store details on their own as before.
        storeColumnsMissing.current = true;
      }
      const plain = await client.from('orders').select(CUSTOMER_ORDER_COLUMNS).eq('customer_id', userId).order('created_at', { ascending: false }).limit(CUSTOMER_ORDERS_PAGE);
      return { data: plain.data, error: plain.error, withStore: false };
    };
    // The welcome offer changes with every order sent or cancelled, so it rides along with the orders.
    // A failure (for example a database that does not have the offer yet) just means no offer is shown.
    const sequence = ++offerSequence.current;
    const offersRead = async () => {
      if (!wantOffers && welcomeState.current === 'off') return null;
      const result = await client.rpc('get_my_delivery_offer');
      return result.error && isSchemaError(result.error) ? client.rpc('get_welcome_offer') : result;
    };
    const [{ data, error, withStore }, welcome] = await Promise.all([ordersRead(), offersRead()]);
    if (sequence === offerSequence.current && welcome?.error) welcomeState.current = 'failed';
    if (sequence === offerSequence.current && welcome && !welcome.error) {
      const row = (Array.isArray(welcome.data) ? welcome.data[0] ?? null : null) as { enabled?: boolean; free_orders?: number | null; remaining?: number | null; order_ids?: string[] | null; started_at?: string | null; gift_id?: string | null } | null;
      const next: WelcomeOffer = row ? { enabled: !!row.enabled, total: row.free_orders ?? 3, remaining: row.remaining ?? 0, orderIds: row.order_ids ?? [], giftId: row.gift_id ?? undefined, startedAt: row.gift_id ?? row.started_at ?? undefined } : { enabled: false, total: 3, remaining: 0, orderIds: [] };
      welcomeFresh.current = true;
      welcomeState.current = next.enabled ? 'on' : 'off';
      setWelcomeOffer((current) => current && current.enabled === next.enabled && current.total === next.total && current.remaining === next.remaining && current.orderIds.join() === next.orderIds.join() && current.startedAt === next.startedAt ? current : next);
      writePersisted(cacheKey(userId, 'customer-welcome'), next);
      offersFetchedAt.current = Date.now();
    }
    if (error) return null;
    const rows = data ?? [];
    if (withStore) {
      const storeRows = rows.filter((row) => !!row.store_id);
      setStoreInfo((current) => {
        // an order the administrators continued as an ordinary one has no shop any more
        const gone = rows.filter((row) => !row.store_id && current[row.id]);
        if (!storeRows.length && !gone.length) return current;
        const next = { ...current, ...Object.fromEntries(storeRows.map((row) => [row.id, { storeId: row.store_id ?? '', status: row.store_status ?? null, prep: row.store_prep_minutes ?? null, price: row.store_price_minor ?? null, reason: row.store_reject_reason ?? null }])) };
        for (const row of gone) delete next[row.id];
        return next;
      });
    } else void (async () => {
      const base = () => supabase!.from('orders');
      let result: { data: { id: string; store_id: string | null; store_status: string | null; store_prep_minutes: number | null; store_price_minor?: number | null; store_reject_reason?: string | null }[] | null; error: unknown } = await base().select('id,store_id,store_status,store_prep_minutes,store_price_minor,store_reject_reason').eq('customer_id', userId).not('store_id', 'is', null).order('created_at', { ascending: false }).limit(30);
      // Before the follow-up migration is applied the newer columns are missing: ask for the older ones.
      if (result.error && isSchemaError(result.error as { code?: string; message?: string })) result = await base().select('id,store_id,store_status,store_prep_minutes').eq('customer_id', userId).not('store_id', 'is', null).order('created_at', { ascending: false }).limit(30);
      if (result.error || !result.data) return;
      setStoreInfo((current) => ({ ...current, ...Object.fromEntries(result.data!.map((row) => [row.id, { storeId: row.store_id ?? '', status: row.store_status, prep: row.store_prep_minutes, price: row.store_price_minor ?? null, reason: row.store_reject_reason ?? null }])) }));
    })();
    const overdue = rows.some((order) => order.status === 'searching' && !!order.delivery_quote_set_at && Date.now() - Date.parse(order.delivery_quote_set_at) >= 15 * 60 * 1000);
    if (overdue && Date.now() - lastFlagCheck.current > 60 * 1000) { lastFlagCheck.current = Date.now(); void supabase.rpc('flag_unanswered_orders').then(() => undefined, () => undefined); }
    return rows;
  }, [online, userId]);
  // The shop accepted (a price and a time) and no driver has the order yet: what the customer waits for is the shop.
  const shopPreparing = (order: { id: string; status: string; driver_id?: string | null }): 'preparing' | 'ready' | null => {
    const info = storeInfo[order.id];
    if (!info || order.driver_id || info.price === null || !['quoted', 'searching'].includes(order.status)) return null;
    return info.status === 'preparing' || info.status === 'ready' ? info.status : null;
  };
  // An order that waits for its shop's owner, or that he refused, is not «waiting for a driver» yet; and once the
  // shop accepted, the customer reads that it is being prepared, not that a driver is being looked for.
  const shopStageLabel = (order: { id: string; status: string; driver_id?: string | null }) => {
    const stage = shopPreparing(order);
    if (stage) return stage === 'ready' ? 'طلبك جاهز عند المحل' : 'المحل عم يجهّز طلبك';
    const info = storeInfo[order.id];
    if (!info || order.status !== 'quoted' || order.driver_id) return null;
    return info.status === 'new' ? 'بانتظار تأكيد المحل' : info.status === 'rejected' ? 'المحل اعتذر' : null;
  };
  // Store details (status, price, reason) for orders that came with an older page.
  const loadStoreInfo = useCallback(async (ids: string[]) => {
    if (!supabase || !ids.length) return;
    const base = () => supabase!.from('orders');
    let result: { data: { id: string; store_id: string | null; store_status: string | null; store_prep_minutes: number | null; store_price_minor?: number | null; store_reject_reason?: string | null }[] | null; error: unknown } = await base().select('id,store_id,store_status,store_prep_minutes,store_price_minor,store_reject_reason').in('id', ids).not('store_id', 'is', null);
    if (result.error && isSchemaError(result.error as { code?: string; message?: string })) result = await base().select('id,store_id,store_status,store_prep_minutes').in('id', ids).not('store_id', 'is', null);
    if (result.error || !result.data?.length) return;
    setStoreInfo((current) => ({ ...current, ...Object.fromEntries(result.data!.map((row) => [row.id, { storeId: row.store_id ?? '', status: row.store_status, prep: row.store_prep_minutes, price: row.store_price_minor ?? null, reason: row.store_reject_reason ?? null }])) }));
  }, []);
  const olderOrdersBusy = useRef(false);
  const loadOlderOrders = useCallback(async () => {
    if (!supabase || olderOrdersBusy.current) return;
    const known = [...ordersRef.current, ...olderOrdersRef.current];
    if (!known.length) return;
    if (!online) { setOrderActionMessage('عرض الطلبات الأقدم يحتاج اتصالاً بالإنترنت.'); return; }
    // The oldest order on screen; the next page starts right after it (the id breaks ties on the same time).
    const last = known.reduce((oldest, order) => { const a = Date.parse(order.created_at); const b = Date.parse(oldest.created_at); return a < b || (a === b && order.id < oldest.id) ? order : oldest; });
    olderOrdersBusy.current = true; setOlderOrdersState('loading');
    const { data, error } = await supabase.from('orders').select(CUSTOMER_ORDER_COLUMNS).eq('customer_id', userId)
      .or(`created_at.lt."${last.created_at}",and(created_at.eq."${last.created_at}",id.lt.${last.id})`)
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(CUSTOMER_ORDERS_PAGE + 1);
    olderOrdersBusy.current = false;
    if (error) { setOlderOrdersState('idle'); setOrderActionMessage('ما قدرنا نحمّل الطلبات الأقدم. جرّب مرة ثانية.'); return; }
    const rows = (data ?? []).slice(0, CUSTOMER_ORDERS_PAGE);
    setOlderOrders((current) => { const seen = new Set([...ordersRef.current, ...current].map((order) => order.id)); return [...current, ...rows.filter((order) => !seen.has(order.id))]; });
    setOlderOrdersState((data ?? []).length > CUSTOMER_ORDERS_PAGE ? 'idle' : 'end');
    void loadStoreInfo(rows.map((order) => order.id));
  }, [online, userId, setOrderActionMessage, loadStoreInfo]);
  const ordersFetchedAt = useRef(0);
  const hasLiveOrderRef = useRef(false);
  const refreshOrdersRef = useRef<(() => void) | null>(null);
  // «طلباتي» failed to load while online: ask again by itself instead of waiting for the slow check.
  useRetryWhile(online && ordersAreStale, () => refreshOrdersRef.current?.());
  useEffect(() => {
    let active = true;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    let hasServerOrders = false;
    let cached: CustomerOrderSnapshot | null = null;
    const applyCached = (snapshot: CustomerOrderSnapshot) => {
      setOrders(snapshot.orders.map((order) => ({ ...order, request_text: order.request_text ?? '' })));
      setOrdersSyncedAt(snapshot.syncedAt);
      ordersLoaded.current = true;
      setOrdersLoading(false);
    };
    if (!ordersLoaded.current) setOrdersLoading(true);
    void loadCustomerOrdersSnapshot(userId).then((snapshot: CustomerOrderSnapshot | null) => {
      if (!active) return;
      cached = snapshot;
      if (!snapshot) { if (!online) { setOrdersAreStale(true); ordersLoaded.current = true; setOrdersLoading(false); } return; }
      if (hasServerOrders) return;
      // Online: show the saved list (with its text) at once and replace it when the server answers,
      // instead of a skeleton for as long as a slow connection takes. Offline it is marked as old.
      if (!online) setOrdersAreStale(true);
      applyCached(snapshot);
    });
    const refresh = async () => {
      const rows = await fetchCustomerOrders();
      if (active && rows) { hasServerOrders = true; ordersLoaded.current = true; ordersFetchedAt.current = Date.now(); applyCustomerOrders(rows); }
      else if (active) { setOrdersAreStale(true); if (cached && !hasServerOrders) applyCached(cached); }
      if (active && online) setOrdersLoading(false);
    };
    void refresh();
    if (!online || !supabase) return () => { active = false; };
    const scheduleRefresh = () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => { refreshTimer = null; void refresh(); }, 400);
    };
    refreshOrdersRef.current = scheduleRefresh;
    // Orders are not in the realtime publication (only order_events are), so the customer's own
    // notification inserts are what actually announce a status change; the orders listener is kept
    // for databases that still publish the table.
    let dropped = false;
    const channel = supabase.channel(`customer-orders-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `customer_id=eq.${userId}` }, scheduleRefresh)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${userId}` }, (payload) => {
        // a message about an order of the account's own shop refreshes «طلبات المحل», not the customer's list
        const eventType = (payload.new as { event_type?: unknown } | null)?.event_type;
        if (typeof eventType === 'string' && SHOP_OWNER_EVENTS.has(eventType)) pokeShopOrdersRef.current();
        else {
          if (eventType === 'app_announcement') offersFetchedAt.current = 0;
          scheduleRefresh();
        }
      })
      .subscribe((status) => {
        // Events sent while the connection was down are lost: re-read once it is back.
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') dropped = true;
        else if (status === 'SUBSCRIBED' && dropped) { dropped = false; offersFetchedAt.current = 0; scheduleRefresh(); }
      });
    // The device may have received a gift while backgrounded, even a few seconds ago.
    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') { offersFetchedAt.current = 0; scheduleRefresh(); }
    });
    // A safety net while an order is on its way: a missed realtime event is caught within 90 seconds.
    const livePoll = setInterval(() => {
      if (AppState.currentState !== 'active' || !hasLiveOrderRef.current) return;
      if (Date.now() - ordersFetchedAt.current > 85 * 1000) scheduleRefresh();
    }, 90 * 1000);
    return () => { active = false; refreshOrdersRef.current = null; clearInterval(livePoll); appStateSubscription.remove(); if (refreshTimer) clearTimeout(refreshTimer); void supabase?.removeChannel(channel); };
  }, [online, userId, fetchCustomerOrders, applyCustomerOrders]);
  // Changing tabs no longer reloads orders and re-opens the realtime connection; realtime keeps
  // the list current, and a tab switch only refreshes data older than 30 s.
  useEffect(() => { if ((tab === 'home' || tab === 'orders') && ordersFetchedAt.current && Date.now() - ordersFetchedAt.current > 30 * 1000) refreshOrdersRef.current?.(); }, [tab]);
  const activeCustomerOrders = orders.filter((order) => customerGroup(order.status) === 'live');
  const hasLiveOrder = activeCustomerOrders.length > 0;
  useEffect(() => { hasLiveOrderRef.current = hasLiveOrder; }, [hasLiveOrder]);
  const completedCustomerOrders = orders.filter((order) => customerGroup(order.status) === 'done').length;
  // One accepted order: the home screen shows the delivery countdown. Several orders (or none accepted yet): the plain banner.
  const countdownOrder = activeCustomerOrders.length === 1 && hasCountdown(activeCustomerOrders[0].status, activeCustomerOrders[0].accepted_at) ? activeCustomerOrders[0] : null;
  // Right after delivery: "بالهنا والشفا" on the newest delivered order (the card hides itself after three minutes).
  const [seenArrivals, setSeenArrivals] = useState<string[]>([]);
  const arrivalOrder = !countdownOrder && activeCustomerOrders.length === 0 ? orders.find((order) => ['delivered', 'settled'].includes(order.status) && !!order.delivered_at) ?? null : null;
  const showArrival = !!arrivalOrder && !seenArrivals.includes(arrivalOrder.id);
  const bannerLabels: Record<string, string> = { requested: 'عم نجهّز طلبك', quoted: 'عم نفتش على سائق لطلبك', searching: 'عم نفتش على سائق لطلبك', accepted: 'قبل السائق طلبك', assigned: 'قبل السائق طلبك', shopping: 'السائق عم يجهّز طلبك', awaiting_approval: 'السائق عم يجهّز طلبك', purchased: 'طلبك جاهز للتوصيل', delivering: '🛵 طلبك بالطريق لعندك', disputed: 'طلبك قيد مراجعة الدعم' };
  // Delivery hours: while closed the request can be written but a new order cannot be sent. Finishing
  // or repeating an order that was already sent is left to the server.
  const closed = delivery.status && !delivery.status.open ? closedCopy(delivery.status) : null;
  const closedForNewOrder = !!closed && !pendingOrderId && !awaitingConfirm;
  // What stops an order from being sent right now, as the line shown to the customer ('' when nothing does).
  const sendBlocker = () => !draftReady ? 'عم نسترجع مسودتك المحفوظة. جرّب بعد لحظة.'
    : !online ? 'إرسال الطلب يحتاج اتصالاً. مسودتك محفوظة على هالجهاز.'
    : orderImages.some((image) => !image.uploaded && !image.uri) ? 'أعد اختيار الصور التي تحتاج رفعاً، ثم أرسل الطلب لإكماله.'
    : !pendingOrderId && !addressReadyForOrder ? 'أضف عنوان تسليم بدمشق أو ريف دمشق حتى نكمل الطلب.'
    : !pendingOrderId && (!addressId || !request.trim()) ? 'اختار العنوان واكتب تفاصيل طلبك.'
    : closedForNewOrder && closed ? `${closed.title}. ${closed.detail}.` : '';
  // An order from a store was written with the prices of the moment it left the basket. Right before it is sent the
  // prices are read once more: if one moved, the order text is corrected, the customer is told, and nothing is sent
  // until they press send again. A check that cannot finish in a few seconds never holds the order back.
  const priceCheck = useRef<{ block: string; at: number; result: Promise<boolean> } | null>(null);
  const checkStorePrices = (): Promise<boolean> => {
    const order = storeOrder;
    if (!order?.priced?.length || pendingOrderId) return Promise.resolve(false);
    const running = priceCheck.current;
    if (running && running.block === order.block && Date.now() - running.at < 60_000) return running.result;
    const result = fetchItemPrices([...new Set(order.priced.map((line) => line.itemId))]).then((current) => {
      if (!current) { if (priceCheck.current?.result === result) priceCheck.current = null; return false; }
      const fixed = repriceOrderBlock(order.block, order.priced ?? [], current);
      if (!fixed.changes.length) return false;
      draftDirty.current = true;
      setRequest((text) => text.startsWith(order.block) ? fixed.block + text.slice(order.block.length) : text);
      setStoreOrder((now) => now && now.block === order.block ? { ...now, block: fixed.block, priced: fixed.priced } : now);
      setConfirm((now) => now === 'ask' ? null : now);
      setRequestMessage(priceChangeNotice(fixed.changes, 'عدّلنا طلبك، راجعو وارجع اكبس إرسال.'));
      return true;
    });
    priceCheck.current = { block: order.block, at: Date.now(), result };
    return result;
  };
  // A new order is checked by the customer first (address + order); finishing or repeating one already sent is not asked again.
  const askBeforeSending = () => {
    const blocker = sendBlocker();
    if (blocker) { setRequestMessage(blocker); if (living && !pendingOrderId && !request.trim()) shakeOrderField(); return; }
    Keyboard.dismiss(); setRequestMessage(''); setConfirm('ask');
    void checkStorePrices(); // the window opens at once; a moved price closes it again with the corrected order
  };
  const submitOrder = async () => {
    const blocker = sendBlocker();
    if (blocker) { setRequestMessage(blocker); return; }
    if (!supabase) return;
    // Feedback first: the button switches to its busy state before any storage or network work.
    setSending(true); setRequestMessage('');
    if (await checkStorePrices()) { setSending(false); return; }
    await saveCustomerOrderDraft(userId, { storeOrder: storeOrder ?? undefined, schemaVersion: 1, savedAt: new Date().toISOString(), request, addressId, idempotencyKey: requestKey.current, pendingOrderId: pendingOrderId || undefined, images: orderImages.map(({ id, mimeType, extension, uploaded }) => ({ id, mimeType, extension, uploaded })) }).catch(() => setDraftSaveError(true));
    let orderId = pendingOrderId;
    if (!orderId) {
      const orderArgs = { p_idempotency_key: requestKey.current, p_address_id: addressId, p_request_text: request.trim(), p_is_urgent: false, p_loyalty_discount_tier_points: 0 };
      // An order built from a partner store is tied to that store (the driver buys it there); everything else is the usual order.
      const client = supabase;
      // The server keeps one order per request key, so a busy server or a lost answer is retried safely.
      // A store order that fails stays a store order (it is never sent again as an ordinary one): the draft is kept and the customer sends again.
      const sent = await sendNewOrder((call) => call.fn === 'create_store_order' ? client.rpc('create_store_order', call.args) : client.rpc('create_customer_order', call.args), withRetry, storeOrder?.storeId, orderArgs);
      const { data, error } = sent.result;
      const sendKind = failureKind(sent.result);
      if (error || !data) {
        setSending(false);
        const reason = error?.message ?? '';
        if (error && (sendKind === 'busy' || sendKind === 'offline' || isNetworkError(error))) {
          setAwaitingConfirm(true);
          setRequestMessage(sendKind === 'busy'
            ? 'الخدمة مضغوطة هلأ وما تأكدنا إنو طلبك وصل. اضغط «أعد الإرسال» بعد لحظات؛ إذا كان وصل ما رح يتكرر.'
            : 'الاتصال ضعيف وما وصلنا رد. اضغط «أعد الإرسال»؛ إذا كان طلبك وصل ما رح يتكرر.');
          return;
        }
        setAwaitingConfirm(false);
        if (reason.includes('Idempotency key reused')) {
          // A previous send with this key did create an order (its answer was lost), then the text changed.
          requestKey.current = newRequestKey();
          refreshOrdersRef.current?.();
          setRequestMessage('طلبك السابق وصلنا فعلاً قبل ما يرجع الرد. شوفه بـ«طلباتي» قبل ما ترسل مرة ثانية.');
          return;
        }
        const storeRejected = reason.includes('Store is not accepting orders') || reason.includes('Store is closed') || reason.includes('Store is not available');
        if (storeRejected) { void storesData.refresh(true); }
        // Refused before anything was saved: the request stays on screen and can be sent once one order is done.
        const limitRejected = reason.includes('open order limit');
        if (limitRejected) { refreshOrdersRef.current?.(); }
        // Delivery closed in the meantime: nothing was saved, the request stays, and the home shows why.
        const closedRejected = reason.includes('Delivery is closed');
        if (closedRejected) { delivery.refresh(); }
        setRequestMessage(storeOrder && storeOrderUnavailable(reason) ? `ما قدرنا نبعت طلبك لـ${storeOrder.store} هلق. طلبك محفوظ متل ما هو، اضغط إرسال مرة ثانية بعد لحظات.`
          : reason.includes('blocked from ordering') ? 'حسابك موقوف عن الطلب حالياً. تواصل مع الإدارة.'
          : limitRejected ? 'عندك 3 طلبات جارية هلأ. بس يوصل واحد منهن فيك ترسل طلب جديد.'
          : closedRejected ? 'التوصيل مسكّر هلق. طلبك بعدو مكتوب عندك، ابعتو بس نفتح.'
          : reason.includes('Store is not accepting orders') ? 'المحل وقّف استقبال الطلبات مؤقتاً. جرّب بعد شوي أو اطلب من محل غيره.'
          : reason.includes('Store is closed') ? 'المحل مسكّر هلأ. الطلب بيفتح وقت الدوام.'
          : reason.includes('Store is not available') ? 'هالمحل مو متاح هلأ. اطلب من محل غيره أو شيل المحل من طلبك.'
          : reason.includes('Damascus and Rif Dimashq') ? 'التوصيل متاح حالياً بدمشق وريف دمشق فقط. عدّل عنوان التسليم.'
          : reason.includes('Idempotency key reused') ? 'تغيّرت بيانات الطلب بعد محاولة سابقة. حدّث الصفحة وحاول مرة ثانية.'
          : 'ما قدرنا نرسل الطلب. تأكد من العنوان والاتصال وحاول مرة ثانية.');
        return;
      }
      orderId = data;
      if (welcomeOffer?.giftId) {
        offerSequence.current += 1;
        setWelcomeOffer(null);
        offersFetchedAt.current = 0;
        refreshOrdersRef.current?.();
      }
      setAwaitingConfirm(false);
      setPendingOrderId(orderId);
      await saveCustomerOrderDraft(userId, { storeOrder: storeOrder ?? undefined, schemaVersion: 1, savedAt: new Date().toISOString(), request, addressId, idempotencyKey: requestKey.current, pendingOrderId: orderId, images: orderImages.map(({ id, mimeType, extension, uploaded }) => ({ id, mimeType, extension, uploaded })) }).catch(() => setDraftSaveError(true));
    }
    let existingImageNames = new Set<string>();
    // Only a resumed order can already have uploaded photos; a brand-new one skips this round trip.
    const resumingOrder = !!pendingOrderId;
    if (orderImages.length && resumingOrder) {
      const { data: files, error } = await supabase.storage.from('order-images').list(orderId, { limit: 3, sortBy: { column: 'name', order: 'asc' } });
      if (error) {
        setSending(false);
        setRequestMessage('وصل طلبك، بس ما قدرنا نتحقق من الصور المرفوعة. اضغط إرسال الطلب مرة ثانية للمتابعة بأمان.');
        return;
      }
      existingImageNames = new Set((files ?? []).map((file) => file.name));
    }
    const toUpload = orderImages.filter((image) => !image.uploaded).length;
    let uploadIndex = 0;
    for (const image of orderImages) {
      if (image.uploaded) continue;
      uploadIndex += 1;
      setUploadStep({ index: uploadIndex, total: toUpload });
      // One photo: «done», «too-big», or «failed» for any error while reading or uploading it.
      const outcome = await (async () => {
        const imageName = `${image.id}.${image.extension}`;
        if (existingImageNames.has(imageName)) {
          const uploadedImage = { ...image, uploaded: true };
          const updatedImages = orderImages.map((item) => item.id === image.id ? uploadedImage : item);
          setOrderImages(updatedImages);
          await saveCustomerOrderDraft(userId, { storeOrder: storeOrder ?? undefined, schemaVersion: 1, savedAt: new Date().toISOString(), request, addressId, idempotencyKey: requestKey.current, pendingOrderId: orderId, images: updatedImages.map(({ id, mimeType, extension, uploaded }) => ({ id, mimeType, extension, uploaded })) }).catch(() => setDraftSaveError(true));
          return 'done' as const;
        }
        const body = await fetch(image.uri).then((response) => response.arrayBuffer());
        if (body.byteLength > 5 * 1024 * 1024) return 'too-big' as const;
        // (a failed upload rejects, so it counts as «failed»)
        await supabase.storage.from('order-images').upload(`${orderId}/${imageName}`, body, { contentType: image.mimeType, cacheControl: '3600', upsert: false }).then(({ error }) => error ? Promise.reject(error) : undefined);
        existingImageNames.add(imageName);
        const uploadedImage = { ...image, uploaded: true };
        const updatedImages = orderImages.map((item) => item.id === image.id ? uploadedImage : item);
        setOrderImages(updatedImages);
        await saveCustomerOrderDraft(userId, { storeOrder: storeOrder ?? undefined, schemaVersion: 1, savedAt: new Date().toISOString(), request, addressId, idempotencyKey: requestKey.current, pendingOrderId: orderId, images: updatedImages.map(({ id, mimeType, extension, uploaded }) => ({ id, mimeType, extension, uploaded })) }).catch(() => setDraftSaveError(true));
        return 'done' as const;
      })().catch(() => 'failed' as const);
      if (outcome === 'too-big') { setSending(false); setUploadStep(null); setRequestMessage('حجم الصورة أكبر من 5 ميغابايت. استبدلها بصورة أصغر قبل المتابعة.'); return; }
      if (outcome === 'failed') {
        setSending(false); setUploadStep(null);
        setRequestMessage('وصل طلبك، بس ما قدرنا نرفع كل الصور. اضغط إرسال الطلب مرة ثانية لنكمل الرفع بدون إنشاء طلب جديد.');
        return;
      }
    }
    setSending(false); setUploadStep(null);
    await clearCustomerOrderDraft(userId);
    forgetKeptOrderPhotos(userId);
    forgetOrderImages('order-images', orderId);
    setSubmittedGiftOrder(orderId);
    offersFetchedAt.current = 0;
    refreshOrdersRef.current?.();
    requestKey.current = newRequestKey(); setRequest(''); setStoreOrder(null); setOrderImages([]); setPendingOrderId(''); setRequestMessage(''); setConfirm('done');
  };
  // Sent from the check window: it stays open while sending, turns into «وصلنا طلبك» on success, and closes on a failure so the reason shows under the button.
  const confirmAndSend = async () => { await submitOrder(); setConfirm((current) => current === 'done' ? current : null); };
  const pickOrderImages = async () => {
    if (sending || preparingPhotos || awaitingConfirm) return;
    const result = await launchPhotoPicker({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 3 - orderImages.length, quality: 0.65, exif: false });
    if (!result) return;
    if (result.canceled) return;
    // ~1280 px is plenty to read a label or a shelf, and about a third lighter to send than 1600 px.
    setPreparingPhotos(true);
    const accepted: OrderImage[] = await (async () => {
      const assets = await Promise.all(result.assets.map(async (picked) => {
        const shrunk = await shrinkPhoto(picked, 1280, 0.6);
        return shrunk ? { ...picked, uri: shrunk.uri, mimeType: shrunk.mimeType, fileSize: undefined } : picked;
      }));
      const chosen = assets.flatMap((asset) => {
        const mimeType = asset.mimeType?.toLowerCase() ?? 'image/jpeg';
        const extension = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif' } as Record<string, string>)[mimeType];
        return extension && (asset.fileSize === undefined || asset.fileSize <= 5 * 1024 * 1024) ? [{ id: newRequestKey(), uri: asset.uri, mimeType, extension, uploaded: false }] : [];
      });
      // A copy in the app's own folder survives closing the app; the temporary file is the fallback.
      return Promise.all(chosen.map(async (image) => ({ ...image, uri: (await keepOrderPhoto(userId, image.id, image.extension, image.uri)) ?? image.uri })));
    })().finally(() => setPreparingPhotos(false));
    setOrderImages((current) => [...current, ...accepted].slice(0, 3));
    if (accepted.length < result.assets.length) setRequestMessage('الصور المدعومة: JPEG وPNG وWebP وHEIC، وبحجم أقصى 5 ميغابايت للصورة.');
    else if (accepted.length) setRequestMessage('انضافت الصور لطلبك. فيك تبدّلها أو تحذفها قبل الإرسال.');
  };
  const removeOrderImage = (imageId: string) => {
    const removed = orderImages.find((image) => image.id === imageId);
    if (removed) forgetKeptOrderPhoto(userId, removed.id, removed.extension);
    setOrderImages((current) => current.filter((image) => image.id !== imageId));
    setRequestMessage('انحذفت الصورة من الطلب.');
  };
  const [cancelTarget, setCancelTarget] = useState<{ id: string; label: string } | null>(null);
  const [cancelError, setCancelError] = useState('');
  // Buying has started: the customer cannot cancel alone any more. The box sends them to the driver's phone.
  const askDriverToCancel = async (orderId: string) => {
    const contact = driverContactCache.get(orderId);
    if (!contact?.phone) { await confirmDialog('السائق عم يشتري طلبك', 'ما فيك تلغي الطلب لحالك بهالمرحلة. احكي مع السائق وهو بيلغيه، أو تواصل مع الدعم.', 'تمام'); return; }
    const call = await confirmDialog('السائق عم يشتري طلبك', `ما فيك تلغي الطلب لحالك بهالمرحلة. اتصل بـ${contact.display_name || 'السائق'} وهو بيلغيه. ما ردّ؟ تواصل مع الدعم.`, '📞 اتصل بالسائق');
    if (call) void Linking.openURL(`tel:${contact.phone}`).catch(() => setOrderActionMessage('ما قدرنا نفتح الاتصال. اتصل بالسائق من كبسة «اتصال» بالطلب.'));
  };
  const cancelOrder = async (orderId: string, reason: string) => {
    if (!supabase) return;
    setOrderActionBusy(orderId); setOrderActionMessage(''); setCancelError('');
    const { error } = await supabase.rpc('cancel_customer_order', { p_order_id: orderId, p_reason: reason });
    setOrderActionBusy('');
    if (error && isNetworkError(error)) {
      // No answer: keep the sheet open with the reason so one more tap retries.
      setCancelError('الاتصال ضعيف وما وصلنا رد. اضغط تأكيد الإلغاء مرة ثانية؛ السبب اللي كتبته محفوظ.');
      return;
    }
    setCancelTarget(null);
    if (error) {
      setOrderActionMessage('ما قدرنا نلغي الطلب بهالمرحلة. إذا السائق بلّش يشتري، احكي معو ليلغيه، أو تواصل مع الدعم.');
      // A retry after a lost answer can land here although the first try worked: show the real state.
      void fetchCustomerOrders().then((rows) => { if (rows) applyCustomerOrders(rows); });
      return;
    }
    // Mark it cancelled right away; the list is re-read in the background.
    setOrders((current) => current.map((order) => order.id === orderId ? { ...order, status: 'cancelled' } : order));
    setOrderActionMessage('انلغى الطلب قبل إتمام الشراء.');
    void fetchCustomerOrders(true).then((rows) => { if (rows) applyCustomerOrders(rows); });
  };
  const hasAddress = !!addressId;
  const addressReadyForOrder = hasAddress;
  const orderCounts = { all: orders.length, live: orders.filter((order) => customerGroup(order.status) === 'live').length, done: orders.filter((order) => customerGroup(order.status) === 'done').length };
  // The page used to be keyed by tab, so every tab tap destroyed and rebuilt the whole customer UI,
  // including the hidden notifications inbox (6 requests + push registration each time). It now
  // stays mounted and only scrolls back to the top.
  // Cards are heavy (status track, photos, driver, report form), so 10 render first and more on demand.
  const [ordersVisible, setOrdersVisible] = useState(10);
  // Finished and cancelled orders show as one compact row; tapping opens the full card (one at a time).
  const [openFinished, setOpenFinished] = useState<string | null>(null);
  // A manual refresh keeps the list on screen; only the refresh button dims while it runs.
  const [ordersRefreshing, setOrdersRefreshing] = useState(false);
  // After 15 minutes without a driver the order card changes its message (the server also sends a notification).
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setClock(Date.now()), 60 * 1000); return () => clearInterval(timer); }, []);
  const waitedLong = (order: { delivery_quote_set_at: string | null }) => !!order.delivery_quote_set_at && clock - Date.parse(order.delivery_quote_set_at) >= 15 * 60 * 1000;
  // Pull down on any customer screen to reload orders and notifications.
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const pullRefresh = async () => {
    if (pullRefreshing) return;
    if (!online && !(await recheckBackend())) { setOrderActionMessage('التحديث يحتاج اتصالاً بالإنترنت.'); return; }
    setPullRefreshing(true);
    setNotificationsRefreshKey((value) => value + 1);
    await Promise.all([fetchCustomerOrders(), tab === 'stores' || tab === 'home' ? Promise.all([storesData.refresh(true), tab === 'stores' && openStoreId ? storesData.loadItems(openStoreId, true) : undefined]) : Promise.resolve()]).then(([rows]) => { if (rows) applyCustomerOrders(rows); }).finally(() => setPullRefreshing(false));
  };
  const bodyScrollRef = useRef<ScrollHandle>(null);
  // Where the order box sits on the home page and how tall the page's window is: the basket lands the page on the send button.
  const orderBoxRef = useRef<{ y: number; height: number } | null>(null);
  const bodyHeightRef = useRef(0);
  // the store page's category bar stays above the page while it scrolls (see sticky-slot)
  const [storeBarSlot] = useState(createStickySlot);
  useEffect(() => {
    if (tab === 'home' && scrollToSendRef.current) {
      scrollToSendRef.current = false;
      const timer = setTimeout(() => {
        // The send button closes the order box, and the box opens the page: bring the end of the box into view.
        const box = orderBoxRef.current;
        bodyScrollRef.current?.scrollTo({ y: box && bodyHeightRef.current ? Math.max(0, box.y + box.height - bodyHeightRef.current + 16) : 0, animated: true });
      }, 300);
      return () => clearTimeout(timer);
    }
    bodyScrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [tab]);
  const listedOrders = useMemo(() => { if (!olderOrders.length) return orders; const ids = new Set(orders.map((order) => order.id)); return [...orders, ...olderOrders.filter((order) => !ids.has(order.id))]; }, [orders, olderOrders]);
  const displayedOrders = notificationOrderId ? [...listedOrders].sort((left,right) => Number(right.id === notificationOrderId) - Number(left.id === notificationOrderId)) : listedOrders;
  const filteredOrders = displayedOrders.filter((order) => orderFilter === 'all' || customerGroup(order.status) === orderFilter);
  // Scrolling to the end shows 10 more cards; once the loaded ones run low the next older page loads.
  const ordersHaveOlder = orders.length >= CUSTOMER_ORDERS_PAGE && olderOrdersState !== 'end';
  const showMoreOrders = useCallback(() => {
    setOrdersVisible((count) => count + 10);
    if (ordersHaveOlder && olderOrdersState === 'idle' && filteredOrders.length <= ordersVisible + 20) void loadOlderOrders();
  }, [ordersHaveOlder, olderOrdersState, filteredOrders.length, ordersVisible, loadOlderOrders]);
  // (the scroll trigger itself sits inside the page's ScrollView, next to the «more» button below)
  const ordersScrollMore = tab === 'orders' && !ordersLoading && (filteredOrders.length > ordersVisible || (ordersHaveOlder && olderOrdersState === 'idle'));
  // The home page opens only once its first data (draft, delivery address, orders) is in, so it paints
  // once instead of loading in pieces. It never returns to the skeleton after that.
  // Each personal gift has its own key, even if the welcome popup was already seen.
  useEffect(() => {
    if (!welcomeOffer?.enabled || welcomeOffer.remaining <= 0 || !welcomeFresh.current || !homeSettled ||
        (!welcomeOffer.giftId && tab !== 'home') || confirm || addressSheet || sending || cancelTarget) return;
    let active = true;
    const key = welcomeOffer.startedAt;
    void wasWelcomeOfferSeen(userId, key).then((seen) => {
      if (!active || seen) return;
      markWelcomeOfferSeen(userId, key);
      setWelcomeOpen(true);
    });
    return () => { active = false; };
  }, [welcomeOffer, tab, homeSettled, userId, confirm, addressSheet, sending, cancelTarget]);
  const welcomeOrderIds = useMemo(() => new Set(welcomeOffer?.orderIds ?? []), [welcomeOffer]);
  /** A welcome order or personal gift: delivery is free. Known from the server list, or from a fee that is covered in full. */
  const hasFreeDelivery = (order: { id: string; delivery_fee_minor: number; loyalty_discount_minor: number }) => welcomeOrderIds.has(order.id) || isFreeDelivery(order.delivery_fee_minor, order.loyalty_discount_minor);
  const homeReady = !homeSettled && ((draftReady && (addressesDone || addressKnown || !online) && !ordersLoading) || homeTimedOut);
  if (homeReady) setHomeSettled(true);
  return <SafeAreaView style={s.safe}>
    <WelcomeOfferModal offer={welcomeOffer} visible={welcomeOpen && !confirm && !addressSheet && !sending} onClose={() => setWelcomeOpen(false)} onStart={() => { setWelcomeOpen(false); navigate('home'); }} />
    <OrderConfirmDialog freeDelivery={confirm === 'done' ? !!submittedGiftOrder && welcomeOrderIds.has(submittedGiftOrder) : !!welcomeOffer?.giftId && !pendingOrderId && !awaitingConfirm} palette={c} light={theme === 'light'} celebrate={living} phase={confirm} address={addressSummary} request={request} storeName={storeOrder?.store ?? null} photos={orderImages.length} busy={sending} busyLabel={uploadStep ? `عم نرفع الصورة ${uploadStep.index} من ${uploadStep.total}` : 'جاري إرسال طلبك'} onConfirm={() => void confirmAndSend()} onBack={() => setConfirm(null)} onChangeAddress={() => { setConfirm(null); if (multiAddresses && addressList.length) afterWindow(() => setAddressSheet('confirm')); else { setConfirmReturn(true); openAddressForm(null); } }} onFollow={() => { setConfirm(null); navigate('orders'); }} onDone={() => setConfirm(null)} />
    <AddressSheet visible={!!addressSheet} palette={c} light={theme === 'light'} addresses={addressList} selectedId={addressId}
      onPick={(id) => {
        const picked = addressList.find((row) => row.id === id);
        const back = closeAddressSheet();
        if (picked && picked.id !== addressIdRef.current) {
          if (pendingOrderId || awaitingConfirm || sending) setRequestMessage('في طلب عم ينبعت هلق. استنى ليخلص وبعدين غيّر العنوان.');
          else applyAddress(picked);
        }
        if (back && request.trim()) afterWindow(() => setConfirm('ask'));
      }}
      onEdit={(id) => { const target = addressList.find((row) => row.id === id); const back = closeAddressSheet(); if (!target) return; if (back) setConfirmReturn(true); openAddressForm(target); }}
      onAdd={() => { const back = closeAddressSheet(); if (back) setConfirmReturn(true); openAddressForm('new'); }}
      onClose={() => { const back = closeAddressSheet(); if (back && request.trim()) afterWindow(() => setConfirm('ask')); }} />
    <View accessibilityRole="main" style={{flex:1}}>
      <View style={s.header}>{(tab === 'home' || tab === 'stores') && (selectedAddress || addressesDone) ? <>
        <View style={[s.brandMark, { width: 44, height: 44 }]}><Image source={require('../../assets/images/labbayk-delivery-logo.png')} style={s.brandLogo} contentFit="contain" accessibilityLabel="شعار لَبّيك"/></View>
        <Pressable onPress={openAddressPicker} accessibilityRole="button" accessibilityLabel={selectedAddress ? `التوصيل إلى ${selectedAddress.label?.trim() || addressSummary}` : 'أضف عنوان التوصيل'} accessibilityHint={selectedAddress ? 'يفتح عناوينك لتغيير عنوان التوصيل' : undefined} style={{ flex: 1, minWidth: 0, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }}>
          <Text style={{ color: c.muted, fontSize: 11, fontWeight: '700' }}>التوصيل إلى</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, maxWidth: '100%' }}>
            <Text numberOfLines={1} style={{ color: c.text, fontSize: 15.5, fontWeight: '900', flexShrink: 1 }}>{selectedAddress ? selectedAddress.label?.trim() || addressSummary : 'أضف عنوان التوصيل'}</Text>
            <SymbolView name={{ ios: 'chevron.down', android: 'keyboard_arrow_down', web: 'keyboard_arrow_down' }} tintColor={c.muted} size={19} />
          </View>
        </Pressable>
      </> : <View style={s.brand}><View style={s.brandMark}><Image source={require('../../assets/images/labbayk-delivery-logo.png')} style={s.brandLogo} contentFit="contain" accessibilityLabel="شعار لَبّيك"/></View><View><Text style={s.brandName}>لَبّيك</Text><Text style={s.brandTag}>اطلب، والباقي علينا.</Text></View></View>}<View style={s.headerActions}><Pressable onPress={() => navigate('notifications')} accessibilityRole="button" accessibilityLabel={notificationCount > 0 ? `التنبيهات، ${notificationCount} غير مقروء` : 'التنبيهات'} style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center', marginLeft: 6 }}><Wiggle on={living} count={notificationCount}><SymbolView name={{ ios: notificationCount > 0 ? 'bell.badge.fill' : 'bell.fill', android: notificationCount > 0 ? 'notifications_active' : 'notifications', web: notificationCount > 0 ? 'notifications_active' : 'notifications' }} tintColor={notificationCount > 0 ? c.primary : c.text} size={21} /></Wiggle>{notificationCount > 0 ? <View style={[s.navigationNotificationBadge, { top: -4, right: undefined, left: -4, backgroundColor: '#FF4D4D', borderColor: c.background }]}><Text style={[s.navigationNotificationBadgeText, { color: '#FFFFFF' }]}>{notificationCount > 99 ? '99+' : notificationCount}</Text></View> : null}</Pressable></View></View>
      <MyStoreOrdersBar state={shopOrders} theme={theme} onOpen={() => setShopOrdersOpen(true)} />
      <StickySlotProvider slot={storeBarSlot}><View style={{flex:1}}>
      <KeyboardScroll ref={bodyScrollRef} style={s.bodyScroll} contentContainerStyle={s.content} onLayout={(event) => { bodyHeightRef.current = event.nativeEvent.layout.height; }} scrollEventThrottle={tab === 'stores' ? 32 : undefined} refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={() => void pullRefresh()} tintColor={c.primary} colors={[c.primary]} progressBackgroundColor={c.surface} />}>
      <StaggeredSections instant transitionKey={`${tab}-${tab === 'orders' && ordersLoading ? 'loading' : 'ready'}`}>
      {tab === 'stores' ? <EntranceSection transitionKey={tab}><StoresFlow stores={storesData.stores} loading={storesData.loading} failed={storesData.failed} online={online} theme={theme} openStoreId={openStoreId} onOpenStore={openStoreFromList} lines={linesForOpenStore} onAddLine={addStoreLine} onAddCustomLine={addCustomStoreLine} onRefresh={() => void storesData.refresh(true)} onLoadItems={storesData.loadItems} onAnywhere={() => navigate('home')} scrollRef={bodyScrollRef} focusItemId={storeFocus && storeFocus.storeId === openStoreId ? storeFocus.itemId : null} /></EntranceSection> : tab === 'addresses' ? <EntranceSection transitionKey={tab}><AddressBook key={addressFormTarget === 'new' ? 'new' : addressFormTarget?.id ?? 'current'} userId={userId} onBack={goBack} returnOnSave={confirmReturn || multiAddresses} multi={multiAddresses} addNew={addressFormTarget === 'new'} seedPhone={addressFormTarget === 'new' ? selectedAddress?.contact_phone ?? '' : ''} canDelete={addressList.length > 1} backLabel={`العودة إلى ${tabHistory[tabHistory.length - 1] === 'profile' ? 'حسابي' : 'الرئيسية'}`} initialAddress={addressFormTarget === 'new' ? null : addressFormTarget ?? selectedAddress} onAddressSaved={(address, replacedId) => {
        const saved = savedAddressOf(address);
        const kept = addressList.filter((row) => row.id !== saved.id);
        saveAddressBook(replacedId && kept.some((row) => row.id === replacedId) ? kept.map((row) => row.id === replacedId ? saved : row) : [...kept, saved]);
        // A new address becomes the one in use; an edited one only if it already was.
        if (!multiAddresses || !replacedId || !addressIdRef.current || replacedId === addressIdRef.current) applyAddress(saved);
      }} onAddressDeleted={(deletedId, nextId) => {
        const list = addressList.filter((row) => row.id !== deletedId);
        saveAddressBook(list);
        if (addressIdRef.current === deletedId) { const next = list.find((row) => row.id === nextId) ?? list[0]; if (next) applyAddress(next); }
      }} /></EntranceSection> : tab === 'home' && !homeSettled ? <CustomerHomeSkeleton /> : tab === 'home' ? <>
      {tab === 'home' && showArrival && arrivalOrder && <DeliveryArrivalCard deliveredAt={arrivalOrder.delivered_at} online={online} onPress={() => { setSeenArrivals((ids) => [...ids, arrivalOrder.id]); setNotificationOrderId(arrivalOrder.id); navigate('orders'); }} />}
      {tab === 'home' && countdownOrder && <DeliveryCountdownCard acceptedAt={countdownOrder.accepted_at} status={countdownOrder.status} online={online} onPress={() => { setOrderFilter('live'); navigate('orders'); }} />}
      {tab === 'home' && !countdownOrder && activeCustomerOrders.length > 0 && <Pressable onPress={() => { setOrderFilter('live'); navigate('orders'); }} accessibilityRole="button" accessibilityLabel={activeCustomerOrders.length === 1 ? `${shopStageLabel(activeCustomerOrders[0]) ?? bannerLabels[activeCustomerOrders[0].status] ?? 'طلبك جارٍ'}. تتبّع الطلب` : `لديك ${activeCustomerOrders.length} طلبات جارية. عرض`} style={{ backgroundColor: c.surface, borderColor: '#3F6A2E', borderWidth: 1, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 10, gap: 8, marginBottom: 10 }}>
        <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 9 }}>
          <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: '#B7FF30', shadowColor: '#B7FF30', shadowOpacity: 0.6, shadowRadius: 5, shadowOffset: { width: 0, height: 0 } }} />
          <Text style={{ flex: 1, color: c.text, fontSize: 14, fontWeight: '900', textAlign: 'right' }}>{activeCustomerOrders.length === 1 ? (shopStageLabel(activeCustomerOrders[0]) ?? bannerLabels[activeCustomerOrders[0].status] ?? 'طلبك جارٍ') : `لديك ${activeCustomerOrders.length} طلبات جارية`}</Text>
          <Text style={{ color: c.primary, fontSize: 12, fontWeight: '900' }}>{activeCustomerOrders.length === 1 ? 'تتبّع ‹' : 'عرض ‹'}</Text>
        </View>
        {activeCustomerOrders.length === 1 ? <View style={{ flexDirection: 'row-reverse', gap: 4 }}>{trackSteps.map((label, index) => { const current = trackIndex(activeCustomerOrders[0].status); return <View key={label} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: index <= current && current >= 0 ? '#B7FF30' : c.border, opacity: index === current ? 0.65 : 1 }} />; })}</View>
          : activeCustomerOrders.slice(0, 2).map((order) => <View key={order.id} style={{ flexDirection: 'row-reverse', justifyContent: 'space-between', gap: 8 }}><Text numberOfLines={1} style={{ flex: 1, color: c.muted, fontSize: 12.5, textAlign: 'right' }}>{splitPickup(order.request_text).body}</Text><Text style={{ color: c.text, fontSize: 12.5, fontWeight: '800' }}>{shopStageLabel(order) ?? bannerLabels[order.status] ?? orderStatus[order.status] ?? order.status}</Text></View>)}
      </Pressable>}
      <WelcomeOfferStrip offer={welcomeOffer} light={theme === 'light'} onPress={() => setWelcomeOpen(true)} />
      {closed && <DeliveryClosedBanner light={theme === 'light'} title={closed.title} detail={closed.detail} />}
      {/* The shops open the page as a small strip, then the order box: writing what you want is the nearest thing to the phone call people are used to. */}
      <StoreCirclesRow stores={storesData.stores} loading={storesData.loading} theme={theme} onOpenStore={(id) => { setStoreFocus(null); setOpenStoreId(id); navigate('stores'); }} onSeeAll={() => { setOpenStoreId(null); navigate('stores'); }} compact />
      <View onLayout={(event) => { orderBoxRef.current = { y: event.nativeEvent.layout.y, height: event.nativeEvent.layout.height }; }} style={{ marginTop: 23, marginBottom: closed ? 20 : 0 }}>
      <View pointerEvents={sending ? 'none' : 'auto'} style={[s.formCard, sending && { opacity: 0.45 }]}><View style={s.formHeader}>{hasPhotoTiles ? null : <View style={{ width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(183,255,48,0.1)', borderWidth: 1, borderColor: 'rgba(183,255,48,0.28)' }}><SymbolView name={{ ios: 'bag', android: 'shopping_bag', web: 'shopping_bag' }} tintColor="#B7FF30" size={15}/></View>}<View style={s.formHeaderCopy}><Text numberOfLines={1} style={[s.formTitle, hasPhotoTiles && { fontSize: narrowPhone ? 14 : 16 }]}>شو بدك نجيبلك؟</Text></View>{orderImages.length === 0 && !preparingPhotos ? <Pressable onPress={() => void pickOrderImages()} disabled={sending || awaitingConfirm} hitSlop={8} accessibilityRole="button" accessibilityLabel="إضافة صورة" style={{ flexDirection: 'row', alignItems: 'center', gap: 5, height: 32, paddingHorizontal: 11, borderRadius: 11, borderWidth: 1, borderColor: c.border, backgroundColor: c.raised }}><SymbolView name={{ ios: 'camera.fill', android: 'photo_camera', web: 'photo_camera' }} tintColor={c.primary} size={15}/><Text style={{ color: c.text, fontSize: 12.5, fontWeight: '800' }}>صورة</Text></Pressable> : <View style={{ flexDirection: 'row', alignItems: 'center', gap: narrowPhone ? 5 : 7 }}>
            {/* Attached photos sit in this same row as small tiles, so adding one does not push the send button down. A tap on a tile removes it. */}
            {orderImages.map((image, index) => <Pressable key={image.id} onPress={() => removeOrderImage(image.id)} disabled={sending || !!pendingOrderId || awaitingConfirm} hitSlop={3} accessibilityRole="button" accessibilityLabel={`حذف الصورة ${index + 1}`} style={{ width: photoTile, height: photoTile, borderRadius: 11, borderWidth: 1, borderColor: c.border, backgroundColor: c.raised ?? 'rgba(255,255,255,0.05)', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
              {image.uri ? <Image source={{ uri: image.uri }} cachePolicy="none" style={{ width: '100%', height: '100%' }} contentFit="cover" accessibilityLabel={`صورة ${index + 1} من الطلب`}/> : <Text accessibilityLabel={image.uploaded ? 'مرفقة' : 'أعد الاختيار'} style={{ fontSize: 15 }}>{image.uploaded ? '🖼️' : '⚠️'}</Text>}
              {image.uploaded ? <View style={{ position: 'absolute', bottom: 2, right: 2, width: 13, height: 13, borderRadius: 7, backgroundColor: '#52D5A0', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#06210F', fontSize: 8, fontWeight: '900' }}>✓</Text></View> : null}
              {!(sending || !!pendingOrderId || awaitingConfirm) ? <View style={{ position: 'absolute', top: 2, left: 2, width: 15, height: 15, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(11,20,17,0.82)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)' }}><Text style={{ color: '#FFFFFF', fontSize: 8, fontWeight: '900' }}>✕</Text></View> : null}
            </Pressable>)}
            {preparingPhotos ? <View accessibilityRole="progressbar" accessibilityLabel="عم نجهّز الصور" style={{ width: photoTile, height: photoTile, borderRadius: 11, borderWidth: 1, borderColor: c.border, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator size="small" color="#B7FF30" /></View> : null}
            {!preparingPhotos && orderImages.length > 0 && orderImages.length < 3 ? <Pressable onPress={() => void pickOrderImages()} disabled={sending || awaitingConfirm} hitSlop={3} style={{ width: photoTile, height: photoTile, borderRadius: 11, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#5F7A3E', alignItems: 'center', justifyContent: 'center' }} accessibilityRole="button" accessibilityLabel="إضافة صورة"><Text style={{ color: theme === 'dark' ? c.primary : c.accent, fontSize: 20, lineHeight: 24, fontWeight: '400' }}>＋</Text></Pressable> : null}
          </View>}</View>{draftSaveError ? <Text style={s.formMessage}>تعذّر حفظ المسودة على هذا الجهاز.</Text> : null}
        {storeOrder ? <View accessibilityRole="summary" style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12, padding: 10, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(183,255,48,0.35)', backgroundColor: 'rgba(183,255,48,0.1)' }}>{(() => { const orderStore = storesData.stores?.find((candidate) => candidate.id === storeOrder.storeId); return orderStore ? <StoreLogoBadge store={orderStore} theme={theme} /> : <Text style={{ fontSize: 22 }}>🛍️</Text>; })()}<View style={{ flex: 1, minWidth: 0 }}><Text style={{ color: c.text, fontSize: 13, fontWeight: '900' }}>طلب من {storeOrder.store}</Text><Text numberOfLines={2} style={{ color: c.muted, fontSize: 11.5, lineHeight: 18 }}>{storeOrder.summary}</Text></View><Pressable disabled={sending || !!pendingOrderId || awaitingConfirm} onPress={() => dropStoreOrder()} hitSlop={6} accessibilityRole="button" accessibilityLabel="إلغاء الطلب من المحل" style={{ width: 32, height: 32, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(11,20,17,0.8)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)' }}><Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '900' }}>✕</Text></Pressable></View> : null}
        <Animated.View style={living ? [s.formSection, { transform: [{ translateX: shakeX }] }] : s.formSection}><TextInput editable={draftReady && !pendingOrderId && !awaitingConfirm} value={request} onChangeText={changeRequestText} maxLength={4000} multiline textAlignVertical="top" placeholder="مثال: ربطة خبز، كيلو بندورة، وعلبة حليب." placeholderTextColor="#809087" onFocus={() => setFocusedField('request')} onBlur={() => setFocusedField((current) => current === 'request' ? null : current)} style={[s.input,s.orderRequestInput,fieldBorder(request.trim().length > 0)]} accessibilityLabel="اكتب تفاصيل طلبك" /></Animated.View>
      </View>
      <DeliveryPriceNote narrow={narrowPhone} palette={c} strong={theme === 'dark' ? c.primary : c.accent} offer={delivery.status?.timeOffer ?? null} free={!!welcomeOffer?.enabled && welcomeOffer.remaining > 0} dimmed={sending} />
      <Pressable disabled={sending || preparingPhotos || !draftReady || !online || (closedForNewOrder && hasAddress)} onPress={() => { if (!hasAddress) { openAddressForm(null); return; } if (pendingOrderId || awaitingConfirm) { void submitOrder(); return; } askBeforeSending(); }} style={[s.submit, (sending || preparingPhotos || !draftReady || !online || (closedForNewOrder && hasAddress))&&s.disabled]} accessibilityRole="button">{sending ? <View style={{ flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'center', gap: 10 }}><Text style={s.submitText}>{uploadStep ? `عم نرفع الصورة ${uploadStep.index} من ${uploadStep.total}` : 'جاري إرسال طلبك'}</Text><ActivityIndicator color="#0B1411" /></View> : <Text style={s.submitText}>{!hasAddress?'إضافة عنوان تسليم':!online?'بانتظار الاتصال':preparingPhotos?'عم نجهّز الصور…':pendingOrderId?'إكمال رفع الصور وإرسال الطلب':awaitingConfirm?'أعد الإرسال':closed?closed.button:'إرسال الطلب'}</Text>}</Pressable>
      </View>
      {closed ? null : <OrderByVoice palette={c} />}
      {delivery.status?.homeDeals
        ? <HomeDeals stores={storesData.stores} theme={theme} deliveryOffer={delivery.status.timeOffer ?? null} onOpen={(storeId, itemId) => { setStoreFocus({ storeId, itemId }); setOpenStoreId(storeId); navigate('stores'); }} />
        : <HomeSaleCard stores={storesData.stores} theme={theme} deliveryOffer={delivery.status?.timeOffer ?? null} onOpen={(storeId, itemId) => { setStoreFocus({ storeId, itemId }); setOpenStoreId(storeId); navigate('stores'); }} />}
      <HomeTopOrdered top={delivery.status?.topOrdered ?? null} stores={storesData.stores} theme={theme} onOpen={(storeId, itemId) => { setStoreFocus({ storeId, itemId }); setOpenStoreId(storeId); navigate('stores'); }} />
      <ShamTripTeaser palette={c} light={theme === 'light'} />
      </> : tab === 'orders' ? <View style={s.orderPage}><StaggeredSections transitionKey={`${tab}-orders`}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4, marginBottom: 2 }}>
          <View><Text style={s.accountPageTitle}>طلباتي</Text></View>
          <Pressable onPress={async () => { if (ordersLoading || ordersRefreshing) return; if (!online && !(await recheckBackend())) { setOrderActionMessage('التحديث يحتاج اتصالاً بالإنترنت.'); return; } setNotificationsRefreshKey((value) => value + 1); setOrdersRefreshing(true); void fetchCustomerOrders().then((rows) => { if (rows) { applyCustomerOrders(rows); setOrderActionMessage('تم تحديث الطلبات.'); } else setOrderActionMessage('ما قدرنا نحدّث الطلبات. جرّب مرة ثانية.'); }).finally(() => setOrdersRefreshing(false)); }} accessibilityRole="button" accessibilityLabel="تحديث الطلبات والتنبيهات" accessibilityState={{ busy: ordersRefreshing }} style={[s.ordersRefreshButton, ordersRefreshing && { opacity: 0.5 }]}>
            <SymbolView name={{ios:'arrow.clockwise',android:'refresh',web:'refresh'}} tintColor={c.primary} size={19}/>
          </Pressable>
        </View>
        <View style={{ flexDirection: 'row', gap: 4, marginVertical: 10, padding: 4, borderRadius: 18, borderWidth: 1, borderColor: c.border, backgroundColor: c.raised }}>
          {([['all', 'الكل'], ['live', 'جارية'], ['done', 'مسلّمة']] as const).map(([key, label]) => { const on = orderFilter === key; return <Pressable key={key} onPress={() => { setOrderFilter(key); setOrdersVisible(10); }} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ flex: 1, minWidth: 0, minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 5, borderRadius: 14, backgroundColor: on ? '#B7FF30' : 'transparent' }}><Text numberOfLines={1} style={{ color: on ? '#0B1411' : c.muted, fontSize: 12.5, fontWeight: '800' }}>{label}</Text><View style={{ minWidth: 22, height: 22, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: on ? 'rgba(11,20,17,0.12)' : c.surface }}><Text style={{ color: on ? '#0B1411' : c.muted, fontSize: 10.5, fontWeight: '900' }}>{orderCounts[key]}</Text></View></Pressable>; })}
        </View>
        {ordersAreStale && <View style={s.offlineOrders}>
          <Text style={s.offlineOrdersTitle}>{ordersSyncedAt ? 'بيانات محفوظة وقديمة للعرض فقط' : 'ما في نسخة محفوظة من طلباتك'}</Text>
          <Text style={s.offlineOrdersCopy}>{ordersSyncedAt ? 'آخر مزامنة ' + shortDateTimeFormatter.format(new Date(ordersSyncedAt)) + ' · الموافقات والإلغاء تحتاج اتصال.' : 'اتصل بالإنترنت حتى نحمّل أحدث حالة لطلباتك.'}</Text>
          {online && <Pressable disabled={ordersRefreshing} onPress={() => { if (ordersRefreshing) return; setOrdersRefreshing(true); void fetchCustomerOrders().then((rows) => { if (rows) applyCustomerOrders(rows); else setOrderActionMessage('ما قدرنا نحدّث الطلبات. تأكد من الاتصال وجرّب مرة ثانية.'); }).finally(() => setOrdersRefreshing(false)); }} accessibilityRole="button" accessibilityState={{ busy: ordersRefreshing }} style={[s.retryOrdersButton, ordersRefreshing && { opacity: 0.6 }]}>
            {ordersRefreshing ? <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 8 }}><ActivityIndicator size="small" color={c.primary} /><Text style={s.retryOrdersText}>عم نحدّث…</Text></View> : <Text style={s.retryOrdersText}>تحديث الطلبات ↻</Text>}
          </Pressable>}
        </View>}
        {!ordersLoading && orders.length > 0 && filteredOrders.length === 0 && <View style={s.empty}>
          <Text style={s.emptyMark}>≋</Text>
          <Text style={s.emptyTitle}>{orderFilter === 'live' ? 'ما عندك طلبات جارية حالياً' : 'ما عندك طلبات مسلّمة لحد الآن'}</Text>
          <Text style={s.emptyCopy}>اختَر فلتر ثاني أو اعرض كل طلباتك.</Text>
          <Pressable onPress={() => setOrderFilter('all')} style={s.profileAction} accessibilityRole="button"><Text style={s.profileActionText}>عرض كل الطلبات</Text></Pressable>
        </View>}
        <CancelReasonSheet target={cancelTarget} busy={!!orderActionBusy} warning={cancelError || undefined} onClose={() => { setCancelTarget(null); setCancelError(''); }} onConfirm={(reason) => cancelTarget && void cancelOrder(cancelTarget.id, reason)} />
        {ordersLoading ? <OrdersSkeleton styles={s} /> : orders.length ? filteredOrders.slice(0, ordersVisible).map((order) => { const group = customerGroup(order.status); const done = group === 'done'; const cancelled = group === 'cancelled'; const hasDriver = !!order.driver_id && !cancelled && !['searching', 'requested', 'quoted'].includes(order.status);
          const finished = group !== 'live';
          const expanded = !finished || openFinished === order.id || order.id === notificationOrderId;
          if (!expanded) {
            const title = splitPickup(order.request_text).body;
            const total = (order.purchase_amount_minor ?? 0) + order.delivery_fee_minor - order.loyalty_discount_minor;
            return <Pressable key={order.id} onPress={() => setOpenFinished(order.id)} accessibilityRole="button" accessibilityState={{ expanded: false }} accessibilityLabel={`${cancelled ? 'طلب ملغي' : 'طلب منتهي'}: ${title}. اضغط لعرض التفاصيل`} style={{ flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 60, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 18, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface, marginBottom: 9 }}>
              <View style={{ width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: cancelled ? 'rgba(255,138,138,0.16)' : 'rgba(82,213,160,0.16)' }}><Text style={{ color: cancelled ? '#FF8A8A' : c.accent, fontSize: 16, fontWeight: '900' }}>{cancelled ? '✕' : '✓'}</Text></View>
              <View style={{ flex: 1, minWidth: 0 }}><Text numberOfLines={1} style={{ color: c.text, fontSize: 14.5, fontWeight: '800', textAlign: 'right' }}>{title}</Text>{cancelled && <Text numberOfLines={1} style={{ color: c.muted, fontSize: 12, textAlign: 'right' }}>{shortDateTimeFormatter.format(new Date(order.created_at))}</Text>}</View>
              {cancelled ? <View style={{ backgroundColor: '#451E21', borderRadius: 11, paddingHorizontal: 10, minHeight: 26, justifyContent: 'center' }}><Text style={{ color: '#FF8A8A', fontSize: 12, fontWeight: '900' }}>ملغي</Text></View> : <Text style={{ color: c.text, fontSize: 14, fontWeight: '900' }}>{poundsText(total)}</Text>}
              <View style={{ minHeight: 30, paddingHorizontal: 11, borderRadius: 15, borderWidth: 1, borderColor: '#3D5A45', backgroundColor: '#1F2E24', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#B7FF30', fontSize: 12, fontWeight: '800' }}>التفاصيل</Text></View>
            </Pressable>;
          }
          return <View key={order.id} style={{ backgroundColor: c.surface, borderColor: order.id === notificationOrderId ? '#B7FF30' : group === 'live' ? '#3F6A2E' : c.border, borderWidth: order.id === notificationOrderId ? 2 : 1, borderRadius: 22, padding: 14, gap: 11, marginBottom: 11 }}>
          {order.id === notificationOrderId && <Text style={s.notificationOrderLabel}>الطلب المرتبط بهذا الإشعار</Text>}
          {finished && <Pressable disabled={openFinished !== order.id} onPress={() => setOpenFinished(null)} accessibilityRole="button" accessibilityLabel="طيّ التفاصيل" style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}>
            <View style={{ width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: cancelled ? 'rgba(255,138,138,0.16)' : 'rgba(82,213,160,0.16)' }}><Text style={{ color: cancelled ? '#FF8A8A' : c.accent, fontSize: 16, fontWeight: '900' }}>{cancelled ? '✕' : '✓'}</Text></View>
            <View style={{ flex: 1, minWidth: 0 }}><Text numberOfLines={2} style={{ color: c.text, fontSize: 14.5, fontWeight: '800', textAlign: 'right' }}>{splitPickup(order.request_text).body}</Text>{cancelled && <Text numberOfLines={1} style={{ color: c.muted, fontSize: 12, textAlign: 'right' }}>{shortDateTimeFormatter.format(new Date(order.created_at))} · #{order.id.slice(0, 6)}</Text>}</View>
            {cancelled ? <View style={{ backgroundColor: '#451E21', borderRadius: 11, paddingHorizontal: 10, minHeight: 26, justifyContent: 'center' }}><Text style={{ color: '#FF8A8A', fontSize: 12, fontWeight: '900' }}>ملغي</Text></View> : <Text style={{ color: c.text, fontSize: 14, fontWeight: '900' }}>{poundsText((order.purchase_amount_minor ?? 0) + order.delivery_fee_minor - order.loyalty_discount_minor)}</Text>}
            {openFinished === order.id ? <View style={{ minHeight: 30, paddingHorizontal: 11, borderRadius: 15, borderWidth: 1, borderColor: '#3D5A45', backgroundColor: '#1F2E24', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#B7FF30', fontSize: 12, fontWeight: '800' }}>إخفاء</Text></View> : null}
          </Pressable>}
          {!finished && <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: cancelled ? '#451E21' : done ? c.raised : '#26391C', borderRadius: 12, paddingHorizontal: 11, minHeight: 28 }}><Text style={{ color: cancelled ? '#FF8A8A' : done ? c.accent : '#B7FF30', fontSize: 12.5, fontWeight: '900' }}>{done ? '✅ ' : ''}{shopStageLabel(order) ?? orderStatus[order.status] ?? order.status}</Text></View>
            <Text style={{ color: c.muted, fontSize: 11.5 }}>{shortDateTimeFormatter.format(new Date(order.created_at))} · #{order.id.slice(0, 6)}</Text>
          </View>}
          {!finished && <View style={{ flexDirection: 'row', gap: 11, alignItems: 'flex-start' }}>
            {!ordersAreStale && <AdminOrderThumb orderId={order.id} />}
            {(() => { const body = ordersAreStale ? 'تفاصيل الطلب تظهر عند رجوع الاتصال.' : splitPickup(order.request_text).body; const long = !ordersAreStale && (body.split('\n').length > 3 || body.length > 110);
              const plain = long ? <CollapsibleOrderText body={body} /> : <Text numberOfLines={3} style={{ color: c.text, fontSize: 15, fontWeight: '800', lineHeight: 23, textAlign: 'right' }}>{body}</Text>;
              return <View style={{ flex: 1, minWidth: 0 }}>{ordersAreStale ? plain : <OrderItemRows body={body} expandAfter={3} plainTotal extraLabel="ملاحظتك">{plain}</OrderItemRows>}</View>; })()}
          </View>}
          {!cancelled && <OrderTrack status={order.status} />}
          {(!finished || storeInfo[order.id]?.status === 'rejected') && storeInfo[order.id] ? (() => { const info = storeInfo[order.id]; const shop = storesData.stores?.find((store) => store.id === info.storeId); const name = shop?.name ?? 'المحل';
            // The shop takes no part in the order: the driver who accepts it buys it there. («rejected» is only on orders from before that.)
            // A shop whose owner answers its orders: the order waits for him, he accepts with a price and a time, or he
            // apologises and the administrators decide (the order is then still open).
            const rejected = info.status === 'rejected' ? (cancelled ? `اعتذر عن طلبك وانلغى${info.reason ? `. السبب: ${info.reason}` : ''}.` : `اعتذر عن طلبك${info.reason ? `. السبب: ${info.reason}` : ''}. الإدارة عم تشوف حل وبتخبرك.`) : null;
            const waitingShop = info.status === 'new' && order.status === 'quoted' && !order.driver_id;
            const shopAccepted = (info.status === 'preparing' || info.status === 'ready') && info.price !== null && !['purchased', 'delivering'].includes(order.status);
            const shopLine = waitingShop ? 'بعتنا طلبك للمحل، وبس يأكّد بيوصلك إشعار بالسعر والوقت.' : shopAccepted ? `سعر الطلب ${poundsText(info.price ?? 0)} ل.س · ${info.status === 'ready' ? 'الطلب جاهز' : info.prep ? `جاهز خلال ${info.prep} دقيقة` : 'عم يتجهّز'}` : null;
            const lead = waitingShop ? 'بانتظار تأكيد المحل' : shopAccepted && !order.driver_id ? 'المحل قبل طلبك' : info.status === 'picked' || ['purchased', 'delivering'].includes(order.status) ? 'السائق استلم طلبك من' : ['accepted', 'assigned', 'shopping', 'awaiting_approval'].includes(order.status) ? 'السائق بيشتري طلبك من' : 'طلبك من';
            return <View style={{ backgroundColor: c.raised, borderColor: c.border, borderWidth: 1, borderRadius: 14, padding: 11, gap: 9 }}>
              <View accessible accessibilityLabel={rejected ? `${name} ${rejected}` : `${lead} ${name}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}>
                {shop ? <StoreLogoBadge store={shop} theme={theme} size={44} /> : <View style={{ width: 44, height: 44, borderRadius: 13, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 20 }}>🏪</Text></View>}
                <View style={{ flex: 1, minWidth: 0 }}>
                  {rejected ? null : <Text style={{ color: c.muted, fontSize: 11.5, fontWeight: '800', lineHeight: 18, textAlign: 'right' }}>{lead}</Text>}
                  <Text style={{ color: c.text, fontSize: 14.5, fontWeight: '900', lineHeight: 22, textAlign: 'right' }}>{name}</Text>
                  {rejected ? <Text style={{ color: '#FF8A8A', fontSize: 12.5, fontWeight: '800', lineHeight: 20, textAlign: 'right' }}>{rejected}</Text> : null}
                  {!rejected && shopLine ? <Text style={{ color: c.muted, fontSize: 12.5, fontWeight: '800', lineHeight: 20, textAlign: 'right' }}>{shopLine}</Text> : null}
                </View>
              </View>
            </View>; })() : null}
          {order.status === 'searching' && <View style={{ backgroundColor: waitedLong(order) ? 'rgba(240,204,131,0.12)' : c.raised, borderColor: waitedLong(order) ? '#C98A2B' : c.border, borderWidth: 1, borderRadius: 14, padding: 11, gap: 3 }}>
            <Text style={{ color: waitedLong(order) ? '#F0CC83' : c.text, fontSize: 13.5, fontWeight: '900', textAlign: 'right' }}>{waitedLong(order) ? 'لسا ما لقينا سائق' : shopPreparing(order) === 'ready' ? 'طلبك جاهز عند المحل' : shopPreparing(order) ? 'طلبك عم يتجهّز عند المحل' : 'عم ندور على سائق لطلبك'}</Text>
            <Text style={{ color: c.muted, fontSize: 12.5, lineHeight: 20, textAlign: 'right' }}>{waitedLong(order) ? 'مرّ وقت وما لقينا سائق متاح. فيك تنتظر شوي أو تلغي الطلب، وفريقنا عم يتابعه.' : shopPreparing(order) ? 'وبهالوقت عم نأمّن سائق يوصّلو لعندك. رح يوصلك إشعار أول ما يقبله سائق.' : 'فيك تنتظر أو تلغي الطلب بأي وقت. رح يوصلك إشعار أول ما يقبله سائق.'}</Text>
          </View>}
          {hasDriver && <CustomerDriverRow orderId={order.id} status={order.status} userId={userId} />}
          {done && !ordersAreStale ? <View style={{ backgroundColor: c.raised, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 4 }}>
            {([['رقم الطلب', `#${order.id.slice(0, 6)}`, false], ['وقت التوصيل', order.delivered_at ? `${notificationTimeFormatter.format(new Date(order.delivered_at))}${(order.delivered_at ? Math.max(1, Math.round((Date.parse(order.delivered_at) - Date.parse(order.created_at)) / 60000)) : null) ? ` · خلال ${(order.delivered_at ? Math.max(1, Math.round((Date.parse(order.delivered_at) - Date.parse(order.created_at)) / 60000)) : null)} دقيقة` : ''}` : '—', false], ['مبلغ المشتريات', poundsText(order.purchase_amount_minor ?? 0), false], ...(order.loyalty_discount_minor > 0 ? [['أجرة التوصيل قبل الخصم', poundsText(order.delivery_fee_minor), false] as const, [hasFreeDelivery(order) ? 'هدية لَبّيك: توصيل ببلاش' : 'خصم على التوصيل', '− ' + poundsText(order.loyalty_discount_minor), false] as const, ['أجرة التوصيل بعد الخصم', poundsText(order.delivery_fee_minor - order.loyalty_discount_minor), false] as const] : [['أجرة التوصيل', poundsText(order.delivery_fee_minor), false] as const]), ['المجموع', poundsText((order.purchase_amount_minor ?? 0) + order.delivery_fee_minor - order.loyalty_discount_minor) + ' ل.س', true], ] as const).map(([label, value, strong], index) => <View key={label} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, borderTopWidth: index ? 1 : 0, borderTopColor: c.border }}><Text style={{ color: strong ? c.text : c.muted, fontSize: 13, fontWeight: strong ? '900' : '500' }}>{label}</Text><Text style={{ color: c.text, fontSize: 13, fontWeight: strong ? '900' : '800' }}>{value}</Text></View>)}
          </View> : cancelled && !order.driver_id ? <Text style={{ color: c.muted, fontSize: 12.5, textAlign: 'right' }}>ما انحسبت عليك أي أجرة توصيل.</Text> :
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1, backgroundColor: c.raised, borderColor: c.border, borderWidth: 1, borderRadius: 14, paddingVertical: 7, paddingHorizontal: 11 }}><Text style={{ color: c.muted, fontSize: 11.5, textAlign: 'right' }}>{hasFreeDelivery(order) ? 'أجرة التوصيل · هدية لَبّيك' : order.loyalty_discount_minor > 0 ? 'أجرة التوصيل بعد الخصم' : 'أجرة التوصيل'}</Text><Text style={{ color: hasFreeDelivery(order) && !ordersAreStale ? (theme === 'light' ? '#2F6A12' : c.primary) : c.text, fontSize: 14, fontWeight: '900', textAlign: 'right' }}>{ordersAreStale ? '—' : hasFreeDelivery(order) ? 'ببلاش 🎁' : order.delivery_quote_set_at ? poundsText(order.delivery_fee_minor - order.loyalty_discount_minor) + ' ل.س' : 'قيد التحديد'}</Text></View>
            {order.purchase_amount_minor !== null ? <View style={{ flex: 1, backgroundColor: c.raised, borderColor: c.border, borderWidth: 1, borderRadius: 14, paddingVertical: 7, paddingHorizontal: 11 }}><Text style={{ color: c.muted, fontSize: 11.5, textAlign: 'right' }}>مبلغ المشتريات</Text><Text style={{ color: c.text, fontSize: 14, fontWeight: '900', textAlign: 'right' }}>{ordersAreStale ? '—' : poundsText(order.purchase_amount_minor ?? 0) + ' ل.س'}</Text></View> : null}
          </View>}
          {/* What the customer hands the driver, once: purchases + delivery − any discount. */}
          {!done && !cancelled && !ordersAreStale && order.purchase_amount_minor !== null && order.delivery_quote_set_at ? <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, backgroundColor: c.raised, borderColor: c.border, borderWidth: 1, borderRadius: 14, paddingVertical: 9, paddingHorizontal: 11 }}>
            <Text style={{ color: c.muted, fontSize: 12.5, fontWeight: '800' }}>المجموع</Text>
            <Text style={{ color: c.text, fontSize: 16, fontWeight: '900' }}>{poundsText(order.purchase_amount_minor + order.delivery_fee_minor - Math.min(order.delivery_fee_minor, order.loyalty_discount_minor))} ل.س</Text>
          </View> : null}
          {cancelled && !storeInfo[order.id] && !parseOrderText(order.request_text).items.length && !ordersAreStale ? <Pressable onPress={() => { draftDirty.current = true; setRequest(splitPickup(order.request_text).body); setOpenFinished(null); navigate('home'); }} accessibilityRole="button" style={{ minHeight: 44, borderRadius: 14, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#0B1411', fontSize: 14, fontWeight: '900' }}>🔁 اطلب مرة ثانية</Text></Pressable> : null}
          {done && !ordersAreStale ? <ReceiptButton customer data={{ id: order.id, createdAt: order.created_at, deliveredAt: order.delivered_at ?? null, deliveryProofPath: order.delivery_proof_path ?? null, request: order.request_text, address: null, purchase: order.purchase_amount_minor, fee: order.delivery_fee_minor, feeDiscount: order.loyalty_discount_minor, collected: null, note: null, driverName: driverContactCache.get(order.id)?.display_name, storeName: storeInfo[order.id] ? storesData.stores?.find((store) => store.id === storeInfo[order.id].storeId)?.name : undefined }} /> : null}
          {done && !ordersAreStale && order.delivery_proof_path !== null && <AdminImageStrip orderId={order.id} bucket="delivery-proofs" proofPath={order.delivery_proof_path} emptyText="ما في صورة تسليم لهذا الطلب." compact />}
          {/* While the driver is buying the button stays, but it says to call the driver: he (or the administration) cancels. */}
          {order.status === 'shopping' && order.purchase_amount_minor === null && !ordersAreStale ? <Pressable onPress={() => void askDriverToCancel(order.id)} style={s.cancelOrder} accessibilityRole="button"><Text style={s.cancelOrderText}>إلغاء الطلب</Text></Pressable> : null}
          {['requested','quoted','searching','accepted','assigned','awaiting_approval'].includes(order.status) && <Pressable disabled={orderActionBusy === order.id || !online || ordersAreStale} onPress={() => setCancelTarget({ id: order.id, label: `طلب #${order.id.slice(0, 6)} · ${splitPickup(order.request_text).body}` })} style={[s.cancelOrder, (orderActionBusy === order.id || !online || ordersAreStale) && s.disabled]} accessibilityRole="button"><Text style={s.cancelOrderText}>{orderActionBusy === order.id ? 'عم نلغي الطلب…' : 'إلغاء الطلب'}</Text></Pressable>}
          <SupportIssueForm orderId={order.id} status={order.status} disabled={ordersAreStale} userId={userId} compactLink/>
        </View>; }) : <View style={s.empty}>
          <Text style={s.emptyMark}>≋</Text>
          <Text style={s.emptyTitle}>{ordersAreStale ? 'ما في طلبات محفوظة للعرض' : 'ما عندك طلبات حالياً'}</Text>
          <Text style={s.emptyCopy}>{ordersAreStale ? 'اتصل بالإنترنت حتى نحمّل أحدث حالة.' : 'أول طلب إلك رح يظهر هون.'}</Text>
          <Pressable onPress={() => navigate('home')} style={s.profileAction} accessibilityRole="button"><Text style={s.profileActionText}>ابدأ طلب جديد <Text style={s.submitArrow}>←</Text></Text></Pressable>
        </View>}
        <OnScrollEnd onEnd={showMoreOrders} enabled={ordersScrollMore} />
        {!ordersLoading && (filteredOrders.length > ordersVisible || ordersHaveOlder) ? <Pressable disabled={olderOrdersState === 'loading'} onPress={showMoreOrders} accessibilityRole="button" accessibilityState={{ busy: olderOrdersState === 'loading' }} style={[s.retryOrdersButton, { flexDirection: 'row', gap: 8 }]}>{olderOrdersState === 'loading' && filteredOrders.length <= ordersVisible ? <><ActivityIndicator size="small" color={c.primary} /><Text style={s.retryOrdersText}>عم نحمّل الأقدم…</Text></> : <Text style={s.retryOrdersText}>{filteredOrders.length > ordersVisible ? `عرض المزيد (${filteredOrders.length - ordersVisible})` : 'عرض الطلبات الأقدم'}</Text>}</Pressable> : null}
      </StaggeredSections></View> : tab === 'notifications' ? <View style={s.profilePage}><View style={[s.accountIntro, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}><Text style={s.accountPageTitle}>التنبيهات</Text><Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="رجوع" style={[s.backNavigation, { alignSelf: 'auto', marginBottom: 0 }]}><Text style={s.backNavigationText}>رجوع</Text></Pressable></View></View> : tab === 'profile-edit' ? <View style={s.profilePage}><StaggeredSections transitionKey={`${tab}-edit`}>
        <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:8}}><Text style={[s.pageTitle,{flex:1}]}>تعديل الملف الشخصي</Text><Pressable onPress={() => navigate('profile')} style={[s.backNavigation,{alignSelf:'auto',marginBottom:0,marginLeft:12}]} accessibilityRole="button" accessibilityLabel="العودة إلى حسابي"><Text style={s.backNavigationText}>رجوع</Text></Pressable></View>
        <View style={s.profileCard}>
          {showDriverFlow&&<View style={s.accountRoleTag}><Text style={s.accountRoleTagText}>متقدم لمساحة السائق</Text></View>}
          <View style={{ marginTop: 12 }}><LoginEmailCard palette={c} /></View>
          <View style={{ marginTop: 12 }}><LoginPhoneCard palette={c} /></View>
          <Text style={s.label}>اسم صاحب الحساب</Text>
          <TextInput value={profileNameDraft} onChangeText={setProfileNameDraft} maxLength={120} placeholder="اكتب اسمك" placeholderTextColor="#839188" textAlign="right" style={s.field} accessibilityLabel="اسم صاحب الحساب"/>
          <Pressable disabled={profileBusy} onPress={() => void saveProfile()} style={[s.saveAddress, profileBusy && s.disabled]} accessibilityRole="button"><Text style={s.saveAddressText}>{profileBusy ? 'عم نحفظ…' : 'حفظ التعديلات'}</Text></Pressable>
        </View>
      </StaggeredSections></View> : <View style={s.profilePage}><StaggeredSections transitionKey={`${tab}-profile`}>
        <View style={s.accountIntro}><Text style={s.accountPageTitle}>حسابي</Text>
          <MyStoreCard userId={userId} cardStyle={[s.profileSectionCard, { marginTop: 14 }]} buttonStyle={s.saveAddress} buttonTextStyle={s.saveAddressText} textColor={c.text} mutedColor={c.muted} raisedColor={c.raised} onOpen={() => setMyStoreOpen(true)} onShopFound={pokeShopOrders} ordersCount={shopOrders.waiting + shopOrders.working} onOpenOrders={shopOrders.enabled ? () => setShopOrdersOpen(true) : undefined} />
        </View>
        <View style={s.profileSectionCard}>
          <View style={s.profileSectionHeading}><Text style={s.profileSectionTitle}>الملف الشخصي</Text></View>
          <View style={s.profileIdentityRow}>
            <View style={s.profileIdentityCopy}>{showDriverFlow&&<View style={s.accountRoleTag}><Text style={s.accountRoleTagText}>متقدم لمساحة السائق</Text></View>}<Text style={s.profileIdentityName} numberOfLines={2}>{profileName || 'حساب لَبّيك'}</Text><Text style={s.profileEmail} numberOfLines={1}>{ltrText(email)}</Text></View>
          </View>
          <Pressable onPress={() => { setProfileNameDraft(profileName); navigate('profile-edit'); }} style={[s.profileSectionAction,s.profileSectionActionPrimary]} accessibilityRole="button"><Text style={[s.profileSectionActionText,s.profileSectionActionTextPrimary]}>تعديل الملف الشخصي</Text><SymbolView name={{ ios: 'pencil', android: 'edit', web: 'edit' }} tintColor={theme === 'light' ? '#17210F' : c.background} size={17}/></Pressable>
        </View>
        <View style={s.profileSectionCard}>
          <View style={[s.profileSectionHeading,{flexDirection:'row'}]}><Text style={[s.profileSectionTitle,{flex:0}]}>عنوان التوصيل</Text><View style={s.profileHeadingIcon}><SymbolView name={{ ios: 'mappin.and.ellipse', android: 'location_on', web: 'location_on' }} tintColor={c.primary} size={21}/></View></View>
          {selectedAddress ? <View style={s.profileAddressSummary}><Text style={s.profileAddressName}>{selectedAddress.label}</Text><Text style={s.profileAddressLine}>{selectedAddress.neighborhood}، {selectedAddress.city}</Text><Text style={s.profileAddressLine}>{selectedAddress.street}{selectedAddress.building ? '، بناء ' + selectedAddress.building : ''}</Text><View style={{marginTop:8,paddingTop:8,borderTopWidth:1,borderTopColor:c.border}}><Text style={s.profileAddressLine}>رقم التواصل</Text><Text style={[s.profileAddressPhone,{marginTop:3,fontSize:14,writingDirection:'ltr',textAlign:'left'}]}>{ltrPhone(selectedAddress.contact_phone)}</Text></View></View> : <View style={s.profileAddressEmpty}><Text style={s.profileAddressEmptyTitle}>ما أضفت عنوان توصيل بعد</Text><Text style={s.profileAddressLine}>أضف عنوانك حتى يصير إرسال الطلب أسرع.</Text></View>}
          <Pressable onPress={openAddressPicker} style={[s.profileSectionAction, s.profileSectionActionPrimary]} accessibilityRole="button"><Text style={[s.profileSectionActionText, s.profileSectionActionTextPrimary]}>{!selectedAddress ? 'إضافة عنوان توصيل' : multiAddresses ? 'تغيير أو إضافة عنوان' : 'تعديل العنوان'}</Text><SymbolView name={{ ios: 'pencil', android: 'edit', web: 'edit' }} tintColor={theme === 'light' ? '#17210F' : c.background} size={17}/></Pressable>
        </View>
        {inviteToken && !driverStatus ? <DriverApplicationFlow key={inviteToken} userId={userId} initialToken={inviteToken} knownStatus={driverStatus}/> : <DriverJoinCard theme={theme} userId={userId} status={driverStatus} online={online} defaultName={profileName} onApplied={() => onDriverApplied?.()}/>}
        <View style={s.profileSectionCard}><View style={[s.profileSectionHeading,{flexDirection:'row'}]}><Text style={[s.profileSectionTitle,{flex:0}]}>المظهر</Text><View style={s.profileHeadingIcon}><SymbolView name={{ios:'circle.lefthalf.filled',android:'contrast',web:'contrast'}} tintColor={c.primary} size={21}/></View></View><Pressable onPress={onToggleTheme} accessibilityRole="switch" accessibilityState={{checked:theme==='dark'}} accessibilityLabel={theme === 'dark' ? 'تفعيل الوضع الفاتح' : 'تفعيل الوضع الداكن'} style={{minHeight:58,flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:8}}><View style={s.profileThemeCopy}><Text style={s.profileThemeTitle}>الوضع {theme === 'dark' ? 'الداكن' : 'الفاتح'}</Text><Text style={s.profileThemeHint}>التبديل إلى الوضع {theme === 'dark' ? 'الفاتح' : 'الداكن'}</Text></View><View style={{width:52,height:30,borderRadius:15,backgroundColor:theme==='dark'?'#779C38':c.border,justifyContent:'center'}}><View style={{position:'absolute',left:theme==='dark'?25:3,top:3,width:24,height:24,borderRadius:12,backgroundColor:'#F5F5F5'}}/></View></Pressable></View>
        <PushStatusCard userId={userId} hiddenOnAndroid />
        <AppExtrasSection theme={theme} role="customer" onShowGuide={onShowGuide}/>
        <LegalLinksSection theme={theme}/>
        <Pressable onPress={onSignOut} style={[s.profileLogout,{marginTop:64,borderColor:c.border}]} accessibilityRole="button"><SymbolView name={{ ios: 'rectangle.portrait.and.arrow.right', android: 'logout', web: 'logout' }} tintColor={c.muted} size={19}/><Text style={[s.profileLogoutText,{color:c.muted}]}>تسجيل الخروج</Text></Pressable>
        <Text style={s.versionStamp}>{buildStamp}</Text>
      </StaggeredSections></View>}
      </StaggeredSections>
      <View style={tab === 'notifications' ? undefined : s.hidden}>
        <NotificationInbox userId={userId} refreshKey={notificationsRefreshKey} standalone={tab === 'notifications'} active={tab === 'notifications'} onUnreadCountChange={setNotificationCount} onOpenOrder={(orderId, eventType) => {
          // a message about the account's own shop opens «طلبات المحل»: that order is not in «طلباتي»
          if (eventType ? SHOP_OWNER_EVENTS.has(eventType) : !!shopOrders.feed?.orders.some((order) => order.id === orderId)) { pokeShopOrders(); setShopOrdersOpen(true); return; }
          setNotificationOrderId(orderId); navigate('orders');
        }}/>
      </View>
      </KeyboardScroll>
      <StickySlotHost slot={storeBarSlot}/>
      </View></StickySlotProvider>
      {tab === 'stores' && openStoreObj && openStoreObj.itemsReady !== false ? <StoreBasket store={openStoreObj} lines={linesForOpenStore} theme={theme} onContinue={continueStoreOrder} onCancel={() => setStoreCart({ storeId: null, lines: [] })} onChangeLine={(id, delta) => changeStoreLine(openStoreObj, id, delta)} onRemoveLine={(id) => removeStoreLine(openStoreObj, id)} onSetLineNote={(id, note) => setStoreLineNote(openStoreObj, id, note)} /> : null}
      <View onLayout={(event) => setFooterHeight(Math.round(event.nativeEvent.layout.height))}><CustomerFooter tab={tab} previousTab={tabHistory[tabHistory.length - 1]} notificationCount={notificationCount} activeOrders={activeCustomerOrders.length} theme={theme} navigate={navigate} shopTab={shopOrders.enabled} shopWaiting={shopOrders.waiting} shopOpen={shopOrdersOpen} onOpenShop={openShopOrders} onCloseShop={closeShopOrders} /></View>
      <StoreCelebration event={celebration} />
      {living ? <FlyLayer /> : null}
      {shopOrdersOpen ? <MyStoreOrdersPage state={shopOrders} theme={theme} onClose={closeShopOrders} bottomInset={footerHeight} /> : null}
      {myStoreOpen ? <MyStorePage userId={userId} theme={theme} onClose={() => setMyStoreOpen(false)} onChanged={(storeId) => { void storesData.refresh(true); void storesData.loadItems(storeId, true); }} /> : null}
    </View>
  </SafeAreaView>;
}

function useInternetAvailable() {
  const network = useNetworkState();
  const [backendHealth, setBackendHealth] = useState<BackendHealth>(getBackendHealth);
  useEffect(() => subscribeBackendHealth(setBackendHealth), []);
  // While the network state is still resolving (undefined) assume online so pages don't flash an offline warning.
  // A successful Supabase response is stronger evidence than Android's occasionally stale reachability flag.
  return (network.isConnected !== false && network.isInternetReachable !== false)
    || backendHealth === 'reachable'
    || backendHealth === 'degraded';
}

function OrderImageGallery({ orderId, bucket = 'order-images', label = 'صور الطلب', defaultOpen = false, hideWhenEmpty = false }: { orderId: string; bucket?: 'order-images' | 'delivery-proofs'; label?: string; defaultOpen?: boolean; hideWhenEmpty?: boolean }) {
  const { colors: tc, styles: s } = useMobileTheme();
  const online = useInternetAvailable();
  const [expanded, setExpanded] = useState(defaultOpen);
  const [selected, setSelected] = useState<CachedImage | null>(null);
  const images = useOrderImages(bucket, orderId, expanded);
  const loading = expanded && images === null && online;
  const urls = images ?? [];
  // Drivers see the photos section only when the order has photos: nothing while it loads, nothing when there are none.
  if (hideWhenEmpty && (loading || (images !== null && images.length === 0))) return null;
  return <View style={s.orderGallery}>
    <Pressable onPress={() => setExpanded((current) => !current)} accessibilityRole="button" accessibilityState={{ expanded }} style={{ minHeight: 46, flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 13, borderRadius: 15, borderWidth: 1.5, borderColor: tc.border, backgroundColor: tc.surface }}>
      <Text style={{ color: tc.text, fontSize: 13.5, fontWeight: '800' }}>📷 {label}</Text><Text style={{ color: tc.primary, fontSize: 12.5, fontWeight: '900' }}>{expanded ? 'إخفاء ⌃' : 'عرض ⌄'}</Text>
    </Pressable>
    {expanded && (loading ? <ActivityIndicator color={c.primary}/> : urls.length ? <View style={s.uploadedPhotoList}>{urls.map((image) => <Pressable key={image.key} onPress={() => setSelected(image)} accessibilityRole="button" accessibilityLabel="فتح صورة الطلب"><Image source={{ uri: image.url, cacheKey: image.key }} cachePolicy="memory-disk" transition={120} style={s.orderGalleryImage} contentFit="cover" accessibilityLabel="صورة من الطلب"/></Pressable>)}</View> : <Text style={s.orderGalleryTitle}>{online ? 'ما في صور مرفقة بهالطلب.' : 'الاتصال مطلوب لعرض الصور.'}</Text>)}
    <Modal visible={selected !== null} transparent animationType="fade" onRequestClose={() => setSelected(null)}><Pressable onPress={() => setSelected(null)} style={{flex:1,alignItems:'center',justifyContent:'center',padding:18,backgroundColor:'rgba(0,0,0,0.94)'}}><Text style={{position:'absolute',top:54,right:20,color:'#fff',fontSize:16,fontWeight:'800'}}>إغلاق ✕</Text>{selected?<Image source={{uri:selected.url,cacheKey:selected.key}} cachePolicy="memory-disk" style={{width:'100%',height:'82%'}} contentFit="contain" accessibilityLabel="صورة الطلب بالحجم الكامل"/>:null}</Pressable></Modal>
  </View>;
}

function NetworkStatusBanner() {
  const { colors: c } = useMobileTheme();
  const insets = useSafeAreaInsets();
  const online = useInternetAvailable();
  const [backendHealth, setBackendHealth] = useState<BackendHealth>(getBackendHealth);
  useEffect(() => subscribeBackendHealth(setBackendHealth), []);
  // While the app thinks it is offline, quietly ask the backend again every 15 s so it recovers by
  // itself (a stale Android reachability flag would otherwise keep the banner until a restart).
  // The same when the server could not be reached: on a screen that sends nothing by itself (the
  // sign-in screen) the banner would otherwise stay after the connection is back.
  const waiting = !online || backendHealth === 'unreachable';
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => { void recheckBackend(); }, 15_000);
    return () => clearInterval(timer);
  }, [waiting]);
  // Short, calm wording: the person needs to know the app is fine and will recover by itself.
  const message = !online
    ? 'النت مقطوع حالياً. تطبيقك بيضل شغّال، وبيتحدّث لحاله أول ما يرجع الاتصال.'
    : backendHealth === 'unreachable'
      ? 'ما قدرنا نوصل للخدمة هلأ. عم نعيد المحاولة تلقائياً.'
      : backendHealth === 'degraded'
        ? 'الاتصال ضعيف شوي. إذا تأخّرت البيانات، اسحب الشاشة لتحدّثها.'
        : '';
  if (!message) return null;
  const light = c.background === lightPalette.background;
  // Sits below the status bar (not under it) and stays out of the way: one slim, soft line.
  return <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ paddingTop: insets.top, backgroundColor: light ? '#EEF3F8' : '#16222B' }}>
    <View style={{ flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: light ? '#D3DEE9' : '#27394A' }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: light ? '#6C8CAE' : '#80CAFF' }} />
      <Text style={{ color: light ? '#3C5873' : '#B9D9F2', textAlign: 'center', fontSize: 12, lineHeight: 18, flexShrink: 1 }}>{message}</Text>
    </View>
  </View>;
}

/** Swipe inward from the left or right screen edge to go back one step, with an arrow that follows the finger. */
function EdgeSwipeBack({ enabled, onBack, children }: { enabled: boolean; onBack: () => void; children: ReactNode }) {
  const { width } = useWindowDimensions();
  const EDGE = 28; const TRIGGER = 72;
  const start = useRef<{ x: number; y: number; side: 'left' | 'right' } | null>(null);
  const active = useRef(false);
  const [progress] = useState(() => new Animated.Value(0));
  const [side, setSide] = useState<'left' | 'right'>('left');
  const inwardOf = (x: number) => { const s = start.current; return s ? (s.side === 'left' ? x - s.x : s.x - x) : 0; };
  const reset = () => { start.current = null; if (active.current) { active.current = false; Animated.timing(progress, { toValue: 0, duration: 140, useNativeDriver: true }).start(); } };
  const shift = progress.interpolate({ inputRange: [0, 1], outputRange: side === 'left' ? [-46, 10] : [46, -10] });
  return <View
    style={{ flex: 1, overflow: 'hidden' }}
    onTouchStart={(event) => {
      const touch = event.nativeEvent.touches[0];
      if (!enabled || event.nativeEvent.touches.length !== 1 || !touch) { start.current = null; return; }
      const x = touch.pageX;
      start.current = x <= EDGE ? { x, y: touch.pageY, side: 'left' } : x >= width - EDGE ? { x, y: touch.pageY, side: 'right' } : null;
    }}
    onTouchEnd={() => { if (!active.current) start.current = null; }}
    onMoveShouldSetResponderCapture={(event) => {
      const s = start.current;
      if (!enabled || !s) return false;
      const inward = inwardOf(event.nativeEvent.pageX);
      const dy = Math.abs(event.nativeEvent.pageY - s.y);
      if (inward > 12 && inward > dy * 1.5) { active.current = true; setSide(s.side); return true; }
      return false;
    }}
    onResponderTerminationRequest={() => false}
    onResponderMove={(event) => progress.setValue(Math.max(0, Math.min(1, inwardOf(event.nativeEvent.pageX) / TRIGGER)))}
    onResponderRelease={(event) => {
      const done = active.current && inwardOf(event.nativeEvent.pageX) >= TRIGGER;
      reset();
      if (done) onBack();
    }}
    onResponderTerminate={reset}
  >
    {children}
    <Animated.View pointerEvents="none" style={{ position: 'absolute', top: '45%', [side]: 0, width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(11,20,17,0.9)', borderWidth: 1, borderColor: '#B7FF30', alignItems: 'center', justifyContent: 'center', opacity: progress, transform: [{ translateX: shift }], zIndex: 9000 }}>
      <Text style={{ color: '#B7FF30', fontSize: 26, fontWeight: '900', lineHeight: 30 }}>{side === 'left' ? '‹' : '›'}</Text>
    </Animated.View>
  </View>;
}

export default function HomeScreen() {
  const { invite: rawInvite, openOrder: rawOpenOrder } = useLocalSearchParams<{ invite?: string | string[]; openOrder?: string | string[] }>();
  const router = useRouter();
  const exitPromptOpen = useRef(false);
  const internalBackActionRef = useRef<(() => boolean) | null>(null);
  const registerInternalBackAction = useCallback((action: (() => boolean) | null) => { internalBackActionRef.current = action; }, []);
  const inviteFromLink = Array.isArray(rawInvite) ? rawInvite[0] : rawInvite;
  const openOrderId = Array.isArray(rawOpenOrder) ? rawOpenOrder[0] : rawOpenOrder;
  const [inviteToken, setInviteToken] = useState('');
  const [session, setSession] = useState<Session | null>(null);
  // Signing in often means leaving for the SMS code: a new app version never takes over in the middle of it.
  useAppUpdateHold('signed-out', !session);
  // The password screen: after an email recovery code, or after an SMS code (to make a password).
  const [passwordStep, setPasswordStep] = useState<PasswordStep | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const passwordRecovery = passwordStep === 'recovery' || (!!passwordStep && !!session);
  const [ready, setReady] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  // Theme and skeleton shape are read before the first skeleton draws: no dark flash, no wrong shape.
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [bootShell, setBootShell] = useState<BootShell>('app');
  const colors = theme === 'light' ? lightPalette : tokens.color;
  const styles = useMemo(() => stylesForTheme(styleDefinitions as unknown as Record<string, Record<string, unknown>>, theme), [theme]);
  const themeContext = useMemo(() => ({ colors, styles }), [colors, styles]);
  useEffect(() => { setConfirmTheme(theme); }, [theme]);
  const applyTheme = useCallback((nextTheme: 'dark' | 'light') => {
    setTheme(nextTheme);
    void AsyncStorage.setItem(mobileThemeKey, nextTheme).catch(() => {});
  }, []);
  const promptExit = useCallback(() => {
    if (exitPromptOpen.current) return;
    exitPromptOpen.current = true;
    void confirmDialog('مغادرة التطبيق؟', 'هل تريد الخروج من تطبيق لبّيك؟', 'مغادرة', {
      cancelLabel: 'بقاء',
      danger: true,
      theme,
    }).then((shouldExit) => {
      if (shouldExit) BackHandler.exitApp();
    }).finally(() => { exitPromptOpen.current = false; });
  }, [theme]);
  useEffect(() => {
    if (Platform.OS !== 'android' || !ready || !session || passwordRecovery || signingOut) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (internalBackActionRef.current?.()) return true;
      // Let Expo Router handle real route history; ask only when back would exit the app.
      if (router.canGoBack()) return false;
      promptExit();
      return true;
    });
    return () => subscription.remove();
  }, [ready, session?.user.id, passwordRecovery, signingOut, router, promptExit]);
  useEffect(() => {
    let active = true;
    void AsyncStorage.multiGet([mobileThemeKey, bootShellKey, resumePointKey]).then(([[, savedTheme], [, savedShell], [, savedPlace]]) => {
      // After a new app version took over by itself, each role's screen opens on the tab it was on.
      loadResumePoint(savedPlace);
      if (!active) return;
      if (savedTheme === 'light') setTheme('light');
      if (savedShell === 'admin') setBootShell('admin');
    }).catch(() => {}).finally(() => { if (active) setPrefsLoaded(true); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (typeof document !== 'undefined') { document.documentElement.dataset.theme = theme; document.documentElement.style.colorScheme = theme; }
  }, [theme]);
  useEffect(() => {
    if (!inviteFromLink) return;
    if (/^[a-f0-9]{64}$/i.test(inviteFromLink)) setInviteToken(inviteFromLink.toLowerCase());
    void router.replace('/');
  }, [inviteFromLink, router]);
  useEffect(() => {
    if (!supabase) { setReady(true); return; }
    const authClient = supabase;
    let active = true;
    let resolved = false;
    let authEventResolvedSession = false;
    const readyTimeout = setTimeout(() => { if (active) setReady(true); }, 5000);
    const authErrorCode = (error: unknown) => {
      const value = error as { code?: unknown; status?: unknown; name?: unknown } | null;
      return {
        code: typeof value?.code === 'string' ? value.code : typeof value?.name === 'string' ? value.name : 'unknown',
        status: typeof value?.status === 'number' ? value.status : undefined,
      };
    };
    const { data: { subscription } } = authClient.auth.onAuthStateChange((event, value) => {
      if (!active) return;
      // INITIAL_SESSION(null) is not proof that a saved session is gone: Auth can
      // emit it when a refresh cannot finish yet (for example, while offline).
      // A real SIGNED_OUT or a non-empty session event is authoritative.
      if (value) {
        authEventResolvedSession = true;
        console.info('[auth-diagnostic]', JSON.stringify({ event, platform: Platform.OS, hasSession: true }));
        setSession(value);
      } else if (event === 'SIGNED_OUT') {
        authEventResolvedSession = true;
        console.info('[auth-diagnostic]', JSON.stringify({ event, platform: Platform.OS, hasSession: false }));
        setSession(null);
      } else if (event !== 'INITIAL_SESSION') {
        console.info('[auth-diagnostic]', JSON.stringify({ event, platform: Platform.OS, hasSession: false }));
      }
      if (event === 'PASSWORD_RECOVERY') setPasswordStep('recovery');
    });
    const appStateSubscription = Platform.OS === 'web' ? null : AppState.addEventListener('change', (state) => {
      if (state === 'active') void authClient.auth.startAutoRefresh();
      else void authClient.auth.stopAutoRefresh();
    });
    if (Platform.OS !== 'web' && AppState.currentState === 'active') void authClient.auth.startAutoRefresh();
    else if (Platform.OS !== 'web' && AppState.currentState !== null) void authClient.auth.stopAutoRefresh();
    // Open instantly from the session saved on the device; getSession() (which may need the network
    // to refresh an expired token) confirms or replaces it below.
    const storedSessionPromise = readStoredSession().then((stored) => {
      if (active && stored && !resolved && !authEventResolvedSession) { setSession(stored); setReady(true); }
      return stored;
    }).catch(() => null);
    void authClient.auth.getSession()
      .then(async ({ data, error }) => {
        resolved = true;
        if (!active || authEventResolvedSession) return;
        if (error) {
          const cached = await storedSessionPromise;
          console.warn('[auth-diagnostic]', JSON.stringify({ event: 'session_restore_failed', platform: Platform.OS, ...authErrorCode(error), hasCachedSession: !!cached }));
          if (active && !authEventResolvedSession && cached) setSession(cached);
          return;
        }
        if (data.session) {
          setSession(data.session);
          return;
        }
        // A delayed empty getSession result must not overwrite a session received
        // from Auth events or the secure device cache while startup was in flight.
        const cached = await storedSessionPromise;
        if (active && !authEventResolvedSession) setSession(cached);
      })
      .catch(async (error: unknown) => {
        // Temporary auth/network failures must not discard a session saved on this device.
        const stored = await storedSessionPromise;
        const diagnostic = authErrorCode(error);
        console.warn('[auth-diagnostic]', JSON.stringify({ event: 'session_restore_threw', platform: Platform.OS, ...diagnostic, hasCachedSession: !!stored }));
        if (active && !authEventResolvedSession && stored) setSession(stored);
      })
      .finally(() => { clearTimeout(readyTimeout); if (active) setReady(true); });
    return () => { active = false; clearTimeout(readyTimeout); subscription.unsubscribe(); appStateSubscription?.remove(); };
  }, []);
  const screen = !supabaseConfigured
    ? <AuthScreen inviteToken={inviteToken || undefined} theme={theme} />
    : !prefsLoaded
      ? <View style={{ flex: 1, backgroundColor: colors.background }} />
    : !ready
      ? <BootSkeleton shell={bootShell} />
      : passwordStep === 'recovery'
        ? <PasswordRecoveryScreen onDone={() => setPasswordStep(null)} theme={theme} />
      : !session
        ? <AuthScreen inviteToken={inviteToken || undefined} theme={theme} onPasswordStep={setPasswordStep} />
      : passwordStep
        ? <PasswordRecoveryScreen kind={passwordStep} onDone={() => setPasswordStep(null)} onSignOut={() => { setPasswordStep(null); void supabase?.auth.signOut({ scope: 'local' }); }} theme={theme} />
      : <SignedInHome bootShell={bootShell} userId={session.user.id} email={session.user.email || loginPhoneLabel(session.user.phone)} accountCreatedAt={session.user.created_at} inviteToken={inviteToken || undefined} openOrderId={openOrderId} onRegisterBackAction={registerInternalBackAction} onSignOut={async () => {
          // Show progress right away and never wait more than a few seconds on a weak connection.
          const upTo = (task: Promise<unknown>, ms: number) => Promise.race([task, new Promise((resolve) => setTimeout(resolve, ms))]);
          setSigningOut(true);
          try {
            await upTo(Promise.allSettled([clearCustomerOrderDraft(session.user.id), clearCustomerOrdersSnapshot(session.user.id), clearDriverOrdersSnapshot(session.user.id), unregisterPushNotifications(session.user.id), Image.clearDiskCache(), Image.clearMemoryCache(), clearUserCache(session.user.id), Promise.resolve().then(() => forgetKeptOrderPhotos(session.user.id))]), 4000);
            clearImageCaches();
            // This phone only: the plain call ends the account's login on every device, which threw the
            // same account out of its other phones the moment one of them signed out.
            await supabase?.auth.signOut({ scope: 'local' });
          } finally { setSigningOut(false); }
        }} theme={theme} onToggleTheme={() => applyTheme(theme === 'dark' ? 'light' : 'dark')} />;
  return <MobileThemeContext.Provider value={themeContext}><ToastProvider theme={theme}><View style={{ flex: 1, backgroundColor: colors.background }}><NetworkStatusBanner /><EdgeSwipeBack enabled={!!session && !passwordRecovery && !signingOut} onBack={() => { if (!internalBackActionRef.current?.() && !router.canGoBack()) promptExit(); }}>{screen}</EdgeSwipeBack>{signingOut ? <View accessibilityRole="progressbar" accessibilityLabel="جاري تسجيل الخروج" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 14, backgroundColor: 'rgba(11,20,17,0.88)', zIndex: 9999 }}><ActivityIndicator size="large" color="#B7FF30" /><Text style={{ color: '#EEF3EE', fontSize: 16, fontWeight: '800' }}>جاري تسجيل الخروج…</Text></View> : null}</View><PhotoPickerHost theme={theme} /></ToastProvider></MobileThemeContext.Provider>;
}

const styleDefinitions = {
  driverOrderTabs:{flexDirection:'row',gap:6,marginTop:12,marginBottom:8,padding:6,borderRadius:22,borderWidth:1,borderColor:c.border,backgroundColor:c.raised},driverOrderTab:{flex:1,minWidth:0,minHeight:58,flexDirection:'row-reverse',alignItems:'center',gap:7,paddingHorizontal:9,borderRadius:12,backgroundColor:'transparent',borderWidth:1,borderColor:'transparent'},driverOrderTabSelected:{backgroundColor:c.primary,borderColor:c.primary},driverOrderTabIcon:{width:30,height:30,borderRadius:10,alignItems:'center',justifyContent:'center',backgroundColor:c.surface},driverOrderTabIconSelected:{backgroundColor:'#17210F'},driverOrderTabCopy:{flex:1,minWidth:0},driverOrderTabTitle:{color:c.text,fontSize:13,fontWeight:'900',textAlign:'right'},driverOrderTabTitleSelected:{color:'#17210F'},driverOrderTabHint:{color:c.muted,fontSize:10.5,textAlign:'right',marginTop:3},driverOrderTabHintSelected:{color:'#385616'},driverOrderTabCount:{minWidth:23,height:23,paddingHorizontal:6,borderRadius:12,alignItems:'center',justifyContent:'center',backgroundColor:c.surface,color:c.primary,fontSize:11,fontWeight:'900',textAlign:'center'},driverOrderTabCountSelected:{backgroundColor:'#17210F',color:c.primary},
  driverIncomingCard:{padding:16,marginTop:10,marginBottom:12,borderRadius:22,backgroundColor:c.surface,borderWidth:1,borderColor:c.border},driverActiveCard:{padding:15,marginTop:10,marginBottom:12,borderRadius:18,backgroundColor:c.surface,borderWidth:1,borderColor:c.border},driverIncomingTop:{flexDirection:'row-reverse',alignItems:'center',justifyContent:'space-between',gap:10},driverFeeHighlight:{alignItems:'flex-end'},driverFeeLabel:{color:c.muted,fontSize:11,textAlign:'right'},driverFeeValue:{color:c.primary,fontSize:23,fontWeight:'900',textAlign:'right',marginTop:2},driverOfferRequest:{color:c.text,fontSize:14,lineHeight:22,fontWeight:'700',textAlign:'right',marginTop:12},driverOfferDestination:{marginTop:13,paddingVertical:4,paddingRight:12,marginRight:8,borderRightWidth:2,borderStyle:'dashed',borderRightColor:c.border},driverOfferSectionTitle:{flexDirection:'row-reverse',alignItems:'center',gap:6},driverDestinationAddress:{color:c.text,fontSize:12,fontWeight:'700',lineHeight:19,textAlign:'right',marginTop:6},driverOfferBudget:{marginTop:9,paddingHorizontal:12,paddingVertical:10,borderRadius:13,backgroundColor:c.raised},driverOfferExpiryRow:{flexDirection:'row-reverse',alignItems:'center',gap:6,marginTop:9},driverOrdersHint:{flexDirection:'row-reverse',alignItems:'center',gap:9,marginTop:10,marginBottom:16,padding:11,borderRadius:13,backgroundColor:c.raised,borderWidth:1,borderColor:c.border},driverOrdersHintText:{flex:1,color:c.text,fontSize:11,lineHeight:18,textAlign:'right'},driverActiveHead:{flexDirection:'row-reverse',alignItems:'center',justifyContent:'space-between',gap:9},driverStatusChip:{maxWidth:'62%',paddingHorizontal:10,paddingVertical:6,borderRadius:12,backgroundColor:c.raised,borderWidth:1,borderColor:c.border},driverStatusChipText:{color:c.primary,fontSize:10,fontWeight:'800',textAlign:'center'},driverOrderFacts:{flexDirection:'row-reverse',gap:8,marginTop:12},driverOrderFact:{flex:1,minWidth:0,padding:11,borderRadius:13,backgroundColor:c.raised,borderWidth:1,borderColor:c.border},driverOrderFactLabel:{color:c.muted,fontSize:10,textAlign:'right'},driverOrderFactValue:{color:c.text,fontSize:12,fontWeight:'900',textAlign:'right',marginTop:4},driverWaitNotice:{marginTop:12,padding:12,borderRadius:13,backgroundColor:'#352D1D',borderWidth:1,borderColor:'#826B39'},driverWaitTitle:{color:'#F5D98F',fontSize:12,fontWeight:'900',textAlign:'right'},driverWaitCopy:{color:'#E4D4AA',fontSize:11,lineHeight:18,textAlign:'right',marginTop:4},driverEmptyIcon:{width:46,height:46,borderRadius:15,alignItems:'center',justifyContent:'center',backgroundColor:c.raised,marginBottom:4},
  driverIdentityRow:{flexDirection:'row-reverse',alignItems:'center',gap:14,paddingBottom:16,borderBottomWidth:1,borderBottomColor:c.border},driverIdentityAvatar:{width:82,height:82,flexShrink:0,overflow:'hidden',alignItems:'center',justifyContent:'center',borderRadius:41,borderWidth:2.5,borderColor:c.primary,backgroundColor:c.raised},driverIdentityCopy:{flex:1,minWidth:0,alignItems:'flex-start',gap:5},driverRoleTag:{paddingHorizontal:9,paddingVertical:4,borderRadius:10,backgroundColor:c.raised,borderWidth:1,borderColor:c.border},driverRoleTagText:{color:c.primary,fontSize:10,fontWeight:'900'},driverIdentityName:{color:c.text,fontSize:18,fontWeight:'900',textAlign:'right'},driverIdentityEmail:{width:'100%',color:c.muted,fontSize:12,textAlign:'right',writingDirection:'ltr'},driverIdentityFacts:{flexDirection:'row-reverse',gap:9,marginTop:14},driverIdentityFact:{flex:1,minWidth:0,padding:12,borderRadius:13,backgroundColor:c.raised,borderWidth:1,borderColor:c.border},driverIdentityFactLabel:{color:c.muted,fontSize:10,textAlign:'right'},driverIdentityFactValue:{color:c.text,fontSize:12,fontWeight:'800',textAlign:'right',marginTop:5},
  ordersIntroCard:{padding:17,borderRadius:22,borderWidth:1,borderColor:c.border,backgroundColor:c.surface},ordersEyebrowLine:{flexDirection:'row-reverse',alignItems:'center',gap:7},ordersEyebrowDot:{width:8,height:8,borderRadius:4,backgroundColor:c.primary},
  addressEyebrow:{color:c.muted,fontSize:10,fontWeight:'700',textAlign:'right'},addressChangeButton:{minWidth:88,minHeight:38,flexShrink:0,flexDirection:'row-reverse',alignItems:'center',justifyContent:'center',gap:5,paddingHorizontal:12,borderRadius:12,backgroundColor:'#B7FF30',borderWidth:1,borderColor:'#A3E51E'},
  notificationItemHeading:{flexDirection:'row-reverse',alignItems:'center',justifyContent:'space-between',gap:8},notificationUnreadPill:{minHeight:21,alignItems:'center',justifyContent:'center',paddingHorizontal:8,borderRadius:11,backgroundColor:c.raised,borderWidth:1,borderColor:c.border},notificationUnreadPillText:{color:c.primary,fontSize:10,fontWeight:'900'},
  formHeader:{flexDirection:'row',alignItems:'center',gap:10,paddingBottom:10,borderBottomWidth:1,borderBottomColor:'#33473b'},formStep:{width:38,height:38,borderRadius:13,backgroundColor:'#B7FF30',alignItems:'center',justifyContent:'center'},formStepText:{color:'#0B1411',fontSize:12,fontWeight:'900'},formHeaderCopy:{flex:1},formTitle:{color:c.text,fontSize:18,fontWeight:'900',textAlign:'right'},formSubtitle:{color:c.muted,fontSize:12,lineHeight:17,textAlign:'right',marginTop:3},cashBadge:{minHeight:38,borderRadius:12,paddingHorizontal:10,paddingVertical:6,backgroundColor:'#25382d',borderWidth:1,borderColor:'#405449',alignItems:'center',justifyContent:'center'},cashBadgeText:{color:'#DFFFAD',fontSize:10,fontWeight:'800'},formSection:{marginTop:12},sectionHead:{flexDirection:'row-reverse',alignItems:'center',justifyContent:'space-between',marginBottom:9},sectionHeadLabel:{color:c.text,fontSize:13,fontWeight:'800',textAlign:'right'},sectionHint:{color:'#8fa196',fontSize:11,textAlign:'right'},orderRequestInput:{minHeight:92,backgroundColor:'#121d16',borderColor:'#3b5143',borderRadius:16,fontSize:17,lineHeight:30,paddingVertical:12,textAlign:'right',fontFamily:'Tajawal_700Bold'},moneyField:{minHeight:54,flexDirection:'row-reverse',alignItems:'center',gap:11,paddingHorizontal:14,borderRadius:15,borderWidth:1,borderColor:'#42564a',backgroundColor:'#111c16'},moneyInput:{flex:1,minWidth:0,paddingVertical:10,color:c.text,fontSize:16,fontWeight:'800',fontFamily:'Tajawal_800ExtraBold'},currencyBadge:{paddingHorizontal:12,paddingVertical:8,borderRadius:10,backgroundColor:'#283b2d'},currencyBadgeText:{color:'#DFFFAD',fontSize:13,fontWeight:'900'},budgetHint:{color:'#8fa196',fontSize:11,marginTop:7,textAlign:'right'},uploadedPhotoList:{flexDirection:'row-reverse',gap:8,marginBottom:10},uploadedPhotoTile:{flex:1,aspectRatio:1,padding:6,borderRadius:16,borderWidth:1,borderColor:'#405449',backgroundColor:'#15231a'},uploadedPhotoPreview:{width:'100%',height:'100%',borderRadius:11,backgroundColor:'#223128'},uploadedPhotoStatus:{position:'absolute',top:13,right:13,flexDirection:'row-reverse',alignItems:'center',gap:5,paddingHorizontal:7,paddingVertical:5,borderRadius:10,backgroundColor:'rgba(11,20,17,.88)'},imageStatusDot:{width:6,height:6,borderRadius:3,backgroundColor:'#F6C76A'},imageStatusUploaded:{backgroundColor:'#B7FF30'},orderImageStatusText:{color:'#fff',fontSize:9,fontWeight:'700'},imageActions:{flexDirection:'row-reverse',gap:6,marginTop:7},replaceImageButton:{flex:1,minHeight:42,alignItems:'center',justifyContent:'center',borderRadius:10,backgroundColor:'#263b2c',borderWidth:1,borderColor:'#547044'},replaceImageText:{color:'#DFFFAD',fontSize:10,fontWeight:'800'},removeImageButton:{flex:1,minHeight:42,alignItems:'center',justifyContent:'center',borderRadius:10,backgroundColor:'#302321',borderWidth:1,borderColor:'#65423a'},removeImageText:{color:'#FFC1AD',fontSize:10,fontWeight:'800'},addImageCard:{minHeight:76,flexDirection:'row-reverse',alignItems:'center',gap:11,paddingHorizontal:13,borderWidth:1,borderStyle:'dashed',borderColor:'#567148',borderRadius:15,backgroundColor:'#17251b'},addImageIcon:{width:42,height:42,borderRadius:13,backgroundColor:'#2c4128',alignItems:'center',justifyContent:'center'},addImageCopy:{flex:1},addImageTitle:{color:'#EAF5EC',fontSize:13,fontWeight:'800',textAlign:'right'},addImageHint:{color:'#91A397',fontSize:10,marginTop:3,textAlign:'right'},addImageArrow:{color:c.primary,fontSize:17},
  tabIconBadge:{width:36,height:36,borderRadius:13,alignItems:'center',justifyContent:'center'},tabIconBadgeActive:{backgroundColor:c.primary},tabIconBadgeIdle:{backgroundColor:'#1D2B24',borderWidth:1,borderColor:'#30443A'},savedManualNotice:{marginTop:12,padding:14,borderRadius:14,borderWidth:1,borderColor:'#826b39',backgroundColor:'#292418'},savedManualTitle:{color:'#f5d98f',fontSize:13,fontWeight:'800',textAlign:'right'},savedManualCopy:{color:'#e4d4aa',fontSize:12,lineHeight:18,textAlign:'right',marginTop:4},formLocationHint:{color:'#B9C7BE',fontSize:12,lineHeight:18,marginTop:-5,marginBottom:15,textAlign:'right'},
  safe: { flex: 1, backgroundColor: c.background }, bodyScroll:{flex:1}, content: { width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: 22, paddingTop: 12, paddingBottom: 28 },
  themeToggle:{width:44,height:44,borderRadius:14,borderWidth:1,borderColor:c.border,backgroundColor:c.surface,alignItems:'center',justifyContent:'center'},headerActions:{flexDirection:'row',alignItems:'center',gap:6},backNavigation:{minHeight:40,alignSelf:'flex-end',flexDirection:'row-reverse',alignItems:'center',justifyContent:'center',gap:7,paddingHorizontal:12,marginBottom:8,borderRadius:12,borderWidth:1,borderColor:c.border,backgroundColor:c.surface},backNavigationText:{color:c.primary,fontSize:12,fontWeight:'800',textAlign:'right'},
  header: { position:'relative',width:'100%',maxWidth:520,alignSelf:'center',height:64,flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:14,borderBottomWidth:1,borderBottomColor:'#1a2820',backgroundColor:c.background,zIndex:5 }, brand: { flexDirection: 'row', alignItems: 'center', gap: 9 }, brandMark: { width: 48, height: 48, borderRadius: 13, overflow:'hidden', backgroundColor:'#fff', alignItems: 'center', justifyContent: 'center' }, brandLogo:{width:'100%',height:'100%'}, brandMarkText: { fontSize: 25, fontWeight: '800', color: c.background }, brandName: { color: c.text, fontSize: 17, fontWeight: '800' }, brandTag: { color: c.muted, fontSize: 11, marginTop: 1 }, accountAvatar:{position:'relative',left:0,top:0,width:48,height:48,borderRadius:24,overflow:'hidden',alignItems:'center',justifyContent:'center',backgroundColor:'#27372D',borderWidth:2,borderColor:'#7FAE39'},accountAvatarText:{color:'#DFFFAD',fontSize:17,fontWeight:'800'},avatarImage:{width:'100%',height:'100%'},
  address: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 7, marginBottom: 1, minHeight: 48, paddingVertical: 7, paddingHorizontal: 11, backgroundColor: c.surface, borderRadius: 14, borderWidth: 1, borderColor: c.border }, pin: { width: 30, height: 30, flexShrink: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: c.raised, borderRadius: 10 }, pinGlyph: { color: c.primary, fontSize: 17 }, addressCopy: { flex: 1, minWidth: 0 }, addressName: { color: c.text, fontSize: 12, fontWeight: '700', textAlign: 'right' }, addressChange: { color: '#0B1411', fontSize: 12, fontWeight: '900', flexShrink: 0 },
  heroImageWrap: { marginTop: 23, marginBottom: 19, borderRadius: 24, overflow: 'hidden', backgroundColor: '#8DE21A' }, heroImage: { width: '100%', aspectRatio: 900 / 510 },
  hero: { minHeight: 206, borderRadius: 24, backgroundColor: '#B7FF30', marginTop: 23, marginBottom: 19, padding: 20, overflow: 'hidden', justifyContent: 'center' }, heroCopy: { width: '57%', marginLeft: 'auto', zIndex: 2 }, heroEyebrow: { color: '#43552C', fontSize: 12, fontWeight: '700' }, heroTitle: { color: '#0B1411', fontSize: 23, lineHeight: 31, fontWeight: '800', marginTop: 10 }, heroDescription: { color: '#2F3F27', fontSize: 13, marginTop: 7 }, heroFoot: { position: 'absolute', right: 20, bottom: 17, flexDirection: 'row', alignItems: 'center', gap: 7 }, heroDash: { width: 18, height: 2, backgroundColor: '#526936', borderRadius: 2 }, heroFootText: { color: '#3F512A', fontSize: 11, fontWeight: '700' }, heroArt: { position: 'absolute', left: -7, top: 1, bottom: 0, width: '40%', alignItems: 'center', justifyContent: 'center' }, heroOrbit: { width: 134, height: 134, borderRadius: 67, borderWidth: 1, borderColor: 'rgba(11,20,17,.14)', alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-14deg' }] }, heroCore: { width: 84, height: 84, borderRadius: 28, backgroundColor: '#fff', transform: [{ rotate: '14deg' }], alignItems: 'center', justifyContent: 'center', overflow:'hidden', shadowColor: '#31451B', shadowOpacity: .18, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 5 }, heroLogo:{width:80,height:80,borderRadius:23}, heroPin: { position: 'absolute', right: 3, top: 9, height: 35, width: 35, borderRadius: 12, backgroundColor: '#18251A', alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '14deg' }] }, heroPinText: { fontSize: 19, color: '#B7FF30' }, heroSpark: { position: 'absolute', left: 5, top: 26, height: 10, width: 10, borderRadius: 4, backgroundColor: '#F7FFE9', transform: [{ rotate: '30deg' }] }, heroDot: { position: 'absolute', right: 24, bottom: 10, height: 8, width: 8, borderRadius: 4, backgroundColor: '#4D622D' },
  formCard: { padding: 14, borderRadius: 18, backgroundColor: c.surface, borderColor: c.border, borderWidth: 1 }, draftNotice: { color: '#b6c3ba', fontSize: 10, marginBottom: 13, textAlign: 'left' }, label: { color: c.text, fontSize: 13, fontWeight: '700', marginBottom: 11, textAlign: 'right' }, input: { fontFamily: 'Tajawal_400Regular', minHeight: 98, borderWidth: 1, borderColor: '#405449', borderRadius: 12, backgroundColor: '#17231c', padding: 13, color: c.text, fontSize: 15, lineHeight: 23, textAlign: 'right', writingDirection: 'rtl' }, chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }, chip: { paddingHorizontal: 16, minHeight: 44, justifyContent: 'center', alignItems: 'center', borderRadius: 18, borderWidth: 1, borderColor: '#405348', backgroundColor: '#223128' }, chipActive: { backgroundColor: '#344629', borderColor: c.primary }, chipText: { fontSize: 12, color: '#d4ddd7' }, chipTextActive: { color: '#e1ffc0', fontWeight: '700' }, divider: { height: 1, backgroundColor: c.border, marginTop: 16 }, attachment: { flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 8 }, orderImageList: { flexDirection: 'row', gap: 10, flexWrap: 'wrap', marginBottom: 8 }, orderImageTile: { width: 76, height: 76, borderRadius: 11, overflow: 'hidden', backgroundColor: '#223128' }, orderImagePreview: { width: 76, height: 76 }, orderImageStatus: { position: 'absolute', bottom: 2, right: 2, color: '#fff', fontSize: 9, backgroundColor: '#16221b', paddingHorizontal: 4, borderRadius: 4 }, orderImageRemove: { position: 'absolute', top: 2, right: 4, color: '#fff', fontSize: 18, textShadowColor: '#000', textShadowRadius: 3 }, offlineOrders: { padding: 13, marginTop: 12, borderRadius: 12, borderWidth: 1, borderColor: '#745C2C', backgroundColor: '#3A2D18', gap: 4 }, offlineOrdersTitle: { color: '#FFE2A0', fontSize: 12, fontWeight: '700' }, offlineOrdersCopy: { color: '#E9D8AA', fontSize: 11, lineHeight: 17 }, orderGallery: { marginTop: 10, gap: 6 }, orderGalleryTitle: { color: c.muted, fontSize: 11 }, orderGalleryImage: { width: 84, height: 84, borderRadius: 10, backgroundColor: '#223128' }, attachmentIcon: { color: c.primary, fontSize: 21 }, attachmentText: { color: c.text, fontSize: 13, fontWeight: '600' }, optional: { color: c.muted, fontSize: 11, fontWeight: '400' }, endArrow: { color: c.muted, marginLeft: 'auto' },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, marginTop: 15, paddingHorizontal: 2 }, noteIcon: { color: '#99bd75', fontSize: 15 }, noteText: { color: c.muted, fontSize: 12, lineHeight: 19, flex: 1 }, submit: { height: 54, marginTop: 20, backgroundColor: c.primary, borderRadius: 14, alignItems: 'center', justifyContent: 'center' }, submitText: { color: c.background, fontSize: 15, fontWeight: '800' }, submitArrow: { fontSize: 17 }, pending: { color: '#819087', textAlign: 'center', fontSize: 10, lineHeight: 16, marginTop: 9 }, footer: { flexDirection: 'row', alignItems: 'center', gap: 6, borderTopWidth: 1, borderTopColor: c.border, paddingTop: 8, paddingBottom: 6, paddingHorizontal: 12, backgroundColor: c.background }, footerButton: { flex: 1, minWidth: 0, minHeight: 54, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 1, borderRadius: 14, paddingHorizontal: 2 }, footerButtonActive: { backgroundColor: c.primary }, footerIconWrap: { position: 'relative', width: 25, height: 25, alignItems: 'center', justifyContent: 'center' }, footerIcon: { width: 25, height: 25, alignItems: 'center', justifyContent: 'center' }, footerActive: { color: c.background, fontSize: 10, fontWeight: '800' }, footerItem: { color: c.muted, fontSize: 10, fontWeight: '700', textAlign: 'center' }, navigationNotificationBadge: { position: 'absolute', right: -5, top: -5, minWidth: 16, height: 16, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3, borderRadius: 9, backgroundColor: c.primary, borderWidth: 1, borderColor: c.background }, navigationNotificationBadgeText: { color: c.background, fontSize: 8, fontWeight: '900' }, empty: { minHeight: 320, marginTop: 26, borderWidth: 1, borderColor: c.border, borderRadius: 18, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center', padding: 24 }, emptyMark: { color: c.primary, backgroundColor: '#344629', overflow: 'hidden', borderRadius: 16, padding: 10, fontSize: 26, fontWeight: '800' }, emptyTitle: { color: c.text, fontWeight: '700', fontSize: 16, marginTop: 18 }, emptyCopy: { color: c.muted, fontSize: 12, marginTop: 7 }, signOut: { marginTop: 22, borderWidth: 1, borderColor: c.danger, borderRadius: 10, paddingHorizontal: 18, minHeight: 44, justifyContent: 'center' }, signOutText: { color: c.danger, fontWeight: '700', fontSize: 13 },
  addressPage:{marginTop:24},addressPageHeader:{flexDirection:'row-reverse',alignItems:'center',justifyContent:'space-between',gap:10,marginBottom:4},backLink:{flexDirection:'row',alignItems:'center',gap:8,minHeight:44,alignSelf:'flex-start'},backArrow:{fontSize:18,color:c.primary},backText:{fontSize:12,color:'#D3EFA4',fontWeight:'700'},pageTitle:{color:c.text,fontSize:25,fontWeight:'800',textAlign:'right',marginTop:0,flexShrink:1},pageDescription:{color:c.muted,fontSize:13,textAlign:'right',marginTop:5,marginBottom:17},savedAddress:{flexDirection:'row-reverse',alignItems:'center',gap:11,padding:14,marginBottom:10,borderRadius:15,borderWidth:1,borderColor:c.border,backgroundColor:c.surface},savedPin:{width:36,height:36,borderRadius:12,backgroundColor:'#344629',alignItems:'center',justifyContent:'center'},savedCopy:{flex:1,alignItems:'flex-start'},savedLabel:{color:c.text,fontSize:14,fontWeight:'700',textAlign:'right'},savedDetail:{color:c.muted,fontSize:11,marginTop:3,textAlign:'right'},deleteAddress:{minWidth:44,minHeight:44,padding:0,alignItems:"center",justifyContent:"center"},deleteText:{color:c.danger,fontSize:11,fontWeight:'700'},sectionTitle:{color:c.text,fontWeight:'800',fontSize:16,marginBottom:17,textAlign:'right'},zoneList:{gap:8,marginBottom:17},zoneOption:{minHeight:44,paddingHorizontal:12,paddingVertical:8,justifyContent:"center",alignItems:'flex-start',borderWidth:1,borderColor:'#405348',borderRadius:12,backgroundColor:'#1A2920'},zoneSelected:{borderColor:c.primary,backgroundColor:'#283922'},zoneName:{color:c.text,fontWeight:'700',fontSize:13,textAlign:'right'},zoneNameSelected:{color:'#DFFFAD'},zoneMeta:{color:c.muted,fontSize:11,marginTop:4},cityField:{minHeight:48,borderWidth:1,borderColor:'#405449',borderRadius:12,backgroundColor:'#17231c',paddingHorizontal:12,marginBottom:14,flexDirection:'row',alignItems:'center',gap:8},field:{fontFamily:'Tajawal_400Regular',minHeight:48,borderWidth:1,borderColor:'#405449',borderRadius:12,backgroundColor:'#17231c',paddingHorizontal:12,color:c.text,fontSize:14,marginBottom:14,textAlign:'right',writingDirection:'rtl'},inlineFields:{flexDirection:'row',gap:10},inline:{flex:1},saveAddress:{minHeight:50,borderRadius:13,backgroundColor:c.primary,alignItems:'center',justifyContent:'center',marginTop:5},disabled:{opacity:0.6},saveAddressText:{color:c.background,fontWeight:'800',fontSize:14},noZones:{padding:18,borderRadius:14,backgroundColor:'#17251C',borderWidth:1,borderColor:c.border,alignItems:'center'},noZonesTitle:{color:c.text,fontWeight:'700',fontSize:14},formMessage:{color:'#F6C76A',textAlign:'right',fontSize:12,marginTop:12,lineHeight:19},profileAction:{minHeight:44,borderRadius:12,borderWidth:1,borderColor:c.border,backgroundColor:'#1A2920',paddingHorizontal:15,justifyContent:'center',marginTop:20},profileActionText:{color:'#DFFFAE',fontSize:13,fontWeight:'700'},addressBackButton:{minHeight:38,alignSelf:'center',flexDirection:'row-reverse',alignItems:'center',gap:7,paddingHorizontal:12,borderRadius:12,borderWidth:1,borderColor:c.border,backgroundColor:c.surface},addressBackArrow:{color:c.primary,fontSize:17,fontWeight:'800'},addressBackText:{color:c.primary,fontSize:12,fontWeight:'800'},addressHistoryHero:{flexDirection:'row-reverse',alignItems:'center',gap:12,padding:15,marginTop:12,marginBottom:15,borderRadius:18,borderWidth:1,borderColor:c.border,backgroundColor:c.surface},addressHistoryIcon:{width:46,height:46,borderRadius:15,alignItems:'center',justifyContent:'center',backgroundColor:c.raised},addressHistoryCopy:{flex:1,alignItems:'flex-start'},addressHistoryEyebrow:{color:c.accent,fontSize:10,fontWeight:'800',textAlign:'right'},addressHistoryTitle:{color:c.text,fontSize:19,fontWeight:'900',textAlign:'right',marginTop:2},addressHistorySubtitle:{color:c.muted,fontSize:11,lineHeight:17,textAlign:'right',marginTop:3},addressHistoryCount:{minWidth:48,alignItems:'center',justifyContent:'center',paddingHorizontal:8,paddingVertical:7,borderRadius:13,backgroundColor:c.raised},addressHistoryCountNumber:{color:c.primary,fontSize:17,fontWeight:'900'},addressHistoryCountLabel:{color:c.muted,fontSize:9,fontWeight:'700'},addressHistoryButton:{minHeight:70,flexDirection:'row-reverse',alignItems:'center',gap:12,paddingHorizontal:14,marginBottom:17,borderRadius:16,borderWidth:1,borderColor:c.border,backgroundColor:c.surface},addressHistoryButtonIcon:{width:42,height:42,borderRadius:13,alignItems:'center',justifyContent:'center',backgroundColor:c.raised},addressHistoryButtonCopy:{flex:1,alignItems:'flex-start'},addressHistoryButtonTitle:{color:c.text,fontSize:14,fontWeight:'900',textAlign:'right'},addressHistoryButtonHint:{color:c.muted,fontSize:10,lineHeight:15,textAlign:'right',marginTop:3},addressHistoryButtonEnd:{width:30,height:30,borderRadius:10,alignItems:'center',justifyContent:'center',backgroundColor:c.raised},addressHistoryArrow:{color:c.primary,fontSize:17,fontWeight:'900'},historyAddressCard:{padding:14,marginBottom:11,borderRadius:17,borderWidth:1,borderColor:c.border,backgroundColor:c.surface},historyAddressTop:{flexDirection:'row-reverse',alignItems:'center',gap:10},historyAddressDivider:{height:1,backgroundColor:c.border,marginVertical:11},historyAddressDetail:{color:c.text,fontSize:12,lineHeight:19,textAlign:'right'},historyAddressPhone:{color:c.muted,fontSize:11,marginTop:7,textAlign:'right'},historyEmpty:{minHeight:190,alignItems:'center',justifyContent:'center',padding:22,marginTop:5,borderRadius:18,borderWidth:1,borderColor:c.border,backgroundColor:c.surface},historyEmptyIcon:{width:48,height:48,borderRadius:15,alignItems:'center',justifyContent:'center',backgroundColor:c.raised,marginBottom:7},
  ordersIntro:{marginTop:4,marginBottom:12},ordersIntroCopy:{flex:1,minWidth:0},ordersIntroTop:{minHeight:38,flexDirection:'row-reverse',alignItems:'center',justifyContent:'space-between',gap:12,marginBottom:9},ordersIntroMain:{flexDirection:'row-reverse',alignItems:'center',justifyContent:'space-between',gap:12},ordersIntroTools:{flexDirection:'row',alignItems:'center',gap:8},ordersBackButton:{minHeight:36,justifyContent:'center',paddingHorizontal:10,borderRadius:11,borderWidth:1,borderColor:c.border,backgroundColor:c.surface},ordersBackButtonText:{color:c.primary,fontSize:11,fontWeight:'800',textAlign:'right'},ordersEyebrow:{color:c.accent,fontSize:12,fontWeight:'800',textAlign:'right'},ordersTitle:{color:c.text,fontSize:25,fontWeight:'900',textAlign:'right'},ordersDescription:{color:c.muted,fontSize:12,lineHeight:18,textAlign:'right',marginTop:4},ordersCountBadge:{width:58,height:58,borderRadius:17,alignItems:'center',justifyContent:'center',backgroundColor:c.raised,borderWidth:1,borderColor:c.border},ordersCountValue:{color:c.primary,fontSize:22,fontWeight:'900'},ordersCountLabel:{color:c.muted,fontSize:10,fontWeight:'700',marginTop:-2},ordersRefreshButton:{width:44,height:44,flexShrink:0,borderRadius:15,alignItems:'center',justifyContent:'center',backgroundColor:c.raised,borderWidth:1,borderColor:c.border},
  notificationCard:{borderRadius:18,padding:14,backgroundColor:c.surface,borderWidth:1,borderColor:c.border,marginBottom:14},notificationHeader:{flexDirection:'row',alignItems:'center',gap:10},notificationSummary:{flex:1,minWidth:0,minHeight:54,flexDirection:'row',alignItems:'center',gap:9},notificationIcon:{width:40,height:40,borderRadius:13,alignItems:'center',justifyContent:'center',backgroundColor:c.raised,borderWidth:1,borderColor:c.border},notificationCopy:{flex:1,minWidth:0},notificationTitle:{color:c.text,fontSize:14,fontWeight:'900',textAlign:'right'},notificationSubtitle:{color:c.muted,fontSize:11,marginTop:3,textAlign:'right'},notificationCount:{minWidth:30,height:28,paddingHorizontal:8,borderRadius:14,alignItems:'center',justifyContent:'center',backgroundColor:c.raised,borderWidth:1,borderColor:c.border},notificationCountText:{color:c.primary,fontSize:12,fontWeight:'900'},notificationExpandIcon:{width:32,height:32,borderRadius:11,alignItems:'center',justifyContent:'center',backgroundColor:c.raised,borderWidth:1,borderColor:c.border},notificationMarkAll:{minHeight:42,alignSelf:'flex-start',flexDirection:'row-reverse',alignItems:'center',justifyContent:'center',gap:8,paddingHorizontal:13,marginTop:10,borderRadius:13,backgroundColor:c.raised,borderWidth:1,borderColor:c.border},notificationMarkAllText:{color:c.primary,fontSize:12,fontWeight:'800'},notificationList:{borderTopWidth:1,borderTopColor:c.border,marginTop:9},notificationItem:{minHeight:76,flexDirection:'row-reverse',alignItems:'flex-start',gap:10,paddingVertical:12,borderBottomWidth:1,borderBottomColor:c.border},notificationItemRead:{opacity:.62},notificationDot:{width:9,height:9,borderRadius:5,marginTop:5,backgroundColor:c.primary},notificationDotRead:{backgroundColor:c.muted},notificationItemCopy:{flex:1},notificationItemTitle:{color:c.text,fontSize:13,fontWeight:'800',textAlign:'right'},notificationItemBody:{color:c.muted,fontSize:12,lineHeight:18,marginTop:4,textAlign:'right'},notificationItemMeta:{color:c.muted,fontSize:10,marginTop:6,textAlign:'right'},notificationEmpty:{color:c.muted,fontSize:12,textAlign:'center',paddingVertical:16},
  ordersLoading:{minHeight:190,alignItems:'center',justifyContent:'center',gap:10},retryOrdersButton:{minHeight:44,alignSelf:'flex-start',justifyContent:'center',marginTop:8,paddingHorizontal:12,borderRadius:12,borderWidth:1,borderColor:c.border,backgroundColor:c.surface},retryOrdersText:{color:c.primary,fontSize:12,fontWeight:'800'},
  orderCardHead:{flexDirection:'row-reverse',alignItems:'center',justifyContent:'space-between',gap:10},orderMeta:{flex:1,alignItems:'flex-start'},orderMetaId:{color:c.muted,fontSize:10,fontWeight:'700'},orderStatusPill:{minHeight:34,maxWidth:'67%',flexDirection:'row-reverse',alignItems:'center',gap:7,paddingHorizontal:10,borderRadius:18,backgroundColor:c.raised,borderWidth:1,borderColor:c.border},orderStatusDot:{width:8,height:8,borderRadius:4,backgroundColor:c.primary},orderStatusCancelled:{backgroundColor:c.raised,borderColor:c.danger},orderStatusDotCancelled:{backgroundColor:c.danger},orderStatusTextCancelled:{color:c.danger},orderRequestBlock:{marginTop:13,padding:13,borderRadius:14,backgroundColor:c.raised},orderFacts:{flexDirection:'row-reverse',gap:9,marginTop:12},orderFact:{flex:1,minWidth:0,padding:11,borderRadius:13,backgroundColor:c.raised,borderWidth:1,borderColor:c.border},orderFactLabel:{color:c.muted,fontSize:10,textAlign:'right'},orderFactValue:{color:c.text,fontSize:12,fontWeight:'800',textAlign:'right',marginTop:5},purchaseAmountLine:{color:c.accent,fontSize:11,fontWeight:'800',textAlign:'right',marginTop:10},
  requestMessage:{color:'#DFFFAD',fontSize:12,textAlign:'center',lineHeight:20,marginTop:11},orderPage:{marginTop:0},orderCard:{borderRadius:15,padding:15,backgroundColor:c.surface,borderWidth:1,borderColor:c.border,marginBottom:10},notificationOrderCard:{borderColor:c.primary,borderWidth:2},notificationOrderLabel:{alignSelf:'flex-start',color:c.background,backgroundColor:c.primary,fontSize:10,fontWeight:'900',paddingHorizontal:9,paddingVertical:5,borderRadius:9,marginBottom:10},orderTop:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:10},orderStatus:{color:c.primary,fontSize:10,fontWeight:'800',flexShrink:1},orderRequest:{color:c.muted,fontSize:13,lineHeight:20,marginTop:6,textAlign:'right'},orderBottom:{borderTopWidth:1,borderTopColor:c.border,marginTop:12,paddingTop:10,flexDirection:'row',justifyContent:'space-between',gap:8},orderDate:{color:c.muted,fontSize:10},orderFee:{color:'#B7D58D',fontSize:10},reviewActions:{flexDirection:'row',gap:9,marginTop:12},approvePurchase:{flex:1,minHeight:42,borderRadius:11,backgroundColor:c.primary,alignItems:'center',justifyContent:'center'},rejectPurchase:{flex:1,minHeight:44,borderRadius:11,borderWidth:1,borderColor:'#755544',backgroundColor:'#28221e',alignItems:'center',justifyContent:'center'},rejectPurchaseText:{color:'#ffc6a9',fontSize:12,fontWeight:'700'},deliveryCode:{color:c.primary,fontSize:28,fontWeight:'800',letterSpacing:8,textAlign:'center',paddingVertical:8,marginTop:8,backgroundColor:'#263621',borderRadius:12},profilePage:{marginTop:0,gap:13},driverApplyCard:{borderRadius:18,padding:17,backgroundColor:c.surface,borderWidth:1,borderColor:c.border},driverApplyMark:{width:38,height:38,borderRadius:12,backgroundColor:'#344629',alignItems:'center',justifyContent:'center',marginBottom:12},driverApplyIcon:{color:c.primary,fontSize:19},driverApplyTitle:{color:c.text,fontSize:16,fontWeight:'800',textAlign:'right'},driverApplyCopy:{color:c.muted,fontSize:12,lineHeight:20,textAlign:'right',marginTop:6,marginBottom:16},driverStatus:{alignSelf:'flex-start',marginTop:13,borderRadius:20,overflow:'hidden',paddingHorizontal:12,paddingVertical:6,backgroundColor:'#2d4028',color:'#DFFFAD',fontSize:11,fontWeight:'700'},
  driverPanel:{borderRadius:20,padding:16,backgroundColor:c.surface,borderWidth:1,borderColor:c.border},driverPanelTop:{flexDirection:'row-reverse',alignItems:'center',justifyContent:'space-between',gap:10,marginBottom:12},driverRefresh:{width:44,height:44,borderRadius:14,alignItems:'center',justifyContent:'center',backgroundColor:'#233229'},driverRefreshGlyph:{fontSize:20,color:c.primary},driverStatsRow:{flexDirection:'row-reverse',gap:10,marginBottom:14},driverStat:{flex:1,minHeight:68,flexDirection:'row-reverse',alignItems:'center',justifyContent:'space-between',paddingHorizontal:13,borderRadius:14,backgroundColor:'#18261e',borderWidth:1,borderColor:'#304439'},driverStatValue:{color:c.primary,fontSize:22,fontWeight:'900'},driverStatLabel:{color:'#B8C7BD',fontSize:11,fontWeight:'700'},driverWelcome:{marginTop:14,marginBottom:16,padding:18,borderRadius:20,backgroundColor:'#17271d',borderWidth:1,borderColor:'#344a38'},driverAppearanceCard:{padding:13,marginBottom:14,borderRadius:17,backgroundColor:c.surface,borderWidth:1,borderColor:c.border},driverSettingsTitle:{color:c.text,fontSize:13,fontWeight:'900',textAlign:'right',marginBottom:9},driverWelcomeKicker:{color:c.primary,fontSize:11,fontWeight:'800',textAlign:'right'},driverWelcomeTitle:{color:c.text,fontSize:22,fontWeight:'900',textAlign:'right',marginTop:5},driverWelcomeCopy:{color:c.muted,fontSize:12,lineHeight:19,textAlign:'right',marginTop:5},driverContent:{width:'100%',maxWidth:520,alignSelf:'center',paddingHorizontal:20,paddingTop:4,paddingBottom:32},driverLogout:{position:'relative',left:0,top:0,minWidth:48,minHeight:40,paddingHorizontal:11,borderRadius:12,borderWidth:1,borderColor:c.border,alignItems:'center',justifyContent:'center',backgroundColor:'#17231c'},driverLogoutText:{color:'#DFFFAD',fontSize:11,fontWeight:'800'},availabilityButton:{minHeight:68,flexDirection:'row-reverse',alignItems:'center',justifyContent:'flex-start',gap:11,paddingHorizontal:14,borderRadius:15,backgroundColor:'#202c25',borderWidth:1,borderColor:'#46534a',marginTop:10,marginBottom:16},availabilityOn:{backgroundColor:'#213323',borderColor:'#A5D46A'},availabilityDot:{width:12,height:12,borderRadius:6,backgroundColor:'#87978b'},availabilityDotOn:{backgroundColor:'#B7FF30'},availabilityCopy:{flex:1,alignItems:'flex-start',gap:4},availabilityText:{fontSize:13,fontWeight:'800',color:'#D1D9D3',textAlign:'right'},availabilityTextOn:{color:'#DFFFAD'},availabilityHint:{color:'#99AA9E',fontSize:10,textAlign:'right'},availabilityArrow:{color:c.primary,fontSize:17,fontWeight:'800'},driverOffersHead:{flexDirection:'row-reverse',alignItems:'center',gap:9,marginTop:17,marginBottom:12},offerCount:{color:c.primary,fontSize:11,fontWeight:'800'},offerCard:{borderRadius:16,padding:15,backgroundColor:'#17241C',borderWidth:1,borderColor:'#34473A',marginBottom:11},offerExpiry:{color:'#F0CC83',fontSize:10,marginTop:8},acceptOffer:{flex:1.5,minHeight:50,borderRadius:15,backgroundColor:c.primary,alignItems:'center',justifyContent:'center'},acceptOfferText:{color:'#0B1411',fontWeight:'900',fontSize:14},declineOffer:{flex:1,minHeight:50,borderRadius:15,borderWidth:1,borderColor:c.border,alignItems:'center',justifyContent:'center'},declineOfferText:{color:c.muted,fontSize:14,fontWeight:'800'},cancelOrder:{minHeight:44,borderRadius:10,borderWidth:1,borderColor:'#63443a',alignItems:'center',justifyContent:'center',marginTop:10,backgroundColor:'#261d1a'},cancelOrderText:{color:'#ffc6a9',fontSize:11,fontWeight:'700'},noOffers:{minHeight:210,borderRadius:22,backgroundColor:c.surface,borderWidth:1.5,borderStyle:'dashed',borderColor:c.border,alignItems:'center',justifyContent:'center',padding:18,marginBottom:15},noOffersGlyph:{color:c.primary,fontSize:23},noOffersTitle:{color:c.text,fontWeight:'900',fontSize:18,marginTop:14},noOffersCopy:{color:c.muted,textAlign:'center',fontSize:14,lineHeight:23,marginTop:6},dropoff:{borderTopWidth:1,borderTopColor:c.border,marginTop:12,paddingTop:11},dropoffTitle:{color:'#DFFFAD',fontSize:11,fontWeight:'800'},dropoffText:{color:'#C4D0C8',fontSize:11,lineHeight:18,marginTop:4},dropoffPhone:{color:c.primary,fontSize:12,fontWeight:'800',marginTop:6,textAlign:'left'},
  profileCard:{borderRadius:18,padding:17,backgroundColor:c.surface,borderWidth:1,borderColor:c.border},profileCardTop:{flexDirection:'row-reverse',alignItems:'center',gap:12,marginBottom:18},accountAvatarLarge:{width:52,height:52,borderRadius:26,overflow:'hidden',alignItems:'center',justifyContent:'center',backgroundColor:'#2b3c30',borderWidth:1,borderColor:c.primary},accountAvatarLargeText:{color:'#DFFFAD',fontSize:21,fontWeight:'800'},profileEmail:{color:c.muted,fontSize:12,marginTop:3,textAlign:'right',writingDirection:'ltr'},profileEditPhotoWrap:{width:96,height:96,alignSelf:'center',marginTop:3,marginBottom:12,borderRadius:48,overflow:'hidden',alignItems:'center',justifyContent:'center',backgroundColor:'#2b3c30',borderWidth:2,borderColor:c.primary},profileEditPhoto:{width:'100%',height:'100%'},profileEditInitial:{color:'#DFFFAD',fontSize:34,fontWeight:'900'},profilePhotoButton:{minHeight:44,alignSelf:'center',justifyContent:'center',paddingHorizontal:16,marginBottom:19,borderRadius:13,borderWidth:1,borderColor:c.border,backgroundColor:c.raised},profilePhotoButtonText:{color:c.primary,fontSize:12,fontWeight:'800'},readOnlyEmail:{minHeight:52,justifyContent:'center',paddingHorizontal:13,marginBottom:16,borderRadius:12,borderWidth:1,borderColor:c.border,backgroundColor:c.raised},readOnlyEmailText:{color:c.text,fontSize:14,textAlign:'left',writingDirection:'ltr'},readOnlyEmailHint:{color:c.muted,fontSize:10,textAlign:'right',marginTop:3},appearanceSetting:{minHeight:62,flexDirection:'row-reverse',alignItems:'center',gap:11,padding:11,borderRadius:14,borderWidth:1,borderColor:c.border,backgroundColor:c.raised},appearanceIcon:{width:40,height:40,borderRadius:13,alignItems:'center',justifyContent:'center',backgroundColor:c.surface},appearanceCopy:{flex:1,alignItems:'flex-start'},appearanceTitle:{color:c.text,fontSize:13,fontWeight:'800',textAlign:'right'},appearanceHint:{color:c.muted,fontSize:10,marginTop:3,textAlign:'right'},appearanceArrow:{color:c.primary,fontSize:17,fontWeight:'800'},missingAddress:{flexDirection:'row-reverse',flexWrap:'wrap',alignItems:'center',gap:12,marginTop:14,marginBottom:16,padding:15,borderRadius:18,borderWidth:1,borderColor:'#456139',backgroundColor:'#1b2b20'},missingAddressIcon:{width:42,height:42,borderRadius:14,alignItems:'center',justifyContent:'center',backgroundColor:'#2e4327'},missingAddressGlyph:{color:c.primary,fontSize:22},missingAddressCopy:{flex:1,minWidth:170},missingAddressTitle:{color:c.text,fontSize:15,fontWeight:'800',textAlign:'right'},missingAddressText:{color:c.muted,fontSize:12,lineHeight:18,textAlign:'right',marginTop:3},missingAddressButton:{width:'100%',minHeight:48,borderRadius:13,backgroundColor:c.primary,alignItems:'center',justifyContent:'center'},missingAddressButtonText:{color:c.background,fontSize:14,fontWeight:'800'},inputDisabled:{opacity:.48},chipDisabled:{opacity:.42},addressActions:{alignItems:'center'},editAddressText:{color:'#DFFFAD',fontSize:11,fontWeight:'700'},cancelEdit:{minHeight:44,alignItems:'center',justifyContent:'center',marginTop:7},
  accountIntro:{marginTop:2,marginBottom:3},accountPageTitle:{color:c.text,fontSize:26,fontWeight:'900',textAlign:'right'},accountPageSubtitle:{color:c.muted,fontSize:13,textAlign:'right',marginTop:4},profileSectionCard:{borderRadius:19,padding:15,backgroundColor:c.surface,borderWidth:1,borderColor:c.border},profileSectionHeading:{flexDirection:'row-reverse',alignItems:'center',gap:9,marginBottom:14},profileHeadingIcon:{width:34,height:34,borderRadius:11,alignItems:'center',justifyContent:'center',backgroundColor:c.raised},profileSectionTitle:{color:c.text,fontWeight:'800',fontSize:16,textAlign:'right',flex:1},profileSectionTag:{color:c.primary,fontSize:10,fontWeight:'800',paddingHorizontal:9,paddingVertical:5,borderRadius:12,backgroundColor:c.raised,overflow:'hidden'},accountRoleTag:{alignSelf:'flex-start',paddingHorizontal:9,paddingVertical:5,borderRadius:11,backgroundColor:c.raised,borderWidth:1,borderColor:c.border},accountRoleTagText:{color:c.primary,fontSize:10,fontWeight:'800'},customerIdentityAvatar:{width:68,height:68,borderRadius:34,overflow:'hidden',alignItems:'center',justifyContent:'center',backgroundColor:c.raised,borderWidth:3,borderColor:'#7FAE39'},profileIdentityRow:{flexDirection:'row-reverse',alignItems:'center',gap:12,paddingBottom:13,borderBottomWidth:1,borderBottomColor:c.border},profileIdentityCopy:{flex:1,alignItems:'flex-start',minWidth:0},profileIdentityName:{color:c.text,fontSize:16,fontWeight:'800',textAlign:'right',marginTop:7},profileSectionAction:{minHeight:46,marginTop:12,paddingHorizontal:13,borderRadius:13,borderWidth:1,borderColor:c.border,backgroundColor:c.raised,flexDirection:'row-reverse',alignItems:'center',justifyContent:'space-between',gap:10},profileSectionActionText:{color:c.primary,fontSize:13,fontWeight:'800'},profileSectionActionPrimary:{backgroundColor:c.primary,borderColor:c.primary,justifyContent:'center'},profileSectionActionTextPrimary:{color:c.background},profileAddressSummary:{padding:13,borderRadius:14,backgroundColor:c.raised,borderWidth:1,borderColor:c.border,alignItems:'flex-start'},profileAddressName:{color:c.text,fontSize:14,fontWeight:'800',textAlign:'right'},profileAddressLine:{color:c.muted,fontSize:12,lineHeight:19,textAlign:'right',marginTop:3},profileAddressPhone:{color:c.accent,fontSize:11,fontWeight:'700',textAlign:'right',marginTop:7},profileAddressEmpty:{paddingVertical:3,alignItems:'flex-start'},profileAddressEmptyTitle:{color:c.text,fontSize:13,fontWeight:'800',textAlign:'right'},profileThemeRow:{minHeight:66,flexDirection:'row-reverse',alignItems:'center',gap:11,padding:11,borderRadius:14,backgroundColor:c.raised,borderWidth:1,borderColor:c.border},profileThemeIcon:{width:40,height:40,borderRadius:12,alignItems:'center',justifyContent:'center',backgroundColor:c.surface},profileThemeCopy:{flex:1,alignItems:'flex-start'},profileThemeTitle:{color:c.text,fontSize:13,fontWeight:'800',textAlign:'right'},profileThemeHint:{color:c.muted,fontSize:11,marginTop:3,textAlign:'right'},profileThemeState:{minWidth:76,minHeight:40,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:6,paddingHorizontal:10,borderRadius:13,backgroundColor:c.primary},profileThemeStateText:{color:c.primary,fontSize:11,fontWeight:'800'},profileLogout:{minHeight:48,marginTop:12,flexDirection:'row-reverse',alignItems:'center',justifyContent:'center',gap:9,paddingHorizontal:14,borderRadius:14,borderWidth:1,borderColor:c.danger,backgroundColor:c.raised},profileLogoutText:{color:c.danger,fontSize:13,fontWeight:'800'},
  driverHeaderProfile:{position:'absolute',left:18,top:6,minWidth:58,minHeight:52,alignItems:'center',justifyContent:'center',gap:2},driverHeaderAvatar:{width:42,height:42,borderRadius:21,overflow:'hidden',alignItems:'center',justifyContent:'center',backgroundColor:c.raised,borderWidth:2,borderColor:c.primary},driverHero:{minHeight:92,flexDirection:'row-reverse',alignItems:'center',gap:14,padding:15,marginTop:10,marginBottom:12,borderRadius:24,backgroundColor:'#213D29',borderWidth:1,borderColor:'#57763D',overflow:'hidden'},driverHeroOrb:{width:54,height:54,borderRadius:18,alignItems:'center',justifyContent:'center',backgroundColor:'#B7FF30'},driverHeroCopy:{flex:1,alignItems:'flex-start'},driverHeroEyebrow:{color:c.primary,fontSize:12,fontWeight:'900',textAlign:'right'},driverHeroTitle:{color:c.text,fontSize:19,fontWeight:'900',textAlign:'right',marginTop:5},driverHeroSubtitle:{color:c.muted,fontSize:11,lineHeight:18,textAlign:'right',marginTop:5},driverPageIntro:{width:'100%',marginTop:14,marginBottom:18,paddingHorizontal:2,alignItems:'flex-start'},driverProfileLoading:{minHeight:75,alignItems:'center',justifyContent:'center',gap:8,marginBottom:12,borderRadius:16,backgroundColor:c.surface,borderWidth:1,borderColor:c.border},driverProfileCard:{padding:17,marginTop:4,marginBottom:18,borderRadius:22,backgroundColor:c.surface,borderWidth:1,borderColor:c.border},driverPhotoRing:{width:104,height:104,alignSelf:'center',overflow:'hidden',alignItems:'center',justifyContent:'center',marginTop:5,borderRadius:52,borderWidth:3,borderColor:c.primary,backgroundColor:c.raised},driverPhotoImage:{width:'100%',height:'100%'},driverPhotoInitial:{color:c.primary,fontSize:38,fontWeight:'900'},driverPhotoButton:{minHeight:42,alignSelf:'center',flexDirection:'row-reverse',alignItems:'center',justifyContent:'center',gap:7,paddingHorizontal:13,marginTop:10,marginBottom:18,borderRadius:13,backgroundColor:c.raised,borderWidth:1,borderColor:c.border},driverPhotoButtonText:{color:c.primary,fontSize:12,fontWeight:'800'},driverRightText:{width:'100%',textAlign:'right'},driverRightContent:{alignItems:'flex-end'},driverInput:{minHeight:54,marginTop:7,marginBottom:14,paddingHorizontal:14,borderRadius:14,borderWidth:1,borderColor:c.border,backgroundColor:c.raised,color:c.text,fontSize:15,fontWeight:'700',fontFamily:'Tajawal_700Bold',textAlign:'right',writingDirection:'rtl'},driverReadOnlyField:{minHeight:58,justifyContent:'center',paddingHorizontal:13,marginTop:7,marginBottom:14,borderRadius:14,borderWidth:1,borderColor:c.border,backgroundColor:c.raised},driverEmailText:{color:c.text,fontSize:13,textAlign:'right',writingDirection:'ltr'},driverFieldHint:{width:'100%',color:c.muted,fontSize:10,textAlign:'right',marginTop:5},driverPhoneRow:{minHeight:56,flexDirection:'row',alignItems:'center',gap:9,marginTop:7,borderRadius:14,borderWidth:1,borderColor:c.border,backgroundColor:c.raised,paddingHorizontal:10},driverPhoneInput:{flex:1,minWidth:0,minHeight:50,paddingHorizontal:6,color:c.text,fontSize:16,fontWeight:'800',textAlign:'right',writingDirection:'ltr'},driverCountryCode:{minHeight:38,flexDirection:'row',alignItems:'center',gap:6,paddingHorizontal:10,borderRadius:11,backgroundColor:c.surface,borderWidth:1,borderColor:c.border},driverCountryCodeText:{color:c.text,fontSize:13,fontWeight:'900'},driverCountryFlag:{fontSize:17},driverRequired:{color:c.accent,fontSize:10,fontWeight:'800'},driverSaveButton:{minHeight:54,alignItems:'center',justifyContent:'center',marginTop:8,marginBottom:16,borderRadius:15,backgroundColor:c.primary},driverSaveButtonText:{color:c.background,fontSize:15,fontWeight:'900'},completeDriverProfile:{minHeight:56,alignItems:'center',justifyContent:'center',marginTop:12,marginBottom:14,paddingHorizontal:12,borderRadius:15,backgroundColor:c.primary},completeDriverProfileText:{color:c.background,fontSize:13,fontWeight:'900',textAlign:'center'},driverOrdersShortcut:{minHeight:69,flexDirection:'row-reverse',alignItems:'center',gap:11,paddingHorizontal:13,marginTop:3,marginBottom:13,borderRadius:16,borderWidth:1,borderColor:c.border,backgroundColor:c.surface},driverShortcutIcon:{width:42,height:42,borderRadius:13,alignItems:'center',justifyContent:'center',backgroundColor:c.raised},driverShortcutTitle:{color:c.text,fontSize:13,fontWeight:'900',textAlign:'right'},driverShortcutCopy:{color:c.muted,fontSize:10,marginTop:4,textAlign:'right'},driverOnboardingCard:{width:'100%',marginTop:18,padding:20,borderRadius:23,borderWidth:1,borderColor:'#597344',backgroundColor:'#1B2B20'},driverOnboardingIcon:{width:58,height:58,alignSelf:'flex-end',alignItems:'center',justifyContent:'center',marginBottom:16,borderRadius:19,backgroundColor:c.primary},driverOnboardingStep:{color:c.accent,fontSize:11,fontWeight:'900',textAlign:'right'},driverOnboardingTitle:{color:c.text,fontSize:25,fontWeight:'900',textAlign:'right',marginTop:5},driverOnboardingCopy:{color:c.muted,fontSize:13,lineHeight:22,textAlign:'right',marginTop:8},driverOnboardingList:{gap:12,marginTop:21,padding:15,borderRadius:16,backgroundColor:c.surface,borderWidth:1,borderColor:c.border},driverOnboardingListItem:{color:c.text,fontSize:12,lineHeight:20,fontWeight:'700',textAlign:'right'},driverOnboardingButton:{minHeight:56,alignItems:'center',justifyContent:'center',marginTop:19,borderRadius:15,backgroundColor:c.primary},driverOnboardingButtonText:{color:c.background,fontSize:14,fontWeight:'900'},

  driverHomePanel:{padding:0,borderWidth:0,borderRadius:0,backgroundColor:'transparent'},driverAvailabilityHero:{padding:16,marginBottom:14,borderRadius:21,borderWidth:1,borderColor:'#3C5843',backgroundColor:'#17251C'},driverAvailabilityHeroOn:{borderColor:c.primary,backgroundColor:'#1E3323'},driverAvailabilityHeroTop:{minHeight:60,flexDirection:'row-reverse',alignItems:'center',gap:12,marginBottom:13},driverAvailabilityHeroIcon:{width:46,height:46,alignItems:'center',justifyContent:'center',borderRadius:15,backgroundColor:c.raised},driverAvailabilityHeroIconOn:{backgroundColor:c.primary},driverAvailabilityHeroCopy:{flex:1,alignItems:'flex-end'},driverAvailabilityState:{color:c.text,fontSize:17,fontWeight:'900',textAlign:'right'},driverAvailabilityStateOn:{color:'#DFFFAD'},driverAvailabilityHint:{color:c.muted,fontSize:11,textAlign:'right',marginTop:4},driverAvailabilityAction:{minHeight:56,flexDirection:'row-reverse',alignItems:'center',justifyContent:'space-between',gap:10,paddingHorizontal:14,borderRadius:14,backgroundColor:c.primary},driverAvailabilityActionOn:{backgroundColor:c.surface,borderWidth:1,borderColor:c.border},driverAvailabilityActionText:{color:c.background,fontSize:13,fontWeight:'900'},driverAvailabilityActionTextOn:{color:c.text},driverSwitchTrack:{width:48,height:28,justifyContent:'center',padding:3,borderRadius:15,backgroundColor:'#26362D'},driverSwitchTrackOn:{backgroundColor:'#486D34'},driverSwitchThumb:{width:22,height:22,alignSelf:'flex-start',borderRadius:11,backgroundColor:'#A6B5AA'},driverSwitchThumbOn:{alignSelf:'flex-end',backgroundColor:'#B7FF30'},driverAvailabilityOffline:{color:'#9FC7E8',fontSize:12,lineHeight:19,textAlign:'right',marginTop:10},driverCommissionSummary:{position:'relative',minHeight:68,alignItems:'stretch',justifyContent:'center',gap:11,paddingHorizontal:13,marginBottom:13,borderRadius:16,borderWidth:1,borderColor:c.border,backgroundColor:c.surface},driverCommissionBadge:{position:'absolute',left:13,top:'50%',transform:[{translateY:-20}],width:40,height:40,borderRadius:13,alignItems:'center',justifyContent:'center',backgroundColor:c.raised},driverCommissionTitle:{color:c.text,fontSize:12,fontWeight:'900',textAlign:'right',writingDirection:'rtl'},driverCommissionCopy:{color:c.muted,fontSize:10,lineHeight:16,textAlign:'right',writingDirection:'rtl',marginTop:4},driverOrdersSkeleton:{minHeight:132,padding:15,marginBottom:15,borderRadius:16,borderWidth:1,borderColor:c.border,backgroundColor:c.surface,justifyContent:'center'},driverSkeletonTop:{flexDirection:'row-reverse',alignItems:'center',justifyContent:'space-between',marginBottom:15},driverSkeletonPill:{width:76,height:19,borderRadius:10,backgroundColor:c.raised},driverSkeletonLine:{height:10,width:'43%',borderRadius:6,backgroundColor:c.raised,marginBottom:10,alignSelf:'flex-end'},driverSkeletonButton:{width:116,height:36,alignSelf:'flex-start',marginTop:3,borderRadius:11,backgroundColor:c.raised},driverFooter:{flexDirection:'row',alignItems:'center',gap:3,borderTopWidth:1,borderTopColor:c.border,paddingTop:6,paddingBottom:6,paddingHorizontal:5,backgroundColor:c.background},driverFooterButton:{flex:1,minWidth:0,minHeight:58,alignItems:'center',justifyContent:'center',gap:1,borderRadius:14,paddingHorizontal:2},driverFooterButtonActive:{backgroundColor:c.primary},driverFooterIconWrap:{width:26,height:27,alignItems:'center',justifyContent:'center'},driverFooterLabel:{color:c.muted,fontSize:10,fontWeight:'700',textAlign:'center'},driverFooterLabelActive:{color:c.background,fontSize:10,fontWeight:'900'},driverTabBadge:{position:'absolute',right:-5,top:-4,minWidth:16,height:16,alignItems:'center',justifyContent:'center',paddingHorizontal:3,borderRadius:8,backgroundColor:c.danger,borderWidth:1,borderColor:c.background},driverTabBadgeText:{color:'#fff',fontSize:8,fontWeight:'900'},hidden:{display:'none'},notificationSummaryStandalone:{minHeight:57},notificationCardStandalone:{padding:0,marginBottom:12,borderWidth:0,backgroundColor:'transparent'},notificationListStandalone:{borderTopWidth:0,marginTop:12,gap:12},notificationItemStandalone:{minHeight:92,alignItems:'center',gap:13,paddingHorizontal:14,paddingVertical:14,borderWidth:1,borderColor:c.border,borderRadius:20,backgroundColor:c.surface},notificationItemCopyStandalone:{flex:1,minWidth:0},notificationItemTitleStandalone:{fontSize:15,lineHeight:22,fontWeight:'900'},notificationItemBodyStandalone:{fontSize:13,lineHeight:21,marginTop:5},notificationItemMetaStandalone:{fontSize:10,marginTop:9},notificationItemUnread:{backgroundColor:'#1E3323',borderColor:'#3F6A2E',borderRightWidth:4,borderRightColor:c.primary},notificationMarkAllStandalone:{backgroundColor:c.primary,borderColor:c.primary},notificationMarkAllStandaloneText:{color:'#17210F'},notificationLoadMore:{minHeight:46,alignItems:'center',justifyContent:'center',marginTop:5,borderRadius:13,borderWidth:1,borderColor:c.border,backgroundColor:c.raised},notificationLoadMoreText:{color:c.primary,fontSize:12,fontWeight:'800'},
  notifStrip:{flexDirection:'row-reverse',alignItems:'center',justifyContent:'space-between',gap:10,minHeight:52},notifStripInfo:{flex:1,minWidth:0,flexDirection:'row-reverse',alignItems:'center',gap:11},notifStripCount:{minWidth:40,height:40,paddingHorizontal:10,borderRadius:20,alignItems:'center',justifyContent:'center',backgroundColor:c.primary},notifStripCountZero:{backgroundColor:c.raised,borderWidth:1,borderColor:c.border},notifStripCountText:{color:'#0B1411',fontSize:17,fontWeight:'900'},notifStripCountTextZero:{color:c.muted},notifStripTitle:{color:c.text,fontSize:14,fontWeight:'900',textAlign:'right'},notifStripHint:{color:c.muted,fontSize:11.5,marginTop:2,textAlign:'right'},
  notifMarkAll:{minHeight:38,flexDirection:'row-reverse',alignItems:'center',gap:6,paddingHorizontal:13,borderRadius:19,borderWidth:1,borderColor:c.primary,backgroundColor:'transparent'},notifMarkAllText:{color:c.primary,fontSize:12,fontWeight:'900'},
  notifTile:{width:46,height:46,borderRadius:15,alignItems:'center',justifyContent:'center',backgroundColor:c.raised,borderWidth:1,borderColor:c.border},notifTileUnread:{backgroundColor:c.primary,borderColor:c.primary},notifItemReadStandalone:{opacity:0.82},
  notifMetaRow:{flexDirection:'row-reverse',alignItems:'center',flexWrap:'wrap',gap:8,marginTop:9},notifTime:{color:c.muted,fontSize:11.5,textAlign:'right'},notifOrderChip:{flexDirection:'row-reverse',alignItems:'center',gap:5,paddingHorizontal:8,height:22,borderRadius:11,backgroundColor:c.raised,borderWidth:1,borderColor:c.border},notifOrderChipLabel:{color:c.muted,fontSize:10.5,fontWeight:'700'},notifOrderChipCode:{color:c.text,fontSize:10.5,fontWeight:'800',writingDirection:'ltr'},
  driverOrdersToolbar:{flexDirection:'row-reverse',alignItems:'center',justifyContent:'space-between',gap:10,marginTop:14,marginBottom:2},driverOrdersToolbarTitleRow:{flex:1,minWidth:0,flexDirection:'row-reverse',alignItems:'center'},driverOrdersToolbarTitle:{color:c.text,fontSize:19,fontWeight:'900',textAlign:'right'},driverToolbarRefresh:{minHeight:36,flexDirection:'row-reverse',alignItems:'center',gap:6,paddingHorizontal:12,borderRadius:18,borderWidth:1,borderColor:c.border,backgroundColor:c.surface},driverToolbarRefreshText:{color:c.primary,fontSize:12,fontWeight:'800'},emptyIconWrap:{width:64,height:64,borderRadius:32,alignItems:'center',justifyContent:'center',backgroundColor:c.raised,borderWidth:1,borderColor:c.border},
  offerActions:{flexDirection:'row-reverse',gap:9,marginTop:12},offerTimerWrap:{marginTop:12},offerTimerTrack:{height:5,borderRadius:3,backgroundColor:c.raised,overflow:'hidden'},offerTimerFill:{height:'100%',borderRadius:3,backgroundColor:c.primary},offerTimerText:{color:c.muted,fontSize:11.5,marginTop:6,textAlign:'right'},
  nChips:{flexDirection:'row-reverse',flexWrap:'wrap',gap:8,marginBottom:14},nChip:{minHeight:40,paddingHorizontal:14,borderRadius:20,borderWidth:1,borderColor:c.border,backgroundColor:c.surface,flexDirection:'row-reverse',alignItems:'center',gap:7},nChipOn:{backgroundColor:c.primary,borderColor:c.primary},nChipText:{color:c.muted,fontSize:13,fontWeight:'800'},nChipTextOn:{color:'#0B1411'},nChipAction:{borderColor:c.primary,backgroundColor:'transparent'},nChipActionText:{color:c.primary,fontSize:13,fontWeight:'800'},
  nCard:{borderRadius:24,borderWidth:1,borderColor:c.border,backgroundColor:c.surface,padding:16,overflow:'hidden'},nCardUnread:{borderColor:'#3F6A2E',backgroundColor:'#1B2A22'},nCardRead:{opacity:0.72},nAccent:{position:'absolute',right:0,top:20,bottom:20,width:4,borderTopLeftRadius:2,borderBottomLeftRadius:2,backgroundColor:c.primary},nTop:{flexDirection:'row-reverse',alignItems:'flex-start',gap:13},nTile:{width:52,height:52,borderRadius:17,alignItems:'center',justifyContent:'center',backgroundColor:c.raised,borderWidth:1,borderColor:c.border},nTileUnread:{backgroundColor:'#2B3F22',borderColor:'#4B7A2E'},nMain:{flex:1,minWidth:0},nTitleRow:{flexDirection:'row-reverse',alignItems:'center',justifyContent:'space-between',gap:8},nTitle:{flex:1,color:c.text,fontSize:17,fontWeight:'900',textAlign:'right'},nReadLabel:{color:c.muted,fontSize:11},nNewBadge:{flexDirection:'row-reverse',alignItems:'center',gap:6,paddingHorizontal:10,height:26,borderRadius:13,backgroundColor:'#2A3B1A',borderWidth:1,borderColor:'#4B6A2A'},nNewDot:{width:8,height:8,borderRadius:4,backgroundColor:c.primary},nNewText:{color:c.primary,fontSize:12,fontWeight:'900'},nBody:{color:c.muted,fontSize:14,lineHeight:22,marginTop:5,textAlign:'right'},nDivider:{height:1,backgroundColor:c.border,marginVertical:13},nFooter:{flexDirection:'row-reverse',alignItems:'center',justifyContent:'space-between',gap:10},nOrderChip:{flexDirection:'row-reverse',alignItems:'center',gap:7,paddingHorizontal:11,height:34,borderRadius:12,backgroundColor:c.background,borderWidth:1,borderColor:c.border},nOrderLabel:{color:c.muted,fontSize:12},nOrderCode:{color:c.accent,fontSize:13,fontWeight:'800',writingDirection:'ltr'},nDateRow:{flexDirection:'row',alignItems:'center',gap:8},nDate:{color:c.muted,fontSize:12.5},
  sheetBackdrop:{flex:1,justifyContent:'flex-end',backgroundColor:'rgba(0,0,0,0.6)'},sheet:{backgroundColor:c.surface,borderTopLeftRadius:32,borderTopRightRadius:32,padding:20,paddingBottom:34,gap:16,borderWidth:1,borderColor:c.border},sheetHandle:{alignSelf:'center',width:48,height:5,borderRadius:3,backgroundColor:c.border},sheetHead:{flexDirection:'row-reverse',alignItems:'center',gap:14},sheetClose:{width:42,height:42,borderRadius:21,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:c.border},sheetKicker:{color:c.accent,fontSize:13,fontWeight:'700',textAlign:'right'},sheetTitle:{color:c.text,fontSize:20,fontWeight:'900',textAlign:'right',marginTop:2},sheetBox:{borderRadius:22,borderWidth:1,borderColor:c.border,backgroundColor:c.background,padding:16},sheetBody:{color:c.text,fontSize:15.5,lineHeight:25,textAlign:'right'},sheetCta:{minHeight:58,borderRadius:20,backgroundColor:c.primary,flexDirection:'row-reverse',alignItems:'center',justifyContent:'center',gap:10},sheetCtaText:{color:'#0B1411',fontSize:17,fontWeight:'900'},
  homeTile:{flex:1,minHeight:140,borderRadius:24,padding:14,backgroundColor:c.surface,borderWidth:1,borderColor:c.border},homeTileHot:{backgroundColor:'#1B2A22',borderColor:'#57763D'},homeTileTop:{flexDirection:'row-reverse',alignItems:'center',justifyContent:'space-between'},homeTileIcon:{width:44,height:44,borderRadius:14,alignItems:'center',justifyContent:'center',backgroundColor:c.raised,borderWidth:1,borderColor:c.border},homeTileValue:{color:c.primary,fontSize:32,fontWeight:'900',textAlign:'right',marginTop:10},homeTileLabel:{color:c.text,fontSize:14,fontWeight:'800',textAlign:'right'},homeTileHint:{color:c.muted,fontSize:12,textAlign:'right',marginTop:2},homeTileHintHot:{color:c.accent,fontWeight:'800'},liveOfferBox:{borderColor:'#57763D'},
  oTab:{flex:1,minHeight:54,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:10,borderRadius:17},oTabOn:{backgroundColor:c.primary},oTabText:{color:c.text,fontSize:16,fontWeight:'800'},oTabTextOn:{color:'#0B1411',fontWeight:'900'},oTabCount:{minWidth:28,height:28,paddingHorizontal:8,borderRadius:14,alignItems:'center',justifyContent:'center',backgroundColor:c.surface,borderWidth:1,borderColor:c.border},oTabCountOn:{backgroundColor:'#0B1411',borderColor:'#0B1411'},oTabCountHot:{backgroundColor:c.primary,borderColor:c.primary},oTabCountText:{color:c.text,fontSize:15,fontWeight:'900'},oTabCountTextOn:{color:c.primary},oTabCountTextHot:{color:'#0B1411'},
  radarStage:{height:300,alignItems:'center',justifyContent:'center',marginTop:2},radarButton:{width:150,height:150,borderRadius:75,alignItems:'center',justifyContent:'center',gap:6},radarButtonOn:{backgroundColor:c.primary,borderWidth:0},radarButtonOff:{backgroundColor:c.surface,borderWidth:2,borderStyle:'dashed',borderColor:c.border},radarButtonText:{color:c.muted,fontSize:15,fontWeight:'900'},radarButtonTextOn:{color:'#0B1411'},radarState:{alignItems:'center',marginTop:-6,marginBottom:4},radarStateTitle:{color:c.text,fontSize:22,fontWeight:'900',textAlign:'center'},radarStateHint:{color:c.muted,fontSize:13.5,marginTop:4,textAlign:'center'},
  homeGreeting:{width:'100%',marginTop:6,marginBottom:2,alignItems:'flex-end'},homeGreetingTitle:{alignSelf:'stretch',color:c.text,fontSize:22,fontWeight:'900',textAlign:'right',writingDirection:'rtl'},homeGreetingSub:{alignSelf:'stretch',color:c.muted,fontSize:12.5,marginTop:3,textAlign:'right',writingDirection:'rtl'},
  homePills:{flexDirection:'row',gap:9,marginTop:16,marginBottom:12},homePill:{flex:1,alignItems:'center',paddingVertical:12,paddingHorizontal:6,borderRadius:20,backgroundColor:c.surface,borderWidth:1,borderColor:c.border},homePillHot:{borderColor:c.primary},homePillValue:{color:c.primary,fontSize:24,fontWeight:'900'},homePillLabel:{color:c.muted,fontSize:11.5,marginTop:2,textAlign:'center'},
  homeLive:{borderRadius:22,padding:14,marginBottom:12,backgroundColor:c.surface,borderWidth:1,borderColor:c.primary,borderRightWidth:4},homeLiveHead:{flexDirection:'row-reverse',marginBottom:8},homeLiveKicker:{color:c.primary,fontSize:12.5,fontWeight:'900'},homeLiveMain:{flexDirection:'row-reverse',alignItems:'flex-end',justifyContent:'space-between',gap:10},homeLiveTitle:{color:c.text,fontSize:15,fontWeight:'800',textAlign:'right'},homeLiveSub:{color:c.muted,fontSize:12.5,marginTop:3,textAlign:'right'},homeLiveFee:{color:c.primary,fontSize:22,fontWeight:'900'},homeLiveFeeUnit:{color:c.muted,fontSize:12,fontWeight:'500'},homeLiveCta:{marginTop:12,minHeight:46,borderRadius:15,backgroundColor:c.primary,alignItems:'center',justifyContent:'center'},homeLiveCtaText:{color:'#0B1411',fontSize:14.5,fontWeight:'900'},
  homeActive:{flexDirection:'row-reverse',alignItems:'center',gap:12,padding:14,marginBottom:12,borderRadius:22,backgroundColor:c.surface,borderWidth:1,borderColor:c.border},homeActiveIcon:{width:46,height:46,borderRadius:15,alignItems:'center',justifyContent:'center',backgroundColor:c.raised,borderWidth:1,borderColor:c.border},homeActiveTitle:{color:c.text,fontSize:15,fontWeight:'900',textAlign:'right'},homeActiveSub:{color:c.muted,fontSize:12.5,marginTop:2,textAlign:'right'},
  balanceLabel:{color:c.muted,fontSize:14,textAlign:'center'},balanceValue:{color:c.primary,fontSize:40,fontWeight:'900',textAlign:'center',marginTop:6},balanceUnit:{fontSize:20,fontWeight:'800'},balanceBadge:{marginTop:12,paddingHorizontal:14,minHeight:34,borderRadius:17,alignItems:'center',justifyContent:'center',backgroundColor:c.raised,borderWidth:1,borderColor:c.border},balanceBadgeDue:{borderColor:'#C98A2B'},balanceBadgeText:{color:c.accent,fontSize:13,fontWeight:'800',textAlign:'center'},balanceBadgeTextDue:{color:'#F0CC83'},
  liveCard:{borderRadius:26,borderWidth:1.5,borderColor:'#57763D',backgroundColor:c.background,padding:18,gap:12,shadowColor:c.primary,shadowOpacity:0.25,shadowRadius:22,shadowOffset:{width:0,height:0},elevation:6},liveCardTop:{flexDirection:'row-reverse',alignItems:'center',justifyContent:'space-between'},liveCardCode:{color:c.accent,fontSize:15,fontWeight:'900',writingDirection:'ltr'},liveBadge:{minHeight:38,paddingHorizontal:16,borderRadius:19,backgroundColor:c.primary,alignItems:'center',justifyContent:'center'},liveBadgeText:{color:'#0B1411',fontSize:14,fontWeight:'900'},liveRow:{flexDirection:'row-reverse',alignItems:'flex-start',gap:8},liveDot:{width:10,height:10,borderRadius:5,marginTop:8},liveRowLabel:{color:c.text,fontSize:16,fontWeight:'900'},liveRowValue:{flex:1,color:c.muted,fontSize:16,lineHeight:24,textAlign:'right'},liveDivider:{height:1,backgroundColor:c.border},liveStats:{flexDirection:'row-reverse',alignItems:'center',justifyContent:'space-between',gap:10},liveStat:{color:c.muted,fontSize:15},liveStatValue:{color:c.text,fontSize:16,fontWeight:'900'},liveAccept:{minHeight:62,borderRadius:22,backgroundColor:c.primary,alignItems:'center',justifyContent:'center',shadowColor:c.primary,shadowOpacity:0.35,shadowRadius:14,shadowOffset:{width:0,height:4},elevation:5},liveAcceptText:{color:'#0B1411',fontSize:19,fontWeight:'900'},liveSecondary:{flex:1.6,minHeight:56,borderRadius:20,borderWidth:1,borderColor:c.primary,backgroundColor:c.raised,alignItems:'center',justifyContent:'center'},liveSecondaryText:{color:c.primary,fontSize:15,fontWeight:'900'},liveClose:{flex:1,minHeight:56,borderRadius:20,borderWidth:1,borderColor:c.border,backgroundColor:c.background,alignItems:'center',justifyContent:'center'},liveCloseText:{color:c.text,fontSize:15,fontWeight:'900'},
  versionStamp:{color:c.text,fontSize:13,fontWeight:'800',textAlign:'center',writingDirection:'ltr',marginTop:14,opacity:1},
};
