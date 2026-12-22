import { ActionSheetIOS, Alert, Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { holdAppUpdate } from '@/lib/app-updates';

export type PhotoSource = 'camera' | 'library';

let showPhotoSourceSheet: (() => void) | null = null;
let resolvePhotoSource: ((source: PhotoSource | null) => void) | null = null;

export function registerPhotoPickerPresenter(presenter: () => void) {
  showPhotoSourceSheet = presenter;
  return () => {
    if (showPhotoSourceSheet === presenter) showPhotoSourceSheet = null;
    resolvePhotoSource?.(null);
    resolvePhotoSource = null;
  };
}

export function settlePhotoSource(source: PhotoSource | null) {
  resolvePhotoSource?.(source);
  resolvePhotoSource = null;
}

function choosePhotoSource(): Promise<PhotoSource | null> {
  // On iPhone the app's own sheet cannot open over another open sheet (the shop's «الغلاف والشعار» sheet, an item sheet):
  // nothing shows and the screen stops answering. The system's own sheet opens over anything, and the photo library
  // can open as soon as it answers.
  if (Platform.OS === 'ios') {
    return new Promise((resolve) => {
      ActionSheetIOS.showActionSheetWithOptions(
        { title: 'إضافة صورة', options: ['اختيار من المعرض', 'التقاط صورة بالكاميرا', 'إلغاء'], cancelButtonIndex: 2 },
        (index) => resolve(index === 0 ? 'library' : index === 1 ? 'camera' : null),
      );
    });
  }
  return new Promise((resolve) => {
    if (!showPhotoSourceSheet) return resolve(null);
    resolvePhotoSource?.(null);
    resolvePhotoSource = resolve;
    showPhotoSourceSheet();
  });
}

export async function launchPhotoPicker(options: ImagePicker.ImagePickerOptions): Promise<ImagePicker.ImagePickerResult | null> {
  const source = await choosePhotoSource();
  if (!source) return null;

  // The camera or gallery takes the screen: a new app version must not restart the app before the photo comes back.
  holdAppUpdate('photo-picker', true);
  try {
    if (source === 'camera') {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('صلاحية الكاميرا مطلوبة', 'اسمح للتطبيق باستخدام الكاميرا لتصوير الصورة.');
        return null;
      }
      return await ImagePicker.launchCameraAsync({ ...options, allowsMultipleSelection: false, selectionLimit: 1 });
    }

    return await ImagePicker.launchImageLibraryAsync({ ...options, legacy: Platform.OS === 'android' });
  } catch {
    Alert.alert('تعذّرت إضافة الصورة', source === 'camera' ? 'ما قدرنا نفتح الكاميرا. جرّب مرة ثانية.' : 'ما قدرنا نفتح معرض الصور. جرّب مرة ثانية.');
    return null;
  } finally {
    // Released a little later, so the screen that asked for the photo has taken it first.
    setTimeout(() => holdAppUpdate('photo-picker', false), 10_000);
  }
}
