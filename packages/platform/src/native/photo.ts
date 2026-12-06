// A photo from the device's library (expo-image-picker: the system's photo picker), decoded at twice the avatar's size
// at most, cut to its centre square and scaled to the avatar (expo-image-manipulator), kept as a JPEG data URL. Phones
// and tablets crop it first in the system's square editor; Android TV, where an editor is no use with a remote, takes
// the centre, as ARVIO.
import { launchImageLibraryAsync } from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { squareCrop } from '../common';

export const photoPicker =
  (edit: boolean) =>
  async (side: number): Promise<string | undefined> => {
    const r = await launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: edit,
      aspect: [1, 1],
      quality: 1,
    });
    const a = r.canceled ? undefined : r.assets[0];
    if (!a) return undefined;
    // A camera's 12 MP photo is never held whole: it is downsampled while it decodes.
    const k = Math.min(1, (2 * side) / Math.max(1, Math.min(a.width, a.height)));
    const load = ImageManipulator.manipulate(a.uri, {
      maxWidth: Math.ceil(a.width * k),
      maxHeight: Math.ceil(a.height * k),
    });
    const small = await load.renderAsync();
    const c = squareCrop(small.width, small.height, side);
    const cut = ImageManipulator.manipulate(small)
      .crop({ originX: c.x, originY: c.y, width: c.size, height: c.size })
      .resize({ width: c.out, height: c.out });
    try {
      const image = await cut.renderAsync();
      const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.85, base64: true });
      image.release();
      if (!saved.base64) throw new Error('no image data');
      return `data:image/jpeg;base64,${saved.base64}`;
    } finally {
      cut.release();
      small.release();
      load.release();
    }
  };
