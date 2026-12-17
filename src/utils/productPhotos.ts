export interface ProcessedProductPhoto {
  thumb: string;
  full: string;
}

const THUMB_MAX_DIMENSION = 360;
const FULL_MAX_DIMENSION = 1400;
const MAX_THUMB_LENGTH = 135_000;
const MAX_FULL_LENGTH = 760_000;

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Не удалось прочитать изображение. Выберите другой файл.'));
    };
    img.src = objectUrl;
  });
}

function renderResizedDataUrl(
  img: HTMLImageElement,
  maxDimension: number,
  maxLength: number,
  preferredMime: 'image/webp' | 'image/jpeg',
): string {
  const srcWidth = img.naturalWidth || img.width || 1;
  const srcHeight = img.naturalHeight || img.height || 1;
  const initialScale = Math.min(1, maxDimension / Math.max(srcWidth, srcHeight));

  const scaleFactors = [1, 0.85, 0.7, 0.55];
  const qualities = [0.86, 0.78, 0.68, 0.58, 0.48];
  const mimes: Array<'image/webp' | 'image/jpeg'> =
    preferredMime === 'image/webp' ? ['image/webp', 'image/jpeg'] : ['image/jpeg'];

  for (const scaleFactor of scaleFactors) {
    const targetWidth = Math.max(1, Math.round(srcWidth * initialScale * scaleFactor));
    const targetHeight = Math.max(1, Math.round(srcHeight * initialScale * scaleFactor));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Браузер не поддерживает обработку изображений.');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    for (const mime of mimes) {
      for (const quality of qualities) {
        const dataUrl = canvas.toDataURL(mime, quality);
        if (
          dataUrl.startsWith(`data:${mime};base64,`) &&
          dataUrl.length <= maxLength
        ) {
          return dataUrl;
        }
      }
    }
  }

  throw new Error('Изображение слишком большое для сохранения. Выберите файл поменьше.');
}

export async function processProductPhotoFile(file: File): Promise<ProcessedProductPhoto> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Можно загрузить только файл изображения (JPG, PNG, WEBP, GIF).');
  }
  const img = await loadImageElement(file);
  const thumb = renderResizedDataUrl(img, THUMB_MAX_DIMENSION, MAX_THUMB_LENGTH, 'image/webp');
  const full = renderResizedDataUrl(img, FULL_MAX_DIMENSION, MAX_FULL_LENGTH, 'image/webp');
  return {thumb, full};
}
