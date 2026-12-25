// A screenshot, made small enough to send: at most 1568 pixels on its long side as a JPEG. Text on a phone screenshot
// stays readable at that size, and it costs Claude a fraction of the full picture.
export const LONG_SIDE = 1568;
/** base64 characters: under what the trip server accepts for one picture (CLAUDE_RELAY.maxPictureChars) */
export const MAX_CHARS = 680_000;

export function fitSize(w: number, h: number, long = LONG_SIDE): { w: number; h: number } {
  const k = Math.min(1, long / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** The picture as base64 JPEG, without the "data:" start. */
export async function shrinkPicture(file: Blob): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (!img.naturalWidth) throw new Error('empty');
    const canvas = document.createElement('canvas');
    for (const [long, quality] of [[LONG_SIDE, 0.85], [LONG_SIDE, 0.65], [1200, 0.6], [900, 0.5]] as const) {
      const { w, h } = fitSize(img.naturalWidth, img.naturalHeight, long);
      canvas.width = w; canvas.height = h;
      const g = canvas.getContext('2d');
      if (!g) break;
      g.fillStyle = 'white';
      g.fillRect(0, 0, w, h);
      g.drawImage(img, 0, 0, w, h);
      const data = canvas.toDataURL('image/jpeg', quality).split(',')[1] ?? '';
      if (data.startsWith('/9j/') && data.length <= MAX_CHARS) return data;
    }
    throw new Error('too large');
  } catch {
    throw new Error('That picture could not be opened. Try a screenshot of it.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
