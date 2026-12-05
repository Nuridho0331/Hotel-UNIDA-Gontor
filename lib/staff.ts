import {
  DEFAULT_RATE_TYPE,
  applyRateType,
  normalizeRateType,
  type RateType,
} from "./rates";

export const DEFAULT_STAFF_LIST = [
  "Angga",
  "Hafizh",
  "Mahish",
  "Azda",
  "Fayi'",
  "Thaba'i",
  "Ardian",
  "Ariqoh",
  "Suhail",
  "Rizky",
] as const;

export type StaffName = (typeof DEFAULT_STAFF_LIST)[number] | string;

export type GuestCategory = "Tamu Luar" | "Tamu Dalam";

export type ReservationMeta = {
  staffName: string | null;
  checkOutStaff: string | null;
  checkInHour: number | null;
  checkOutHour: number | null;
  applyCharge: boolean;
  rateType: RateType;
  pic: string | null;
  guestCategory: GuestCategory;
  note: string | null;
};

const STAFF_COLOR_PALETTE = [
  {
    bg: "bg-blue-50",
    text: "text-blue-800",
    ring: "ring-blue-200",
    dot: "bg-blue-600",
    cellBg: "bg-blue-100/90 text-blue-950 border-blue-300",
  },
  {
    bg: "bg-emerald-50",
    text: "text-emerald-800",
    ring: "ring-emerald-200",
    dot: "bg-emerald-600",
    cellBg: "bg-emerald-100/90 text-emerald-950 border-emerald-300",
  },
  {
    bg: "bg-purple-50",
    text: "text-purple-800",
    ring: "ring-purple-200",
    dot: "bg-purple-600",
    cellBg: "bg-purple-100/90 text-purple-950 border-purple-300",
  },
  {
    bg: "bg-amber-50",
    text: "text-amber-900",
    ring: "ring-amber-200",
    dot: "bg-amber-600",
    cellBg: "bg-amber-100/90 text-amber-950 border-amber-300",
  },
  {
    bg: "bg-rose-50",
    text: "text-rose-800",
    ring: "ring-rose-200",
    dot: "bg-rose-600",
    cellBg: "bg-rose-100/90 text-rose-950 border-rose-300",
  },
  {
    bg: "bg-teal-50",
    text: "text-teal-800",
    ring: "ring-teal-200",
    dot: "bg-teal-600",
    cellBg: "bg-teal-100/90 text-teal-950 border-teal-300",
  },
  {
    bg: "bg-indigo-50",
    text: "text-indigo-800",
    ring: "ring-indigo-200",
    dot: "bg-indigo-600",
    cellBg: "bg-indigo-100/90 text-indigo-950 border-indigo-300",
  },
  {
    bg: "bg-pink-50",
    text: "text-pink-800",
    ring: "ring-pink-200",
    dot: "bg-pink-600",
    cellBg: "bg-pink-100/90 text-pink-950 border-pink-300",
  },
  {
    bg: "bg-cyan-50",
    text: "text-cyan-800",
    ring: "ring-cyan-200",
    dot: "bg-cyan-600",
    cellBg: "bg-cyan-100/90 text-cyan-950 border-cyan-300",
  },
  {
    bg: "bg-orange-50",
    text: "text-orange-800",
    ring: "ring-orange-200",
    dot: "bg-orange-600",
    cellBg: "bg-orange-100/90 text-orange-950 border-orange-300",
  },
];

export function getStaffColor(staffName: string | null | undefined) {
  if (!staffName || !staffName.trim()) {
    return {
      bg: "bg-stone-100",
      text: "text-stone-700",
      ring: "ring-stone-200",
      dot: "bg-stone-500",
      cellBg: "bg-stone-100 text-stone-800 border-stone-300",
    };
  }

  const normalized = staffName.trim().toLowerCase();
  const knownIndex = DEFAULT_STAFF_LIST.findIndex(
    (s) => s.toLowerCase() === normalized
  );
  if (knownIndex >= 0) {
    return STAFF_COLOR_PALETTE[knownIndex % STAFF_COLOR_PALETTE.length];
  }

  let hash = 0;
  for (let i = 0; i < normalized.length; i++) {
    hash = (hash * 31 + normalized.charCodeAt(i)) >>> 0;
  }
  return STAFF_COLOR_PALETTE[hash % STAFF_COLOR_PALETTE.length];
}

/**
 * Rumus Charge Check-In sesuai Spreadsheet Administrasi Hotel UNIDA Gontor:
 * IF(L3<=5,"50%",IF(L3<=7,"40%",IF(L3<=9,"30%",IF(L3<=11,"20%",IF(L3<=13,"10%",IF(L3>=22,"10%",0%))))))
 */
export function calcCheckInChargePct(
  hour: number | null | undefined
): number {
  if (hour === null || hour === undefined || Number.isNaN(Number(hour))) {
    return 0;
  }
  const h = Math.floor(Number(hour));
  if (h < 0 || h > 23) return 0;
  if (h <= 5) return 50;
  if (h <= 7) return 40;
  if (h <= 9) return 30;
  if (h <= 11) return 20;
  if (h <= 13) return 10;
  if (h >= 22) return 10;
  return 0;
}

/**
 * Rumus Charge Check-Out sesuai Spreadsheet Administrasi Hotel UNIDA Gontor:
 * IF(R3<13,"0%",IF(R3<=15,"10%",IF(R3<=17,"20%",IF(R3<=22,"100%",0%))))
 */
export function calcCheckOutChargePct(
  hour: number | null | undefined
): number {
  if (hour === null || hour === undefined || Number.isNaN(Number(hour))) {
    return 0;
  }
  const h = Math.floor(Number(hour));
  if (h < 0 || h > 23) return 0;
  if (h < 13) return 0;
  if (h <= 15) return 10;
  if (h <= 17) return 20;
  return 100;
}

/**
 * Rumus Billing Spreadsheet:
 * BILLING = (RATE * STAY) + (RATE * CheckInCharge%) + (RATE * CheckOutCharge%)
 */
export function calcHotelBilling(params: {
  rate: number;
  nights: number;
  rateType?: RateType | string | null;
  checkInHour?: number | null;
  checkOutHour?: number | null;
  applyCharge?: boolean;
}) {
  const baseRoomRate = Math.max(0, Math.round(params.rate || 0));
  const rateType = normalizeRateType(params.rateType);
  const rate = applyRateType(baseRoomRate, rateType);
  const nights = Math.max(0, Math.round(params.nights || 0));
  const apply = params.applyCharge ?? false;

  const inPct = apply ? calcCheckInChargePct(params.checkInHour) : 0;
  const outPct = apply ? calcCheckOutChargePct(params.checkOutHour) : 0;

  const baseStayAmount = rate * nights;
  const inChargeAmount = Math.round((rate * inPct) / 100);
  const outChargeAmount = Math.round((rate * outPct) / 100);
  const totalBilling = baseStayAmount + inChargeAmount + outChargeAmount;

  const totalPrice =
    totalBilling > 0 ? totalBilling : rate * Math.max(1, nights);

  return {
    baseRoomRate,
    rateType,
    rate,
    nights,
    inPct,
    outPct,
    checkInChargePct: inPct,
    checkOutChargePct: outPct,
    baseStayAmount,
    baseTotal: baseStayAmount,
    inChargeAmount,
    outChargeAmount,
    checkInChargeAmount: inChargeAmount,
    checkOutChargeAmount: outChargeAmount,
    totalBilling: totalPrice,
    totalPrice,
  };
}

export function parseStaffAndNote(
  value: string | null | undefined
): ReservationMeta {
  const empty: ReservationMeta = {
    staffName: null,
    checkOutStaff: null,
    checkInHour: null,
    checkOutHour: null,
    applyCharge: false,
    rateType: DEFAULT_RATE_TYPE,
    pic: null,
    guestCategory: "Tamu Luar",
    note: null,
  };

  if (!value) return empty;

  const trimmed = value.trim();

  // Format baru: [HUGMETA:{...}] Catatan...
  const metaMatch = trimmed.match(/^\[HUGMETA:(\{[^\]]+\})\]\s*([\s\S]*)$/);
  if (metaMatch) {
    try {
      const parsed = JSON.parse(metaMatch[1]);
      const note = metaMatch[2]?.trim() || null;
      return {
        staffName:
          typeof parsed.inStaff === "string" && parsed.inStaff.trim()
            ? parsed.inStaff.trim()
            : null,
        checkOutStaff:
          typeof parsed.outStaff === "string" && parsed.outStaff.trim()
            ? parsed.outStaff.trim()
            : null,
        checkInHour:
          typeof parsed.inHour === "number" &&
          parsed.inHour >= 0 &&
          parsed.inHour <= 23
            ? parsed.inHour
            : null,
        checkOutHour:
          typeof parsed.outHour === "number" &&
          parsed.outHour >= 0 &&
          parsed.outHour <= 23
            ? parsed.outHour
            : null,
        applyCharge: Boolean(parsed.chg),
        rateType: normalizeRateType(parsed.rt),
        pic:
          typeof parsed.pic === "string" && parsed.pic.trim()
            ? parsed.pic.trim()
            : null,
        guestCategory:
          parsed.cat === "Tamu Dalam" ? "Tamu Dalam" : "Tamu Luar",
        note,
      };
    } catch {
      // Lanjut ke parser lama jika JSON gagal
    }
  }

  // Pola lama 1: [Staf: Angga] Catatan tambahan...
  const bracketMatch = trimmed.match(
    /^\[(?:Staf|Staff):\s*([^\]]+)\]\s*([\s\S]*)$/i
  );
  if (bracketMatch) {
    return {
      ...empty,
      staffName: bracketMatch[1].trim() || null,
      note: bracketMatch[2].trim() || null,
    };
  }

  // Pola lama 2: Staf: Angga - Catatan tambahan...
  const colonMatch = trimmed.match(
    /^(?:Staf|Staff):\s*([a-zA-Z0-9\s'-]+?)(?:\s*[-|–]\s*([\s\S]*))?$/i
  );
  if (colonMatch) {
    return {
      ...empty,
      staffName: colonMatch[1].trim() || null,
      note: colonMatch[2]?.trim() || null,
    };
  }

  return { ...empty, note: trimmed || null };
}

export function formatStaffAndNote(
  staffOrMeta: string | Partial<ReservationMeta> | null | undefined,
  noteArg?: string | null | undefined
): string {
  if (typeof staffOrMeta === "object" && staffOrMeta !== null) {
    const cleanNote = (
      noteArg !== undefined ? noteArg : staffOrMeta.note
    )?.trim();
    const payload: Record<string, unknown> = {};
    if (staffOrMeta.staffName?.trim()) {
      payload.inStaff = staffOrMeta.staffName.trim();
    }
    if (staffOrMeta.checkOutStaff?.trim()) {
      payload.outStaff = staffOrMeta.checkOutStaff.trim();
    }
    if (
      typeof staffOrMeta.checkInHour === "number" &&
      !Number.isNaN(staffOrMeta.checkInHour)
    ) {
      payload.inHour = Math.floor(staffOrMeta.checkInHour);
    }
    if (
      typeof staffOrMeta.checkOutHour === "number" &&
      !Number.isNaN(staffOrMeta.checkOutHour)
    ) {
      payload.outHour = Math.floor(staffOrMeta.checkOutHour);
    }
    if (staffOrMeta.applyCharge) {
      payload.chg = 1;
    }
    if (
      staffOrMeta.rateType &&
      staffOrMeta.rateType !== DEFAULT_RATE_TYPE
    ) {
      payload.rt = normalizeRateType(staffOrMeta.rateType);
    }
    if (staffOrMeta.pic?.trim()) {
      payload.pic = staffOrMeta.pic.trim();
    }
    if (staffOrMeta.guestCategory === "Tamu Dalam") {
      payload.cat = "Tamu Dalam";
    }

    if (Object.keys(payload).length === 0) {
      return cleanNote || "";
    }

    const prefix = `[HUGMETA:${JSON.stringify(payload)}]`;
    return cleanNote ? `${prefix} ${cleanNote}` : prefix;
  }

  const cleanStaff =
    typeof staffOrMeta === "string" ? staffOrMeta.trim() : "";
  const cleanNote = noteArg?.trim();

  if (cleanStaff) {
    const prefix = `[HUGMETA:${JSON.stringify({ inStaff: cleanStaff })}]`;
    return cleanNote ? `${prefix} ${cleanNote}` : prefix;
  }

  return cleanNote || "";
}
