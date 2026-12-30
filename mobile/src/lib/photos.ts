/** Choosing a photo and turning it into an upload, the same way on phones and the web. */

import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

export function photoForm(asset: ImagePicker.ImagePickerAsset, fallbackName = 'photo.jpg') {
  const form = new FormData();
  if (Platform.OS === 'web' && asset.file) {
    form.append('file', asset.file, asset.file.name || fallbackName);
  } else {
    // React Native's FormData takes a file description instead of a Blob.
    form.append('file', { uri: asset.uri, name: asset.fileName ?? fallbackName, type: asset.mimeType ?? 'image/jpeg' } as unknown as Blob);
  }
  return form;
}

/** A square crop from the library, or null if the person cancelled. */
export async function choosePhoto() {
  const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.9 });
  return picked.canceled || !picked.assets[0] ? null : photoForm(picked.assets[0]);
}
