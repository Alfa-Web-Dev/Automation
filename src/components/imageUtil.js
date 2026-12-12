// Turns a chosen picture into a small square image (centre-cropped) so it is cheap to
// store. The backend keeps it in one Google Sheets cell, which holds 50,000 characters,
// so we shrink until it fits comfortably.
const MAX_CHARS = 40000;

export function fileToLogo(file) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) return reject(new Error('Please choose an image file.'));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const side = Math.min(img.width, img.height);
      for (const size of [128, 96, 64]) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        canvas.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
        let out = canvas.toDataURL('image/webp', 0.85);
        if (!out.startsWith('data:image/webp')) out = canvas.toDataURL('image/png');
        if (out.length <= MAX_CHARS) return resolve(out);
      }
      reject(new Error('That picture is too detailed. Try a simpler logo.'));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read that image.'));
    };
    img.src = url;
  });
}
