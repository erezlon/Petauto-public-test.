import type { TriageImageType } from '../../lib/ai/provider.js';
import { badRequest } from '../../lib/errors.js';
import { MAX_IMAGE_BYTES } from './schemas.js';

export interface DecodedImage {
  contentType: TriageImageType;
  ext: 'jpg' | 'png' | 'webp';
  bytes: Uint8Array;
  dataBase64: string;
}

const EXT: Record<TriageImageType, DecodedImage['ext']> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/** The declared type must match the file's own signature; a field is not proof. */
export function sniffImageType(b: Uint8Array): TriageImageType | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (
    b.length >= 8 &&
    b[0] === 0x89 &&
    b[1] === 0x50 &&
    b[2] === 0x4e &&
    b[3] === 0x47 &&
    b[4] === 0x0d &&
    b[5] === 0x0a &&
    b[6] === 0x1a &&
    b[7] === 0x0a
  )
    return 'image/png';
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to));

/** Decodes and checks each photo: size, and that the bytes are the kind of image they claim to be. */
export function decodeImages(images: { contentType: TriageImageType; dataBase64: string }[]): DecodedImage[] {
  return images.map((img, i) => {
    const path = `body.images.${i}.dataBase64`;
    const bytes = new Uint8Array(Buffer.from(img.dataBase64, 'base64'));
    if (bytes.length === 0) throw badRequest([{ path, message: 'Empty image' }]);
    if (bytes.length > MAX_IMAGE_BYTES)
      throw badRequest([{ path, message: `Image larger than ${MAX_IMAGE_BYTES} bytes` }]);
    const actual = sniffImageType(bytes);
    if (actual !== img.contentType)
      throw badRequest([{ path, message: `Not a ${img.contentType} image` }], 'Image bytes do not match contentType');
    return { contentType: img.contentType, ext: EXT[img.contentType], bytes, dataBase64: img.dataBase64 };
  });
}
