export async function encodeImage(
  pixels: Uint8ClampedArray<ArrayBuffer>,
  width: number,
  height: number,
  type: 'image/png' | 'image/jpeg' = 'image/png',
): Promise<Blob> {
  const surface = new OffscreenCanvas(width, height);
  const context = surface.getContext('2d');
  if (!context) throw new Error('Image encoding is unavailable.');
  context.putImageData(new ImageData(pixels, width, height), 0, 0);
  return surface.convertToBlob({ type, quality: 0.82 });
}
export async function thumbnailData(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('Thumbnail encoding failed.'));
    reader.onerror = () => reject(new Error('Thumbnail encoding failed.'));
    reader.readAsDataURL(blob);
  });
}
