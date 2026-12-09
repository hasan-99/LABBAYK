import { Alert, Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';

type PhotoSource = 'camera' | 'library';

function choosePhotoSource(): Promise<PhotoSource | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (source: PhotoSource | null) => {
      if (settled) return;
      settled = true;
      resolve(source);
    };

    Alert.alert('إضافة صورة', 'كيف بتحب تضيف الصورة؟', [
      { text: 'التقاط صورة بالكاميرا', onPress: () => finish('camera') },
      { text: 'اختيار صورة من المعرض', onPress: () => finish('library') },
      { text: 'إلغاء', style: 'cancel', onPress: () => finish(null) },
    ], { cancelable: true, onDismiss: () => finish(null) });
  });
}

export async function launchPhotoPicker(options: ImagePicker.ImagePickerOptions): Promise<ImagePicker.ImagePickerResult | null> {
  const source = await choosePhotoSource();
  if (!source) return null;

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
  }
}
