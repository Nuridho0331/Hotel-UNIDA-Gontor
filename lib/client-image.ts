/**
 * Helper client-side untuk membaca file foto bukti pembayaran
 * (baik dari Galeri maupun Kamera HP langsung) dan otomatis
 * mengecilkan ukurannya menggunakan Canvas agar selalu <= 650 KB
 * dalam format data:image/jpeg;base64,... yang diterima server.
 */

const TARGET_MAX_BYTES = 650 * 1024;
const MAX_DIMENSION = 1400;

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIndex = dataUrl.indexOf(",");
  if (commaIndex === -1) return dataUrl.length;
  const base64 = dataUrl.slice(commaIndex + 1);
  return Math.floor((base64.length * 3) / 4);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Gagal membaca file gambar."));
      }
    };
    reader.onerror = () => reject(new Error("Gagal membaca file gambar."));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(
        new Error(
          "Format gambar tidak didukung. Gunakan foto JPG, PNG, atau WebP."
        )
      );
    img.src = src;
  });
}

export async function prepareProofImageDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("File yang dipilih harus berupa gambar/foto.");
  }

  const rawDataUrl = await readFileAsDataUrl(file);

  // Jika sudah JPG/PNG/WebP dan ukurannya sudah kecil (< 650 KB), langsung pakai
  const isSupportedMime = /^data:image\/(jpeg|png|webp);base64,/.test(
    rawDataUrl
  );
  if (
    isSupportedMime &&
    estimateDataUrlBytes(rawDataUrl) <= TARGET_MAX_BYTES
  ) {
    return rawDataUrl;
  }

  // Jika dari kamera HP (biasanya 2MB - 8MB) atau perlu dikompresi,
  // perkecil dimensi & kompres ke JPEG.
  const img = await loadImageElement(rawDataUrl);

  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;

  if (!width || !height) {
    throw new Error("Gambar tidak valid.");
  }

  if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
    const ratio = Math.min(MAX_DIMENSION / width, MAX_DIMENSION / height);
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Browser tidak mendukung pemrosesan gambar.");
  }

  // Beri background putih untuk gambar transparan
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const qualities = [0.82, 0.72, 0.62, 0.5, 0.4];
  for (const q of qualities) {
    const compressed = canvas.toDataURL("image/jpeg", q);
    if (estimateDataUrlBytes(compressed) <= TARGET_MAX_BYTES) {
      return compressed;
    }
  }

  // Jika masih terlalu besar, perkecil lagi dimensinya
  const smallCanvas = document.createElement("canvas");
  smallCanvas.width = Math.max(1, Math.round(width * 0.7));
  smallCanvas.height = Math.max(1, Math.round(height * 0.7));
  const smallCtx = smallCanvas.getContext("2d");
  if (!smallCtx) {
    throw new Error("Gagal mengompresi foto.");
  }
  smallCtx.fillStyle = "#ffffff";
  smallCtx.fillRect(0, 0, smallCanvas.width, smallCanvas.height);
  smallCtx.drawImage(
    canvas,
    0,
    0,
    smallCanvas.width,
    smallCanvas.height
  );

  const finalDataUrl = smallCanvas.toDataURL("image/jpeg", 0.6);
  if (estimateDataUrlBytes(finalDataUrl) > TARGET_MAX_BYTES) {
    throw new Error(
      "Ukuran foto terlalu besar. Coba ambil ulang foto dengan resolusi lebih rendah."
    );
  }

  return finalDataUrl;
}
