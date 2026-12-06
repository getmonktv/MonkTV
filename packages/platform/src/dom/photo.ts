// A photo from the device, for browsers and the desktop: the system's file dialog (an <input type=file>), the picked
// image cut to its centre square and drawn at the avatar's size on a canvas, kept as a JPEG data URL. TVs' web builds
// have no file dialog: they leave this out.
import { squareCrop } from '../common';

export function pickPhoto(side: number): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.style.display = 'none';
    const done = (): void => input.remove();
    input.addEventListener('change', () => {
      done();
      const file = input.files?.[0];
      if (!file) resolve(undefined);
      else squareJpeg(file, side).then(resolve, reject);
    });
    // Browsers that have it say when the dialog closes with nothing; the others never answer (nothing waits on it).
    input.addEventListener('cancel', () => {
      done();
      resolve(undefined);
    });
    document.body.appendChild(input);
    input.click();
  });
}

async function squareJpeg(file: Blob, side: number): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = squareCrop(img.naturalWidth, img.naturalHeight, side);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = c.out;
    const g = canvas.getContext('2d');
    if (!g) throw new Error('no canvas');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, c.x, c.y, c.size, c.size, 0, 0, c.out, c.out);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}
