// Photos are made smaller in the browser before they are kept: 1600 px on the long side, JPEG.

const LONG_SIDE = 1600;
const QUALITY = 0.82;

/** A smaller JPEG of a picture. If the browser cannot read it, the picture as it came. */
export async function shrink(file: Blob): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const s = Math.min(1, LONG_SIDE / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * s);
    c.height = Math.round(bmp.height * s);
    c.getContext('2d')?.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', QUALITY));
    return blob ?? file;
  } catch {
    return file;
  }
}
