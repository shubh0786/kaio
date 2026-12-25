/**
 * Shared photo-evidence compression for record screens.
 *
 * Photos are stored as data URLs in localStorage (~5 MB per origin), so a
 * picked photo is always downscaled and re-encoded as JPEG and must fit a
 * hard character cap before it can be stored — never the raw camera file.
 * Same approach and cap as the cleaning photo map.
 */

/** Max length of a stored photo data URL (~150 KB of image after base64). */
export const MAX_PHOTO_DATA_URL_CHARS = 200_000;

/** Photo types safe to decode and re-encode. SVG is excluded (script risk). */
export const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif';
const PHOTO_MIME_TYPES = new Set(PHOTO_ACCEPT.split(','));

export class PhotoError extends Error {}

export function isSupportedPhotoType(mimeType: string): boolean {
  return PHOTO_MIME_TYPES.has(mimeType.toLowerCase());
}

/** True only for a JPEG data URL within the storage cap. */
export function isStorablePhotoDataUrl(
  dataUrl: string,
  maxChars: number = MAX_PHOTO_DATA_URL_CHARS,
): boolean {
  return dataUrl.startsWith('data:image/jpeg;base64,') && dataUrl.length <= maxChars;
}

/**
 * Downscale + re-encode a picked photo to a JPEG data URL that fits the
 * cap, stepping size then quality down. Throws PhotoError with a
 * user-ready message when the file is not a supported photo, cannot be
 * decoded on this device, or still does not fit after compression.
 */
export async function compressPhotoToDataUrl(
  file: File,
  maxChars: number = MAX_PHOTO_DATA_URL_CHARS,
): Promise<string> {
  if (!isSupportedPhotoType(file.type)) {
    throw new PhotoError('Attach a photo (JPEG, PNG, WebP or HEIC).');
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () =>
        reject(new PhotoError('Could not read that photo on this device. Try another one.'));
      image.src = url;
    });

    let smallest = '';
    for (const maxDimension of [1024, 768, 512]) {
      const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      // White backdrop so transparent PNGs don't turn black as JPEG.
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.72, 0.55, 0.4]) {
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (!smallest || dataUrl.length < smallest.length) smallest = dataUrl;
        if (isStorablePhotoDataUrl(dataUrl, maxChars)) return dataUrl;
      }
    }
    if (smallest && isStorablePhotoDataUrl(smallest, maxChars)) return smallest;
    throw new PhotoError(
      'That photo is too large to store on this device, even compressed. Try a closer crop.',
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}
