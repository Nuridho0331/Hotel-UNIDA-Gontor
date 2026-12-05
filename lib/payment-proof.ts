/**
 * Validasi foto bukti pembayaran (data URL base64) di sisi server.
 * Dipakai untuk bukti yang diunggah resepsionis (DP manual, pelunasan,
 * walk-in) — termasuk foto yang diambil langsung dari kamera HP.
 */

export const MAX_PROOF_BYTES = 700 * 1024;

export function isValidProofImage(dataUrl: unknown): dataUrl is string {
  if (typeof dataUrl !== "string") return false;

  const match =
    /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(
      dataUrl
    );

  if (!match) return false;

  const encoded = match[2];

  if (encoded.length > Math.ceil(MAX_PROOF_BYTES / 3) * 4 + 4) {
    return false;
  }

  const bytes = Buffer.from(encoded, "base64");

  if (!bytes.length || bytes.length > MAX_PROOF_BYTES) {
    return false;
  }

  const mime = match[1];

  if (mime === "jpeg") {
    return (
      bytes.length > 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff
    );
  }

  if (mime === "png") {
    return bytes
      .subarray(0, 8)
      .equals(Buffer.from("89504e470d0a1a0a", "hex"));
  }

  return (
    bytes.length > 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  );
}
