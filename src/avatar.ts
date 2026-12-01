// 将用户选择的图片裁成轻量头像，避免把原图写进应用状态。
export async function makeAvatar(file: File): Promise<string> {
  if (file.size > 20 * 1024 * 1024) throw new Error('头像图片不能超过 20 MB。');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => { throw new Error('无法读取这张图片，请选择 JPG、PNG 或 WebP 图片。'); });
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 192;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法生成头像。');
    const edge = Math.min(image.naturalWidth, image.naturalHeight);
    if (!edge) throw new Error('图片没有有效尺寸。');
    context.drawImage(image, (image.naturalWidth - edge) / 2, (image.naturalHeight - edge) / 2, edge, edge, 0, 0, 192, 192);
    return canvas.toDataURL('image/webp', 0.86);
  } finally {
    URL.revokeObjectURL(url);
  }
}
