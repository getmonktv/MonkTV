// A link as a QR code: the modules as one SVG path (QrCode.tsx draws it).
import { encode } from 'uqr';

/** A link as a QR code without its quiet zone: one SVG path of unit squares, a row's run of dark modules as one
 *  rectangle. */
export function qrPath(url: string): { size: number; path: string } {
  const { data, size } = encode(url, { ecc: 'M', border: 0 });
  let path = '';
  for (let y = 0; y < size; y++) {
    const row = data[y]!;
    for (let x = 0; x < size; x++) {
      if (!row[x]) continue;
      let end = x;
      while (end + 1 < size && row[end + 1]) end++;
      path += `M${x} ${y}h${end - x + 1}v1h-${end - x + 1}z`;
      x = end;
    }
  }
  return { size, path };
}
