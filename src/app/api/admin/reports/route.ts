
import { NextRequest, NextResponse } from "next/server";
import { auth } from "../../../../../auth";
import { prisma } from "../../../../../lib/prisma";
import {
  DP_EXPIRED_NOTE,
  expirePendingDpReservations,
  getDpExpiryOriginalNote,
  isDpExpiredNote,
} from "../../../../../lib/reservation-expiry";
import { buildReportWorkbook } from "../../../../../lib/report-excel";
import { parseStaffAndNote } from "../../../../../lib/staff";
import { getRateInfo } from "../../../../../lib/rates";

export const dynamic = "force-dynamic";

const DAY_MS = 24 * 60 * 60 * 1000;
const EXPORT_LIMIT = 5000;
const PREVIEW_LIMIT = 200;

// ======================================
// FORMAT TANGGAL
// ======================================

function todayWIB(): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const get = (type: string) =>
    parts.find((item) => item.type === type)?.value ?? "";

  return `${get("year")}-${get("month")}-${get("day")}`;
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

function dateWIB(date: Date | null): string {
  if (!date) return "-";

  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function stayDate(date: Date): string {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "UTC",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

// ======================================
// SELECT DATA PEMBAYARAN
// ======================================

const paymentSelect = {
  id: true,
  amount: true,
  type: true,
  method: true,
  verifiedAt: true,
  reservation: {
    select: {
      bookingCode: true,
      user: {
        select: {
          name: true,
        },
      },
      room: {
        select: {
          roomNumber: true,
        },
      },
    },
  },
} as const;

// ======================================
// SELECT DATA RESERVASI
// ======================================

const reservationSelect = {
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
      roomNumber: true,
      roomType: {
        select: {
          name: true,
        },
      },
    },
  },
  payments: {
    select: {
      type: true,
      amount: true,
      status: true,
      notes: true,
    },
  },
} as const;

function parseReservationMeta(reservation: {
  checkIn: Date;
  checkOut: Date;
  payments: { type: string; notes: string | null }[];
}) {
  const dp = reservation.payments.find((p) => p.type === "DP");
  const rawNote = getDpExpiryOriginalNote(dp?.notes);
  const meta = parseStaffAndNote(rawNote);
  const nights = Math.max(
    1,
    Math.round(
      (reservation.checkOut.getTime() - reservation.checkIn.getTime()) /
        DAY_MS
    )
  );
  const fmtHour = (h: number | null) =>
    h === null || h === undefined
      ? "-"
      : `${String(h).padStart(2, "0")}:00`;
  return {
    pic: meta.pic || "REGULER",
    guestCategory: meta.guestCategory || "Tamu Luar",
    rateType: meta.rateType,
    rateLabel: getRateInfo(meta.rateType).label,
    staffName: meta.staffName || "-",
    checkOutStaff: meta.checkOutStaff || "-",
    checkInHour: meta.checkInHour,
    checkOutHour: meta.checkOutHour,
    checkInHourText: fmtHour(meta.checkInHour),
    checkOutHourText: fmtHour(meta.checkOutHour),
    applyCharge: meta.applyCharge,
    cleanNote: meta.note || "-",
    nights,
  };
}

// ======================================
// GET - LAPORAN ADMIN
// ======================================

export async function GET(request: NextRequest) {
  try {
    // 1. AUTENTIKASI

    const session = await auth();

    if (!session?.user?.id) {
      return NextResponse.json(
        {
          message: "Silakan login terlebih dahulu.",
        },
        { status: 401 }
      );
    }

    if (session.user.role !== "ADMIN") {
      return NextResponse.json(
        {
          message: "Akses hanya untuk admin.",
        },
        { status: 403 }
      );
    }

    // 2. PERBARUI RESERVASI KEDALUWARSA

    await expirePendingDpReservations();

    // 3. BACA FILTER

    const params = request.nextUrl.searchParams;
    const today = todayWIB();

    const start =
      params.get("start") ??
      `${today.slice(0, 7)}-01`;

    const end = params.get("end") ?? today;
    const format = params.get("format");

    if (
      !validDate(start) ||
      !validDate(end) ||
      start > end
    ) {
      return NextResponse.json(
        {
          message: "Periode tanggal tidak valid.",
        },
        { status: 400 }
      );
    }

    if (
      format &&
      format !== "xlsx"
    ) {
      return NextResponse.json(
        {
          message: "Jenis ekspor laporan tidak dikenal.",
        },
        { status: 400 }
      );
    }

    // 4. BATAS WAKTU LAPORAN

    // Tanggal menginap menggunakan UTC midnight.
    const bookingStart = new Date(
      `${start}T00:00:00.000Z`
    );

    const bookingEnd = new Date(
      new Date(
        `${end}T00:00:00.000Z`
      ).getTime() + DAY_MS
    );

    // Pembayaran berdasarkan waktu nyata WIB.
    const paymentStart = new Date(
      `${start}T00:00:00+07:00`
    );

    const paymentEnd = new Date(
      new Date(
        `${end}T00:00:00+07:00`
      ).getTime() + DAY_MS
    );

    const reservationWhere = {
      checkIn: {
        gte: bookingStart,
        lt: bookingEnd,
      },
    };

    const paymentWhere = {
      status: "VERIFIED" as const,
      // Abaikan baris DP Rp0 (reservasi tanpa DP / bayar di akhir)
      amount: { gt: 0 },
      verifiedAt: {
        gte: paymentStart,
        lt: paymentEnd,
      },
    };

    // 5. IDENTIFIKASI DP KEDALUWARSA

    function expired(reservation: {
      status: string;
      payments: {
        type: string;
        notes: string | null;
      }[];
    }) {
      return (
        reservation.status === "CANCELLED" &&
        reservation.payments.some(
          (payment) =>
            payment.type === "DP" &&
            isDpExpiredNote(payment.notes)
        )
      );
    }

    // ======================================
    // EKSPOR EXCEL (.xlsx)
    // ======================================

    if (format === "xlsx") {
      const [reservationRecords, paymentRecords] =
        await Promise.all([
          prisma.reservation.findMany({
            where: reservationWhere,
            select: reservationSelect,
            orderBy: [
              { checkIn: "asc" },
              { createdAt: "desc" },
            ],
            take: EXPORT_LIMIT + 1,
          }),
          prisma.payment.findMany({
            where: paymentWhere,
            select: paymentSelect,
            orderBy: {
              verifiedAt: "desc",
            },
            take: EXPORT_LIMIT + 1,
          }),
        ]);

      if (
        reservationRecords.length > EXPORT_LIMIT ||
        paymentRecords.length > EXPORT_LIMIT
      ) {
        return NextResponse.json(
          {
            message:
              "Data terlalu banyak. Persempit periode ekspor (maksimal 5.000 baris).",
          },
          { status: 422 }
        );
      }

      const buffer = await buildReportWorkbook({
        start,
        end,
        reservations: reservationRecords.map(
          (reservation) => {
            const m = parseReservationMeta(reservation);
            return {
              createdAt: dateWIB(reservation.createdAt),
              bookingCode: reservation.bookingCode,
              guest: reservation.user.name,
              phone: reservation.user.phone ?? "-",
              email: reservation.user.email,
              pic: m.pic,
              guestCategory: m.guestCategory,
              rateType: m.rateLabel,
              roomType: reservation.room.roomType.name,
              roomNumber: reservation.room.roomNumber,
              checkIn: stayDate(reservation.checkIn),
              checkInHour: m.checkInHourText,
              staffIn: m.staffName,
              checkOut: stayDate(reservation.checkOut),
              checkOutHour: m.checkOutHourText,
              staffOut: m.checkOutStaff,
              nights: m.nights,
              guestCount: reservation.guestCount,
              status: expired(reservation)
                ? "EXPIRED_DP"
                : reservation.status,
              totalPrice: reservation.totalPrice,
              dpAmount: reservation.dpAmount,
              dpStatus:
                reservation.payments.find(
                  (payment) => payment.type === "DP"
                )?.status ?? "-",
              verifiedAmount: reservation.payments
                .filter(
                  (payment) =>
                    payment.status === "VERIFIED"
                )
                .reduce(
                  (sum, payment) => sum + payment.amount,
                  0
                ),
              notes: m.cleanNote,
            };
          }
        ),
        payments: paymentRecords.map((payment) => ({
          verifiedAt: dateWIB(payment.verifiedAt),
          bookingCode: payment.reservation.bookingCode,
          guest: payment.reservation.user.name,
          roomNumber: payment.reservation.room.roomNumber,
          type: payment.type,
          method: payment.method ?? "-",
          amount: payment.amount,
        })),
      });

      return new NextResponse(new Uint8Array(buffer), {
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="laporan-hotel-${start}-${end}.xlsx"`,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    // ======================================
    // DATA RINGKASAN LAPORAN
    // ======================================

    const [
      reservationCount,
      reservationGroups,
      verifiedCount,
      income,
      paymentTypes,
      paymentMethods,
      payments,
      expiredCount,
      reservations,
    ] = await Promise.all([
      // Total reservasi berdasarkan check-in.
      prisma.reservation.count({
        where: reservationWhere,
      }),

      // Jumlah reservasi berdasarkan status.
      prisma.reservation.groupBy({
        by: ["status"],
        where: reservationWhere,
        _count: {
          _all: true,
        },
      }),

      // Total transaksi terverifikasi.
      prisma.payment.count({
        where: paymentWhere,
      }),

      // Total nominal pembayaran.
      prisma.payment.aggregate({
        where: paymentWhere,
        _sum: {
          amount: true,
        },
      }),

      // Total penerimaan berdasarkan jenis.
      prisma.payment.groupBy({
        by: ["type"],
        where: paymentWhere,
        _sum: {
          amount: true,
        },
      }),

      // Total penerimaan berdasarkan metode.
      prisma.payment.groupBy({
        by: ["method"],
        where: paymentWhere,
        _sum: {
          amount: true,
        },
      }),

      // Pratinjau 200 transaksi.
      prisma.payment.findMany({
        where: paymentWhere,
        select: paymentSelect,
        orderBy: {
          verifiedAt: "desc",
        },
        take: PREVIEW_LIMIT,
      }),

      // Jumlah DP kedaluwarsa berdasarkan check-in.
      prisma.reservation.count({
        where: {
          ...reservationWhere,
          status: "CANCELLED",
          payments: {
            some: {
              type: "DP",
              notes: {
                startsWith: DP_EXPIRED_NOTE,
              },
            },
          },
        },
      }),

      // Pratinjau 200 reservasi.
      prisma.reservation.findMany({
        where: reservationWhere,
        select: reservationSelect,
        orderBy: [
          { checkIn: "asc" },
          { createdAt: "desc" },
        ],
        take: PREVIEW_LIMIT,
      }),
    ]);

    // ======================================
    // PERHITUNGAN PENDAPATAN
    // ======================================

    const incomeByType = (type: string) =>
      paymentTypes.find(
        (payment) => payment.type === type
      )?._sum.amount ?? 0;

    // Pisahkan CANCELLED biasa dan DP kedaluwarsa.
    const reservationStatuses: {
      status: string;
      count: number;
    }[] = reservationGroups.flatMap((group) => {
      if (group.status !== "CANCELLED") {
        return [
          {
            status: group.status,
            count: group._count._all,
          },
        ];
      }

      const normal = Math.max(
        0,
        group._count._all - expiredCount
      );

      return normal
        ? [{ status: "CANCELLED", count: normal }]
        : [];
    });

    if (expiredCount > 0) {
      reservationStatuses.push({
        status: "EXPIRED_DP",
        count: expiredCount,
      });
    }

    // ======================================
    // RESPONS LAPORAN
    // ======================================

    return NextResponse.json(
      {
        period: {
          start,
          end,
        },

        summary: {
          reservations: reservationCount,
          verifiedTransactions: verifiedCount,
          income: income._sum.amount ?? 0,
          dpIncome: incomeByType("DP"),
          settlementIncome:
            incomeByType("SETTLEMENT"),
        },

        reservationStatuses,

        paymentMethods: paymentMethods.map(
          (payment) => ({
            method:
              payment.method ?? "LAINNYA",
            amount:
              payment._sum.amount ?? 0,
          })
        ),

        reservations: reservations.map(
          (reservation) => {
            const m = parseReservationMeta(reservation);
            return {
              id: reservation.id,
              bookingCode: reservation.bookingCode,
              createdAt: reservation.createdAt,
              checkIn: reservation.checkIn,
              checkOut: reservation.checkOut,
              guestCount: reservation.guestCount,
              totalPrice: reservation.totalPrice,
              dpAmount: reservation.dpAmount,
              pic: m.pic,
              guestCategory: m.guestCategory,
              rateType: m.rateType,
              rateLabel: m.rateLabel,
              staffName: m.staffName,
              checkOutStaff: m.checkOutStaff,
              checkInHour: m.checkInHour,
              checkOutHour: m.checkOutHour,
              applyCharge: m.applyCharge,
              cleanNote: m.cleanNote,
              nights: m.nights,

              status: expired(reservation)
                ? "EXPIRED_DP"
                : reservation.status,

              dpStatus:
                reservation.payments.find(
                  (payment) =>
                    payment.type === "DP"
                )?.status ?? "-",

              verifiedAmount:
                reservation.payments
                  .filter(
                    (payment) =>
                      payment.status === "VERIFIED"
                  )
                  .reduce(
                    (sum, payment) =>
                      sum + payment.amount,
                    0
                  ),

              user: reservation.user,
              room: reservation.room,
            };
          }
        ),

        displayedReservations:
          reservations.length,

        totalReservations:
          reservationCount,

        payments,

        displayedPayments:
          payments.length,

        totalPayments:
          verifiedCount,
      },
      {
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (error) {
    console.error(
      "ADMIN REPORT ERROR:",
      error
    );

    return NextResponse.json(
      {
        message: "Gagal memuat laporan hotel.",
      },
      { status: 500 }
    );
  }
}
