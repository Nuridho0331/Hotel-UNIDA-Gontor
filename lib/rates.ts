/**
 * Jenis tarif kamar Hotel UNIDA Gontor.
 * Semua dihitung dari harga dasar kamar (Reguler Rate).
 * Contoh Reguler 565.000 → Special 508.500 (90%), Muhsin 395.500 (70%),
 * Season 621.500 (+10%), Best Price 339.000 (diskon 40%).
 */
export const RATE_TYPES = [
  { key: "REGULER", label: "Reguler Rate", multiplier: 1.0, hint: "Harga normal" },
  { key: "SPECIAL", label: "Special Rate", multiplier: 0.9, hint: "Diskon 10%" },
  { key: "MUHSIN", label: "Muhsin Rate", multiplier: 0.7, hint: "Diskon 30%" },
  { key: "SEASON", label: "Season Rate", multiplier: 1.1, hint: "Naik 10%" },
  { key: "BEST_PRICE", label: "Best Price Rate", multiplier: 0.6, hint: "Diskon 40%" },
] as const;

export type RateType = (typeof RATE_TYPES)[number]["key"];

export const DEFAULT_RATE_TYPE: RateType = "REGULER";

export function normalizeRateType(value: unknown): RateType {
  return RATE_TYPES.some((r) => r.key === value)
    ? (value as RateType)
    : DEFAULT_RATE_TYPE;
}

export function getRateInfo(value: unknown) {
  const key = normalizeRateType(value);
  return RATE_TYPES.find((r) => r.key === key)!;
}

/** Harga per malam setelah jenis tarif diterapkan (dibulatkan ke ratusan rupiah). */
export function applyRateType(basePrice: number, value: unknown): number {
  const { multiplier } = getRateInfo(value);
  return Math.round((basePrice * multiplier) / 100) * 100;
}
