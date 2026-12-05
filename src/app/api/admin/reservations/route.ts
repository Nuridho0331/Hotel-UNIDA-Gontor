import { randomBytes } from "crypto";
import { hash } from "bcryptjs";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "../../../../../auth";
import { prisma } from "../../../../../lib/prisma";
import {
  DP_EXPIRED_NOTE,
  expirePendingDpReservations,
  getDpDeadline,
  getDpExpiryOriginalNote,
  getDpHoldCutoff,
  isDpExpiredNote,
} from "../../../../../lib/reservation-expiry";
import {
  DEFAULT_STAFF_LIST,
  calcHotelBilling,
  formatStaffAndNote,
  parseStaffAndNote,
} from "../../../../../lib/staff";
import { normalizeRateType } from "../../../../../lib/rates";
import { isValidProofImage } from "../../../../../lib/payment-proof";

export const dynamic = "force-dynamic";

const DAY_MS = 24 * 60 * 60 * 1000;
const STAFF_LIST_SETTING_KEY = "HOTEL_STAFF_LIST";

const BLOCKING_STATUSES = [
  "WAITING_DP_VERIFICATION",
  "CONFIRMED",
  "CHECKED_IN",
] as const;

class ActionError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

async function requireAdmin() {
  const session = await auth();

  if (!session?.user?.id) {
    throw new ActionError(
      401,
      "Silakan login terlebih dahulu."
    );
  }

  if (session.user.role !== "ADMIN") {
    throw new ActionError(
      403,
      "Hanya admin yang boleh mengakses fitur ini."
    );
  }

  return session.user.id;
}

function handleError(error: unknown) {
  if (error instanceof ActionError) {
    return NextResponse.json(
      { message: error.message },
      { status: error.status }
    );
  }

  console.error("ADMIN RESERVATIONS ERROR:", error);

  return NextResponse.json(
    { message: "Terjadi kesalahan pada server." },
    { status: 500 }
  );
}

const noStore = {
  headers: {
    "Cache-Control": "private, no-store",
  },
};

function readProofImage(body: unknown): string | null {
  const raw = (body as { proofImage?: unknown } | null)?.proofImage;

  if (raw === undefined || raw === null || raw === "") {
    return null;
  }

  if (!isValidProofImage(raw)) {
    throw new ActionError(
      400,
      "Foto bukti tidak valid. Gunakan JPG/PNG/WebP maksimal 700 KB."
    );
  }

  return raw;
}

function requireProofForMethod(
  method: string | undefined,
  proofImage: string | null
) {
  if (method && method !== "CASH" && !proofImage) {
    throw new ActionError(
      400,
      "Foto bukti transfer/QRIS wajib dilampirkan."
    );
  }
}

function generateBookingCode() {
  const now = new Date();

  const date = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("");

  const random = randomBytes(3)
    .toString("hex")
    .toUpperCase();

  return `HUG-${date}-${random}`;
}

function parseHotelDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    return null;
  }

  return date;
}

function parseHourOption(value: unknown): number | null {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 23) {
    return null;
  }
  return n;
}

async function getHotelStaffList(): Promise<string[]> {
  const setting = await prisma.systemSetting.findUnique({
    where: { key: STAFF_LIST_SETTING_KEY },
  });
  if (!setting?.value) {
    return [...DEFAULT_STAFF_LIST];
  }
  try {
    const parsed = JSON.parse(setting.value);
    if (Array.isArray(parsed)) {
      const cleaned = parsed
        .map((s) => (typeof s === "string" ? s.trim() : ""))
        .filter(Boolean);
      if (cleaned.length > 0) {
        return cleaned;
      }
    }
  } catch {
    // fallback ke default
  }
  return [...DEFAULT_STAFF_LIST];
}

/**
 * Menambahkan informasi kedaluwarsa DP, metadata staf/jam/charge/PIC,
 * dan membersihkan penanda sistem dari catatan pembayaran.
 */
function withDpInfo<
  T extends {
    status: string;
    createdAt: Date;
    payments: { type: string; notes: string | null }[];
  },
>(reservation: T) {
  const dp = reservation.payments.find(
    (payment) => payment.type === "DP"
  );

  const isExpired =
    reservation.status === "CANCELLED" &&
    isDpExpiredNote(dp?.notes);

  const dpDeadline =
    reservation.status === "PENDING_DP" || isExpired
      ? getDpDeadline(reservation.createdAt).toISOString()
      : null;

  const rawDpNote = getDpExpiryOriginalNote(dp?.notes);
  const meta = parseStaffAndNote(rawDpNote);
  const autoDefaultNotes = new Set([
    "Walk-in, bayar saat check-out",
    "Walk-in, lunas saat check-in",
    "Booking tanpa DP, bayar di hotel",
    "DP dicatat manual oleh resepsionis",
  ]);
  const cleanNote =
    meta.note && autoDefaultNotes.has(meta.note.trim()) ? "" : meta.note;

  return {
    ...reservation,
    staffName: meta.staffName,
    checkOutStaff: meta.checkOutStaff,
    checkInHour: meta.checkInHour,
    checkOutHour: meta.checkOutHour,
    applyCharge: meta.applyCharge,
    rateType: meta.rateType,
    pic: meta.pic,
    guestCategory: meta.guestCategory,
    cleanNote,
    isExpired,
    dpDeadline,
    payments: reservation.payments.map((payment) => {
      const cleanedExpiry = getDpExpiryOriginalNote(payment.notes);
      const parsedPay = parseStaffAndNote(cleanedExpiry);
      return {
        ...payment,
        notes: parsedPay.note || null,
      };
    }),
  };
}

// GET DAFTAR DAN DETAIL RESERVASI
export async function GET(request: NextRequest) {
  try {
    await requireAdmin();

    await expirePendingDpReservations();

    const id = request.nextUrl.searchParams.get("id");

    if (id) {
      const reservation =
        await prisma.reservation.findUnique({
          where: { id },
          include: {
            user: {
              select: {
                name: true,
                email: true,
                phone: true,
              },
            },
            room: {
              include: {
                roomType: {
                  select: {
                    name: true,
                    basePrice: true,
                  },
                },
              },
            },
            payments: {
              orderBy: {
                createdAt: "asc",
              },
            },
          },
        });

      if (!reservation) {
        throw new ActionError(
          404,
          "Reservasi tidak ditemukan."
        );
      }

      return NextResponse.json(
        { reservation: withDpInfo(reservation) },
        noStore
      );
    }

    const [reservations, staffList] = await Promise.all([
      prisma.reservation.findMany({
        orderBy: [
          { checkIn: "asc" },
          { createdAt: "desc" },
        ],
        take: 500,
        select: {
          id: true,
          bookingCode: true,
          createdAt: true,
          checkIn: true,
          checkOut: true,
          guestCount: true,
          totalPrice: true,
          dpAmount: true,
          status: true,
          user: {
            select: {
              name: true,
              email: true,
              phone: true,
            },
          },
          room: {
            select: {
              id: true,
              roomNumber: true,
              status: true,
              roomType: {
                select: {
                  name: true,
                  basePrice: true,
                },
              },
            },
          },
          payments: {
            select: {
              type: true,
              amount: true,
              method: true,
              status: true,
              notes: true,
            },
          },
        },
      }),
      getHotelStaffList(),
    ]);

    return NextResponse.json(
      {
        reservations: reservations.map(withDpInfo),
        staffList,
      },
      noStore
    );
  } catch (error) {
    return handleError(error);
  }
}

type PayMethod = "CASH" | "TRANSFER" | "QRIS";

type WalkInPaymentMode =
  | "CHECK_IN_PAY_LATER"
  | "CHECK_IN_FULL"
  | "BOOKING_NO_DP"
  | "CONFIRMED_DP"
  | "PENDING_DP";

const WALK_IN_MODES: WalkInPaymentMode[] = [
  "CHECK_IN_PAY_LATER",
  "CHECK_IN_FULL",
  "BOOKING_NO_DP",
  "CONFIRMED_DP",
  "PENDING_DP",
];

const PAID_NOW_MODES: WalkInPaymentMode[] = [
  "CHECK_IN_FULL",
  "CONFIRMED_DP",
];

// POST RESERVASI BARU OLEH ADMIN (WALK-IN / WHATSAPP)
export async function POST(request: NextRequest) {
  try {
    const adminId = await requireAdmin();
    const body = await request.json().catch(() => null);

    const guestName =
      typeof body?.guestName === "string"
        ? body.guestName.trim().slice(0, 120)
        : "";
    const guestPhone =
      typeof body?.guestPhone === "string"
        ? body.guestPhone.trim().slice(0, 40)
        : "";
    const rawEmail =
      typeof body?.guestEmail === "string"
        ? body.guestEmail.trim().toLowerCase().slice(0, 120)
        : "";

    const roomId =
      typeof body?.roomId === "string"
        ? body.roomId.trim()
        : "";

    const checkIn =
      typeof body?.checkIn === "string"
        ? body.checkIn.trim()
        : "";
    const checkOut =
      typeof body?.checkOut === "string"
        ? body.checkOut.trim()
        : "";

    const guestCount = Number(body?.guestCount ?? 1);
    const paymentMode: WalkInPaymentMode = body?.paymentMode;
    const method: PayMethod = body?.method ?? "CASH";
    const staffName =
      typeof body?.staffName === "string"
        ? body.staffName.trim().slice(0, 50)
        : "";
    const checkOutStaff =
      typeof body?.checkOutStaff === "string"
        ? body.checkOutStaff.trim().slice(0, 50)
        : "";
    const pic =
      typeof body?.pic === "string"
        ? body.pic.trim().slice(0, 60)
        : "REGULER";
    const guestCategory =
      typeof body?.guestCategory === "string"
        ? body.guestCategory.trim().slice(0, 40)
        : "Tamu Luar";
    const checkInHour = parseHourOption(body?.checkInHour);
    const checkOutHour = parseHourOption(body?.checkOutHour);
    const applyCharge = body?.applyCharge !== false;
    const rateType = normalizeRateType(body?.rateType);
    const notes =
      typeof body?.notes === "string"
        ? body.notes.trim().slice(0, 500)
        : "";

    if (guestName.length < 2) {
      throw new ActionError(
        400,
        "Nama tamu wajib diisi (minimal 2 karakter)."
      );
    }

    if (!roomId || !checkIn || !checkOut) {
      throw new ActionError(
        400,
        "Pilih nomor kamar serta tanggal check-in dan check-out."
      );
    }

    if (!Number.isInteger(guestCount) || guestCount < 1) {
      throw new ActionError(
        400,
        "Jumlah tamu minimal 1 orang."
      );
    }

    if (!WALK_IN_MODES.includes(paymentMode)) {
      throw new ActionError(
        400,
        "Pilih jenis pencatatan pembayaran."
      );
    }

    const paidNow = PAID_NOW_MODES.includes(paymentMode);

    if (
      paidNow &&
      !["CASH", "TRANSFER", "QRIS"].includes(method)
    ) {
      throw new ActionError(
        400,
        "Pilih metode pembayaran yang sah."
      );
    }

    const proofImage = paidNow ? readProofImage(body) : null;
    if (paidNow) requireProofForMethod(method, proofImage);

    const startsCheckedIn =
      paymentMode === "CHECK_IN_FULL" ||
      paymentMode === "CHECK_IN_PAY_LATER";
    const withoutDp =
      paymentMode === "CHECK_IN_PAY_LATER" ||
      paymentMode === "BOOKING_NO_DP";

    const checkInDate = parseHotelDate(checkIn);
    const checkOutDate = parseHotelDate(checkOut);

    if (!checkInDate || !checkOutDate) {
      throw new ActionError(
        400,
        "Format tanggal harus YYYY-MM-DD."
      );
    }

    if (checkOutDate <= checkInDate) {
      throw new ActionError(
        400,
        "Tanggal check-out harus setelah check-in."
      );
    }

    await expirePendingDpReservations();

    const dpSetting =
      await prisma.systemSetting.findUnique({
        where: { key: "BOOKING_DP_AMOUNT" },
      });

    const configuredDp = Number(
      dpSetting?.value ?? "100000"
    );

    const baseDpAmount =
      Number.isSafeInteger(configuredDp) && configuredDp > 0
        ? configuredDp
        : 100000;

    const created = await prisma.$transaction(async (tx) => {
      const room = await tx.room.findUnique({
        where: { id: roomId },
        include: {
          roomType: true,
        },
      });

      if (!room) {
        throw new ActionError(404, "Kamar tidak ditemukan.");
      }

      if (room.status === "OUT_OF_ORDER") {
        throw new ActionError(
          409,
          `Kamar ${room.roomNumber} sedang dalam perbaikan (OUT_OF_ORDER).`
        );
      }

      if (
        startsCheckedIn &&
        room.status !== "VACANT"
      ) {
        const activeInRoom = await tx.reservation.findFirst({
          where: {
            roomId: room.id,
            status: "CHECKED_IN",
          },
          select: {
            bookingCode: true,
            user: { select: { name: true } },
          },
        });
        throw new ActionError(
          409,
          room.status === "CHECKED_OUT"
            ? `Kamar ${room.roomNumber} baru saja check-out dan belum dibersihkan. Ubah status kamar menjadi Vacant setelah dibersihkan, atau pilih 'Booking tanggal lain' jika tamu baru masuk nanti malam.`
            : `Kamar ${room.roomNumber} masih ditempati oleh ${activeInRoom?.user.name ?? "tamu sebelumnya"} (${activeInRoom?.bookingCode ?? "Occupied"}). Proses Check-Out tamu sebelumnya & ubah kamar ke Vacant terlebih dahulu, atau simpan sebagai Booking terlebih dahulu.`
        );
      }

      if (guestCount > room.roomType.capacity) {
        throw new ActionError(
          400,
          `Kapasitas maksimal kamar ${room.roomNumber} (${room.roomType.name}) adalah ${room.roomType.capacity} tamu.`
        );
      }

      await tx.$queryRaw`
        SELECT pg_advisory_xact_lock(
          hashtext(${room.roomTypeId})
        )::text AS locked
      `;

      const dpHoldCutoff = getDpHoldCutoff();

      const conflicting = await tx.reservation.findFirst({
        where: {
          roomId: room.id,
          checkIn: { lt: checkOutDate },
          checkOut: { gt: checkInDate },
          OR: [
            {
              status: { in: [...BLOCKING_STATUSES] },
            },
            {
              status: "PENDING_DP",
              createdAt: { gt: dpHoldCutoff },
            },
          ],
        },
        select: {
          bookingCode: true,
          checkIn: true,
          checkOut: true,
          user: { select: { name: true } },
        },
      });

      if (conflicting) {
        const cIn = conflicting.checkIn.toISOString().slice(0, 10);
        const cOut = conflicting.checkOut.toISOString().slice(0, 10);
        throw new ActionError(
          409,
          `Kamar ${room.roomNumber} masih terisi oleh ${conflicting.user.name} (${conflicting.bookingCode}, Check-in ${cIn} s/d Check-out ${cOut}). Tamu berikutnya baru bisa mulai booking pada tanggal check-out ${cOut}.`
        );
      }

      const nights =
        (checkOutDate.getTime() - checkInDate.getTime()) /
        DAY_MS;
      const billing = calcHotelBilling({
        rate: room.roomType.basePrice,
        nights,
        rateType,
        checkInHour,
        checkOutHour,
        applyCharge,
      });
      const totalPrice = billing.totalPrice;

      if (
        !Number.isSafeInteger(totalPrice) ||
        totalPrice <= 0
      ) {
        throw new ActionError(
          400,
          "Perhitungan total harga tidak valid."
        );
      }

      const dpAmount =
        withoutDp || paymentMode === "CHECK_IN_FULL"
          ? 0
          : Math.min(baseDpAmount, totalPrice);

      let guestUser = rawEmail
        ? await tx.user.findUnique({
            where: { email: rawEmail },
          })
        : null;

      if (guestUser && guestUser.role === "ADMIN") {
        throw new ActionError(
          400,
          "Gunakan email tamu (bukan email akun Admin)."
        );
      }

      if (!guestUser) {
        const generatedEmail =
          rawEmail ||
          `walkin.${Date.now()}.${randomBytes(3).toString("hex")}@tamu.unidagontor.local`;
        const randomPasswordHash = await hash(
          randomBytes(16).toString("hex"),
          10
        );

        guestUser = await tx.user.create({
          data: {
            name: guestName,
            email: generatedEmail,
            phone: guestPhone || null,
            passwordHash: randomPasswordHash,
            role: "USER",
          },
        });
      } else {
        guestUser = await tx.user.update({
          where: { id: guestUser.id },
          data: {
            name: guestName,
            ...(guestPhone ? { phone: guestPhone } : {}),
          },
        });
      }

      let bookingCode = generateBookingCode();
      while (
        await tx.reservation.findUnique({
          where: { bookingCode },
        })
      ) {
        bookingCode = generateBookingCode();
      }

      const now = new Date();
      const reservationStatus = startsCheckedIn
        ? "CHECKED_IN"
        : paymentMode === "PENDING_DP"
          ? "PENDING_DP"
          : "CONFIRMED";

      const paymentsToCreate: {
        type: "DP" | "SETTLEMENT";
        amount: number;
        method?: PayMethod;
        proofImage?: string | null;
        status: "UNPAID" | "VERIFIED";
        paidAt?: Date;
        verifiedAt?: Date;
        verifiedById?: string;
        notes?: string | null;
      }[] = [];

      const initialNotes = formatStaffAndNote(
        {
          staffName,
          checkOutStaff,
          checkInHour,
          checkOutHour,
          applyCharge,
          rateType,
          pic,
          guestCategory,
        },
        notes || ""
      );

      if (paymentMode === "PENDING_DP") {
        paymentsToCreate.push({
          type: "DP",
          amount: dpAmount,
          status: "UNPAID",
          notes: initialNotes || null,
        });
      } else if (paymentMode === "CONFIRMED_DP") {
        paymentsToCreate.push({
          type: "DP",
          amount: dpAmount,
          method,
          proofImage,
          status: "VERIFIED",
          paidAt: now,
          verifiedAt: now,
          verifiedById: adminId,
          notes: initialNotes || null,
        });
      } else {
        paymentsToCreate.push({
          type: "DP",
          amount: 0,
          status: "VERIFIED",
          verifiedAt: now,
          verifiedById: adminId,
          notes: initialNotes || null,
        });

        if (paymentMode === "CHECK_IN_FULL") {
          paymentsToCreate.push({
            type: "SETTLEMENT",
            amount: totalPrice,
            method,
            proofImage,
            status: "VERIFIED",
            paidAt: now,
            verifiedAt: now,
            verifiedById: adminId,
            notes: initialNotes || null,
          });
        }
      }

      if (startsCheckedIn) {
        const updatedRoom = await tx.room.updateMany({
          where: {
            id: room.id,
            status: "VACANT",
          },
          data: {
            status: "OCCUPIED",
          },
        });

        if (updatedRoom.count !== 1) {
          throw new ActionError(
            409,
            "Status kamar berubah saat diproses."
          );
        }
      }

      return tx.reservation.create({
        data: {
          bookingCode,
          checkIn: checkInDate,
          checkOut: checkOutDate,
          guestCount,
          totalPrice,
          dpAmount,
          status: reservationStatus,
          userId: guestUser.id,
          roomId: room.id,
          payments: {
            create: paymentsToCreate,
          },
        },
      });
    });

    return NextResponse.json(
      {
        message: `Reservasi ${created.bookingCode} berhasil dibuat.`,
        reservationId: created.id,
      },
      { status: 201 }
    );
  } catch (error) {
    return handleError(error);
  }
}

type AdminAction =
  | "VERIFY_DP"
  | "REJECT_DP"
  | "RECORD_MANUAL_DP"
  | "CHECK_IN"
  | "RECORD_SETTLEMENT"
  | "CHECK_OUT"
  | "CANCEL_RESERVATION"
  | "UPDATE_NOTES"
  | "UPDATE_RESERVATION"
  | "UPDATE_STAFF_LIST";

// PATCH STATUS RESERVASI DAN PEMBAYARAN / DAFTAR STAF
export async function PATCH(request: NextRequest) {
  try {
    const adminId = await requireAdmin();
    const body = await request.json().catch(() => null);

    const action: AdminAction = body?.action;

    // 00. KELOLA DAFTAR STAF HOTEL
    if (action === "UPDATE_STAFF_LIST") {
      if (!Array.isArray(body?.staffList)) {
        throw new ActionError(
          400,
          "Format daftar staf tidak valid."
        );
      }

      const cleaned: string[] = [];
      const seen = new Set<string>();
      for (const raw of body.staffList) {
        if (typeof raw !== "string") continue;
        const name = raw.trim().slice(0, 40);
        if (!name) continue;
        const key = name.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        cleaned.push(name);
      }

      if (cleaned.length === 0) {
        throw new ActionError(
          400,
          "Minimal harus ada 1 nama staf."
        );
      }

      await prisma.systemSetting.upsert({
        where: { key: STAFF_LIST_SETTING_KEY },
        update: { value: JSON.stringify(cleaned) },
        create: {
          key: STAFF_LIST_SETTING_KEY,
          value: JSON.stringify(cleaned),
        },
      });

      return NextResponse.json({
        message: "Daftar staf berhasil diperbarui.",
        staffList: cleaned,
      });
    }

    const id =
      typeof body?.id === "string"
        ? body.id.trim()
        : "";

    const method: PayMethod = body?.method;

    const notes =
      typeof body?.notes === "string"
        ? body.notes.trim().slice(0, 500)
        : undefined;
    const staffName =
      typeof body?.staffName === "string"
        ? body.staffName.trim().slice(0, 50)
        : undefined;
    const checkOutStaff =
      typeof body?.checkOutStaff === "string"
        ? body.checkOutStaff.trim().slice(0, 50)
        : undefined;
    const pic =
      typeof body?.pic === "string"
        ? body.pic.trim().slice(0, 60)
        : undefined;
    const guestCategory =
      typeof body?.guestCategory === "string"
        ? body.guestCategory.trim().slice(0, 40)
        : undefined;
    const hasCheckInHour = body?.checkInHour !== undefined;
    const checkInHour = hasCheckInHour
      ? parseHourOption(body.checkInHour)
      : undefined;
    const hasCheckOutHour = body?.checkOutHour !== undefined;
    const checkOutHour = hasCheckOutHour
      ? parseHourOption(body.checkOutHour)
      : undefined;
    const applyCharge =
      typeof body?.applyCharge === "boolean"
        ? body.applyCharge
        : undefined;
    const hasRateType = body?.rateType !== undefined;
    const rateType = hasRateType
      ? normalizeRateType(body.rateType)
      : undefined;

    const guestName =
      typeof body?.guestName === "string"
        ? body.guestName.trim().slice(0, 120)
        : undefined;
    const guestPhone =
      typeof body?.guestPhone === "string"
        ? body.guestPhone.trim().slice(0, 40)
        : undefined;
    const guestEmail =
      typeof body?.guestEmail === "string"
        ? body.guestEmail.trim().toLowerCase().slice(0, 120)
        : undefined;
    const roomId =
      typeof body?.roomId === "string"
        ? body.roomId.trim()
        : undefined;
    const checkIn =
      typeof body?.checkIn === "string"
        ? body.checkIn.trim()
        : undefined;
    const checkOut =
      typeof body?.checkOut === "string"
        ? body.checkOut.trim()
        : undefined;
    const guestCount =
      body?.guestCount !== undefined
        ? Number(body.guestCount)
        : undefined;

    if (
      !id ||
      ![
        "VERIFY_DP",
        "REJECT_DP",
        "RECORD_MANUAL_DP",
        "CHECK_IN",
        "RECORD_SETTLEMENT",
        "CHECK_OUT",
        "CANCEL_RESERVATION",
        "UPDATE_NOTES",
        "UPDATE_RESERVATION",
      ].includes(action)
    ) {
      throw new ActionError(
        400,
        "ID reservasi atau tindakan tidak valid."
      );
    }

    if (
      action === "REJECT_DP" &&
      (notes ?? "").length < 5
    ) {
      throw new ActionError(
        400,
        "Alasan penolakan minimal 5 karakter."
      );
    }

    const payNow =
      action === "CHECK_IN" ? body?.payNow !== false : false;

    const settleOnCheckOut =
      action === "CHECK_OUT" && typeof method === "string";

    const needsMethod =
      action === "RECORD_MANUAL_DP" ||
      action === "RECORD_SETTLEMENT" ||
      (action === "CHECK_IN" && payNow) ||
      settleOnCheckOut;

    if (
      needsMethod &&
      !["CASH", "TRANSFER", "QRIS"].includes(method)
    ) {
      throw new ActionError(
        400,
        "Pilih metode pembayaran terlebih dahulu."
      );
    }

    const proofImage = needsMethod ? readProofImage(body) : null;
    if (needsMethod) requireProofForMethod(method, proofImage);

    await prisma.$transaction(async (tx) => {
      const reservation =
        await tx.reservation.findUnique({
          where: { id },
          include: {
            payments: true,
            user: true,
            room: {
              include: {
                roomType: true,
              },
            },
          },
        });

      if (!reservation) {
        throw new ActionError(
          404,
          "Reservasi tidak ditemukan."
        );
      }

      const dp = reservation.payments.find(
        (payment) => payment.type === "DP"
      );

      if (!dp) {
        throw new ActionError(
          409,
          "Data DP tidak ditemukan."
        );
      }

      const currentMeta = parseStaffAndNote(
        getDpExpiryOriginalNote(dp.notes)
      );

      const mergedMeta = {
        staffName:
          staffName !== undefined
            ? staffName
            : currentMeta.staffName,
        checkOutStaff:
          checkOutStaff !== undefined
            ? checkOutStaff
            : currentMeta.checkOutStaff,
        checkInHour:
          checkInHour !== undefined
            ? checkInHour
            : currentMeta.checkInHour,
        checkOutHour:
          checkOutHour !== undefined
            ? checkOutHour
            : currentMeta.checkOutHour,
        applyCharge:
          applyCharge !== undefined
            ? applyCharge
            : currentMeta.applyCharge,
        rateType:
          rateType !== undefined
            ? rateType
            : currentMeta.rateType,
        pic: pic !== undefined ? pic : currentMeta.pic,
        guestCategory:
          guestCategory !== undefined
            ? guestCategory
            : currentMeta.guestCategory,
        note:
          notes !== undefined ? notes : currentMeta.note,
      };

      const saveDpMeta = async (overrideNote?: string) => {
        const combined = formatStaffAndNote(
          mergedMeta,
          overrideNote !== undefined
            ? overrideNote
            : mergedMeta.note
        );
        const prefix = isDpExpiredNote(dp.notes)
          ? `${DP_EXPIRED_NOTE}\n`
          : "";
        await tx.payment.update({
          where: { id: dp.id },
          data: {
            notes: combined
              ? `${prefix}${combined}`
              : prefix
                ? DP_EXPIRED_NOTE
                : null,
          },
        });
      };

      // 0. SIMPAN CATATAN & METADATA RESEPSIONIS
      if (action === "UPDATE_NOTES") {
        await saveDpMeta();
        if (
          hasCheckInHour ||
          hasCheckOutHour ||
          hasRateType ||
          applyCharge !== undefined
        ) {
          const nights = Math.max(
            1,
            Math.round(
              (reservation.checkOut.getTime() -
                reservation.checkIn.getTime()) /
                DAY_MS
            )
          );
          const billing = calcHotelBilling({
            rate: reservation.room.roomType.basePrice,
            nights,
            rateType: mergedMeta.rateType,
            checkInHour: mergedMeta.checkInHour,
            checkOutHour: mergedMeta.checkOutHour,
            applyCharge: mergedMeta.applyCharge,
          });
          if (billing.totalPrice !== reservation.totalPrice) {
            await tx.reservation.update({
              where: { id: reservation.id },
              data: { totalPrice: billing.totalPrice },
            });
          }
        }
        return;
      }

      // 0B. EDIT DETAIL RESERVASI
      if (action === "UPDATE_RESERVATION") {
        if (guestName !== undefined && guestName.length < 2) {
          throw new ActionError(
            400,
            "Nama tamu wajib diisi (minimal 2 karakter)."
          );
        }

        const userDataToUpdate: {
          name?: string;
          phone?: string | null;
          email?: string;
        } = {};
        if (guestName) userDataToUpdate.name = guestName;
        if (guestPhone !== undefined) {
          userDataToUpdate.phone = guestPhone || null;
        }
        if (guestEmail && guestEmail !== reservation.user.email) {
          const existingEmailUser = await tx.user.findUnique({
            where: { email: guestEmail },
          });
          if (
            existingEmailUser &&
            existingEmailUser.id !== reservation.userId
          ) {
            throw new ActionError(
              400,
              "Email tersebut sudah digunakan oleh akun lain."
            );
          }
          userDataToUpdate.email = guestEmail;
        }

        if (Object.keys(userDataToUpdate).length > 0) {
          await tx.user.update({
            where: { id: reservation.userId },
            data: userDataToUpdate,
          });
        }

        await saveDpMeta();

        const targetRoomId = roomId || reservation.roomId;
        const targetCheckIn =
          checkIn ||
          reservation.checkIn.toISOString().slice(0, 10);
        const targetCheckOut =
          checkOut ||
          reservation.checkOut.toISOString().slice(0, 10);
        const targetGuestCount =
          guestCount !== undefined &&
          Number.isInteger(guestCount) &&
          guestCount >= 1
            ? guestCount
            : reservation.guestCount;

        const isRoomChanged = targetRoomId !== reservation.roomId;
        const isDatesChanged =
          targetCheckIn !==
            reservation.checkIn.toISOString().slice(0, 10) ||
          targetCheckOut !==
            reservation.checkOut.toISOString().slice(0, 10);
        const isGuestCountChanged =
          targetGuestCount !== reservation.guestCount;
        const isChargeChanged =
          hasCheckInHour ||
          hasCheckOutHour ||
          hasRateType ||
          applyCharge !== undefined;

        if (
          isRoomChanged ||
          isDatesChanged ||
          isGuestCountChanged ||
          isChargeChanged
        ) {
          if (
            (isRoomChanged || isDatesChanged) &&
            reservation.status === "CHECKED_OUT"
          ) {
            throw new ActionError(
              400,
              "Reservasi yang sudah selesai (CHECKED_OUT) tidak dapat diubah kamar atau tanggalnya."
            );
          }

          const checkInDate = parseHotelDate(targetCheckIn);
          const checkOutDate = parseHotelDate(targetCheckOut);

          if (!checkInDate || !checkOutDate) {
            throw new ActionError(
              400,
              "Format tanggal harus YYYY-MM-DD."
            );
          }

          if (checkOutDate <= checkInDate) {
            throw new ActionError(
              400,
              "Tanggal check-out harus setelah check-in."
            );
          }

          const targetRoom = await tx.room.findUnique({
            where: { id: targetRoomId },
            include: { roomType: true },
          });

          if (!targetRoom) {
            throw new ActionError(
              404,
              "Kamar yang dipilih tidak ditemukan."
            );
          }

          if (
            targetRoom.status === "OUT_OF_ORDER" &&
            isRoomChanged
          ) {
            throw new ActionError(
              409,
              `Kamar ${targetRoom.roomNumber} sedang dalam perbaikan (OUT_OF_ORDER).`
            );
          }

          if (
            targetGuestCount > targetRoom.roomType.capacity
          ) {
            throw new ActionError(
              400,
              `Kapasitas maksimal kamar ${targetRoom.roomNumber} (${targetRoom.roomType.name}) adalah ${targetRoom.roomType.capacity} tamu.`
            );
          }

          if (isRoomChanged || isDatesChanged) {
            const dpHoldCutoff = getDpHoldCutoff();
            const conflicting = await tx.reservation.findFirst({
              where: {
                id: { not: reservation.id },
                roomId: targetRoom.id,
                checkIn: { lt: checkOutDate },
                checkOut: { gt: checkInDate },
                OR: [
                  {
                    status: { in: [...BLOCKING_STATUSES] },
                  },
                  {
                    status: "PENDING_DP",
                    createdAt: { gt: dpHoldCutoff },
                  },
                ],
              },
              select: {
                bookingCode: true,
                checkIn: true,
                checkOut: true,
                user: { select: { name: true } },
              },
            });

            if (conflicting) {
              const cIn = conflicting.checkIn.toISOString().slice(0, 10);
              const cOut = conflicting.checkOut.toISOString().slice(0, 10);
              throw new ActionError(
                409,
                `Kamar ${targetRoom.roomNumber} masih terisi oleh ${conflicting.user.name} (${conflicting.bookingCode}, Check-in ${cIn} s/d Check-out ${cOut}). Tamu berikutnya baru bisa mulai booking pada tanggal check-out ${cOut}.`
              );
            }
          }

          if (
            reservation.status === "CHECKED_IN" &&
            isRoomChanged
          ) {
            if (targetRoom.status !== "VACANT") {
              throw new ActionError(
                409,
                `Kamar baru (${targetRoom.roomNumber}) saat ini tidak kosong (${targetRoom.status}).`
              );
            }
            await tx.room.update({
              where: { id: reservation.roomId },
              data: { status: "VACANT" },
            });
            await tx.room.update({
              where: { id: targetRoom.id },
              data: { status: "OCCUPIED" },
            });
          }

          const nights =
            (checkOutDate.getTime() -
              checkInDate.getTime()) /
            DAY_MS;
          const billing = calcHotelBilling({
            rate: targetRoom.roomType.basePrice,
            nights,
            rateType: mergedMeta.rateType,
            checkInHour: mergedMeta.checkInHour,
            checkOutHour: mergedMeta.checkOutHour,
            applyCharge: mergedMeta.applyCharge,
          });
          const newTotalPrice = billing.totalPrice;
          const newDpAmount = Math.min(
            reservation.dpAmount,
            newTotalPrice
          );

          await tx.reservation.update({
            where: { id: reservation.id },
            data: {
              roomId: targetRoom.id,
              checkIn: checkInDate,
              checkOut: checkOutDate,
              guestCount: targetGuestCount,
              totalPrice: newTotalPrice,
              dpAmount: newDpAmount,
            },
          });

          const settlement = reservation.payments.find(
            (p) => p.type === "SETTLEMENT"
          );
          if (settlement) {
            const newSettlementAmount = Math.max(
              0,
              newTotalPrice - newDpAmount
            );
            await tx.payment.update({
              where: { id: settlement.id },
              data: { amount: newSettlementAmount },
            });
          }
        }

        return;
      }

      // 1. VERIFIKASI ATAU TOLAK DP
      if (
        action === "VERIFY_DP" ||
        action === "REJECT_DP"
      ) {
        if (
          reservation.status !==
            "WAITING_DP_VERIFICATION" ||
          dp.status !== "PENDING" ||
          !dp.proofImage
        ) {
          throw new ActionError(
            409,
            "Reservasi tidak menunggu verifikasi DP."
          );
        }

        const accepted = action === "VERIFY_DP";

        const updated = await tx.payment.updateMany({
          where: {
            id: dp.id,
            status: "PENDING",
          },
          data: {
            status: accepted ? "VERIFIED" : "REJECTED",
            verifiedAt: accepted ? new Date() : null,
            verifiedById: adminId,
            notes: accepted
              ? formatStaffAndNote(mergedMeta, mergedMeta.note)
              : notes || "Bukti DP ditolak admin",
          },
        });

        if (updated.count !== 1) {
          throw new ActionError(
            409,
            "Status DP sudah berubah."
          );
        }

        const changed =
          await tx.reservation.updateMany({
            where: {
              id,
              status: "WAITING_DP_VERIFICATION",
            },
            data: accepted
              ? { status: "CONFIRMED" }
              : {
                  status: "PENDING_DP",
                  createdAt: new Date(),
                },
          });

        if (changed.count !== 1) {
          throw new ActionError(
            409,
            "Status reservasi sudah berubah."
          );
        }

        return;
      }

      // 1B. CATAT DP MANUAL OLEH RESEPSIONIS (WA / TUNAI)
      if (action === "RECORD_MANUAL_DP") {
        if (reservation.status !== "PENDING_DP") {
          throw new ActionError(
            409,
            "Reservasi ini tidak sedang menunggu pembayaran DP."
          );
        }

        const now = new Date();
        const combined = formatStaffAndNote(
          mergedMeta,
          notes !== undefined ? notes : currentMeta.note
        );

        await tx.payment.update({
          where: { id: dp.id },
          data: {
            method,
            ...(proofImage ? { proofImage } : {}),
            status: "VERIFIED",
            paidAt: now,
            verifiedAt: now,
            verifiedById: adminId,
            notes: combined,
          },
        });

        await tx.reservation.update({
          where: { id },
          data: {
            status: "CONFIRMED",
          },
        });

        return;
      }

      // 1C. BATALKAN RESERVASI
      if (action === "CANCEL_RESERVATION") {
        if (
          ![
            "PENDING_DP",
            "WAITING_DP_VERIFICATION",
            "CONFIRMED",
          ].includes(reservation.status)
        ) {
          throw new ActionError(
            409,
            "Hanya reservasi yang belum check-in yang dapat dibatalkan."
          );
        }

        await tx.reservation.update({
          where: { id },
          data: {
            status: "CANCELLED",
          },
        });

        if (notes) {
          await saveDpMeta(notes);
        }

        return;
      }

      // Hitung ulang totalPrice bila jam check-in / check-out / applyCharge / rateType dikirim
      let effectiveTotalPrice = reservation.totalPrice;
      if (
        hasCheckInHour ||
        hasCheckOutHour ||
        hasRateType ||
        applyCharge !== undefined
      ) {
        const nights = Math.max(
          1,
          Math.round(
            (reservation.checkOut.getTime() -
              reservation.checkIn.getTime()) /
              DAY_MS
          )
        );
        const billing = calcHotelBilling({
          rate: reservation.room.roomType.basePrice,
          nights,
          rateType: mergedMeta.rateType,
          checkInHour: mergedMeta.checkInHour,
          checkOutHour: mergedMeta.checkOutHour,
          applyCharge: mergedMeta.applyCharge,
        });
        effectiveTotalPrice = billing.totalPrice;
        if (effectiveTotalPrice !== reservation.totalPrice) {
          await tx.reservation.update({
            where: { id: reservation.id },
            data: { totalPrice: effectiveTotalPrice },
          });
        }
      }

      // Helper: catat pelunasan (SETTLEMENT) beserta foto bukti.
      const settleNow = async (noteFallback: string) => {
        const existing = reservation.payments.find(
          (payment) => payment.type === "SETTLEMENT"
        );

        if (existing?.status === "VERIFIED") {
          throw new ActionError(
            409,
            "Pelunasan sudah pernah dicatat."
          );
        }

        const paidBefore =
          dp.status === "VERIFIED" ? reservation.dpAmount : 0;
        const outstanding = effectiveTotalPrice - paidBefore;

        if (outstanding < 0) {
          throw new ActionError(
            409,
            "Nominal DP melebihi total tagihan."
          );
        }

        const combined = formatStaffAndNote(
          mergedMeta,
          notes || noteFallback
        );
        const now = new Date();

        const data = {
          amount: outstanding,
          method,
          proofImage,
          status: "VERIFIED" as const,
          paidAt: now,
          verifiedAt: now,
          verifiedById: adminId,
          notes: combined,
        };

        if (existing) {
          await tx.payment.update({
            where: { id: existing.id },
            data,
          });
        } else {
          await tx.payment.create({
            data: {
              reservationId: id,
              type: "SETTLEMENT",
              ...data,
            },
          });
        }
      };

      // 2. CHECK-IN (DENGAN ATAU TANPA PELUNASAN)
      if (action === "CHECK_IN") {
        if (
          reservation.status !== "CONFIRMED" ||
          dp.status !== "VERIFIED"
        ) {
          throw new ActionError(
            409,
            "Reservasi belum terkonfirmasi."
          );
        }

        const currentRoomState = await tx.room.findUnique({
          where: { id: reservation.roomId },
          select: { roomNumber: true, status: true },
        });

        if (currentRoomState?.status === "CHECKED_OUT") {
          throw new ActionError(
            409,
            `Kamar ${currentRoomState.roomNumber} baru saja check-out dan sedang menunggu pembersihan (Checked Out). Ubah status kamar menjadi Vacant setelah dibersihkan, lalu klik Check-In kembali.`
          );
        }

        if (
          currentRoomState?.status === "OCCUPIED" ||
          currentRoomState?.status === "MAKE_UP_ROOM"
        ) {
          const prevGuest = await tx.reservation.findFirst({
            where: {
              id: { not: reservation.id },
              roomId: reservation.roomId,
              status: "CHECKED_IN",
            },
            select: {
              bookingCode: true,
              user: { select: { name: true } },
            },
          });
          throw new ActionError(
            409,
            `Kamar ${currentRoomState.roomNumber} masih ditempati (${prevGuest ? `Tamu ${prevGuest.user.name} belum Check-Out` : "belum Check-Out"}). Proses Check-Out tamu sebelumnya dan pastikan kamar sudah dibersihkan (Vacant) sebelum Check-In tamu baru.`
          );
        }

        const room = await tx.room.updateMany({
          where: {
            id: reservation.roomId,
            status: "VACANT",
          },
          data: {
            status: "OCCUPIED",
          },
        });

        if (room.count !== 1) {
          throw new ActionError(
            409,
            "Kamar tidak sedang kosong (Vacant)."
          );
        }

        const changed =
          await tx.reservation.updateMany({
            where: {
              id,
              status: "CONFIRMED",
            },
            data: {
              status: "CHECKED_IN",
            },
          });

        if (changed.count !== 1) {
          throw new ActionError(
            409,
            "Status reservasi sudah berubah."
          );
        }

        await saveDpMeta();

        if (payNow) {
          await settleNow("Pelunasan diterima saat check-in");
        }

        return;
      }

      // 2B. CATAT PELUNASAN SAAT TAMU MASIH MENGINAP
      if (action === "RECORD_SETTLEMENT") {
        if (reservation.status !== "CHECKED_IN") {
          throw new ActionError(
            409,
            "Pelunasan hanya bisa dicatat untuk tamu yang sedang menginap."
          );
        }

        await saveDpMeta();
        await settleNow("Pelunasan diterima resepsionis");
        return;
      }

      // 3. CHECK-OUT
      if (action === "CHECK_OUT") {
        if (reservation.status !== "CHECKED_IN") {
          throw new ActionError(
            409,
            "Reservasi belum check-in."
          );
        }

        await saveDpMeta();

        const settlement =
          reservation.payments.find(
            (payment) => payment.type === "SETTLEMENT"
          );

        if (settlement?.status !== "VERIFIED") {
          if (!settleOnCheckOut) {
            throw new ActionError(
              409,
              "Tagihan belum lunas. Catat pelunasan terlebih dahulu."
            );
          }

          await settleNow("Pelunasan diterima saat check-out");
        } else if (effectiveTotalPrice !== reservation.totalPrice) {
          // Jika sudah lunas sebelumnya tapi ada perubahan charge saat check-out, sesuaikan nominal settlement
          const paidBefore =
            dp.status === "VERIFIED" ? reservation.dpAmount : 0;
          await tx.payment.update({
            where: { id: settlement.id },
            data: {
              amount: Math.max(
                0,
                effectiveTotalPrice - paidBefore
              ),
            },
          });
        }

        const changed =
          await tx.reservation.updateMany({
            where: {
              id,
              status: "CHECKED_IN",
            },
            data: {
              status: "CHECKED_OUT",
            },
          });

        if (changed.count !== 1) {
          throw new ActionError(
            409,
            "Status reservasi sudah berubah."
          );
        }

        const room = await tx.room.updateMany({
          where: {
            id: reservation.roomId,
            status: {
              in: ["OCCUPIED", "MAKE_UP_ROOM", "CHECKED_OUT"],
            },
          },
          data: {
            status: "CHECKED_OUT",
          },
        });

        if (room.count !== 1) {
          throw new ActionError(
            409,
            "Status kamar tidak sesuai."
          );
        }
      }
    });

    const messages: Record<AdminAction, string> = {
      VERIFY_DP: "DP disetujui. Reservasi sudah terkonfirmasi.",
      REJECT_DP:
        "DP ditolak. Tamu diberi waktu 2 jam baru untuk unggah ulang bukti.",
      RECORD_MANUAL_DP:
        "DP manual tercatat dan reservasi telah dikonfirmasi.",
      CHECK_IN: payNow
        ? "Pelunasan dicatat dan tamu sudah check-in."
        : "Tamu sudah check-in. Pelunasan dicatat saat check-out.",
      RECORD_SETTLEMENT: "Pelunasan berhasil dicatat. Tagihan lunas.",
      CHECK_OUT:
        "Tamu sudah check-out. Status kamar kini Checked Out (perlu dibersihkan oleh karyawan sebelum siap huni).",
      CANCEL_RESERVATION: "Reservasi telah dibatalkan.",
      UPDATE_NOTES: "Catatan resepsionis berhasil disimpan.",
      UPDATE_RESERVATION: "Data reservasi berhasil diperbarui.",
      UPDATE_STAFF_LIST: "Daftar staf berhasil diperbarui.",
    };

    return NextResponse.json({
      message: messages[action],
    });
  } catch (error) {
    return handleError(error);
  }
}
