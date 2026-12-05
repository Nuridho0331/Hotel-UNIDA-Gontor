
import { NextResponse } from "next/server";
import { prisma } from "../../../../../../lib/prisma";
import {
  getDpHoldCutoff,
} from "../../../../../../lib/reservation-expiry";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

const DAY_IN_MS = 24 * 60 * 60 * 1000;

const BLOCKING_RESERVATION_STATUSES = [
  "WAITING_DP_VERIFICATION",
  "CONFIRMED",
  "CHECKED_IN",
] as const;

/**
 * Mengambil tanggal hari ini berdasarkan
 * zona waktu Hotel UNIDA Gontor (WIB).
 */
function getTodayWIB(): string {
  const parts = new Intl.DateTimeFormat(
    "en-GB",
    {
      timeZone: "Asia/Jakarta",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }
  ).formatToParts(new Date());

  const getPart = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";

  return [
    getPart("year"),
    getPart("month"),
    getPart("day"),
  ].join("-");
}

/**
 * Validasi tanggal YYYY-MM-DD.
 * Memastikan tanggal seperti 2026-02-30 ditolak.
 */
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

export async function GET(
  request: Request,
  context: RouteContext
) {
  try {
    const { id } = await context.params;

    if (!id?.trim()) {
      return NextResponse.json(
        { message: "ID tipe kamar tidak valid." },
        { status: 400 }
      );
    }

    const { searchParams } = new URL(request.url);

    const checkIn = searchParams.get("checkIn");
    const checkOut = searchParams.get("checkOut");
    const guestsInput = searchParams.get("guests");

    // Validasi input utama.
    if (!checkIn || !checkOut) {
      return NextResponse.json(
        {
          message:
            "Tanggal check-in dan check-out wajib diisi.",
        },
        { status: 400 }
      );
    }

    if (!guestsInput?.trim()) {
      return NextResponse.json(
        {
          message: "Jumlah tamu wajib diisi.",
        },
        { status: 400 }
      );
    }

    const guests = Number(guestsInput);

    if (!Number.isInteger(guests) || guests < 1) {
      return NextResponse.json(
        {
          message:
            "Jumlah tamu harus berupa bilangan bulat minimal 1.",
        },
        { status: 400 }
      );
    }

    const checkInDate = parseHotelDate(checkIn);
    const checkOutDate = parseHotelDate(checkOut);

    if (!checkInDate || !checkOutDate) {
      return NextResponse.json(
        {
          message:
            "Tanggal tidak valid. Gunakan format YYYY-MM-DD.",
        },
        { status: 400 }
      );
    }

    // Tanggal hotel menggunakan zona WIB.
    const today = getTodayWIB();

    if (checkIn < today) {
      return NextResponse.json(
        {
          message:
            "Tanggal check-in tidak boleh di masa lalu.",
        },
        { status: 400 }
      );
    }

    if (checkOutDate <= checkInDate) {
      return NextResponse.json(
        {
          message:
            "Tanggal check-out harus setelah tanggal check-in.",
        },
        { status: 400 }
      );
    }

    // Ambil informasi tipe kamar.
    const roomType = await prisma.roomType.findUnique({
      where: {
        id,
      },
      select: {
        id: true,
        name: true,
        capacity: true,
        basePrice: true,
      },
    });

    if (!roomType) {
      return NextResponse.json(
        {
          message: "Tipe kamar tidak ditemukan.",
        },
        { status: 404 }
      );
    }

    if (guests > roomType.capacity) {
      return NextResponse.json(
        {
          message:
            `Tipe kamar ini maksimal untuk ${roomType.capacity} tamu.`,
        },
        { status: 400 }
      );
    }

    /*
     * ATURAN KETERSEDIAAN
     *
     * Kamar tersedia apabila:
     *
     * 1. Unit kamar berstatus VACANT.
     * 2. Tidak ada reservasi aktif yang
     *    tanggalnya bertabrakan.
     * 3. PENDING_DP hanya menahan kamar
     *    selama maksimal dua jam.
     *
     * Dua interval menginap bertabrakan jika:
     *
     * existing.checkIn < requestedCheckOut
     * DAN
     * existing.checkOut > requestedCheckIn
     */

    const dpHoldCutoff = getDpHoldCutoff();

    const availableRooms = await prisma.room.findMany({
      where: {
        roomTypeId: id,
        status: "VACANT",

        reservations: {
          none: {
            checkIn: {
              lt: checkOutDate,
            },
            checkOut: {
              gt: checkInDate,
            },

            OR: [
              // Reservasi yang masih aktif.
              {
                status: {
                  in: [
                    ...BLOCKING_RESERVATION_STATUSES,
                  ],
                },
              },

              // DP yang belum melewati dua jam.
              {
                status: "PENDING_DP",
                createdAt: {
                  gt: dpHoldCutoff,
                },
              },
            ],
          },
        },
      },

      select: {
        id: true,
        roomNumber: true,
      },

      orderBy: {
        roomNumber: "asc",
      },
    });

    // Hitung jumlah malam.
    const nights =
      (checkOutDate.getTime() -
        checkInDate.getTime()) /
      DAY_IN_MS;

    const totalPrice = nights * roomType.basePrice;

    if (
      !Number.isSafeInteger(totalPrice) ||
      totalPrice <= 0 ||
      totalPrice > 2147483647
    ) {
      return NextResponse.json(
        {
          message:
            "Perhitungan harga tidak valid. Hubungi pihak hotel.",
        },
        { status: 400 }
      );
    }

    return NextResponse.json(
      {
        available: availableRooms.length > 0,
        availableCount: availableRooms.length,
        nights,
        basePrice: roomType.basePrice,
        totalPrice,

        roomType: {
          id: roomType.id,
          name: roomType.name,
          capacity: roomType.capacity,
        },
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    console.error(
      "CHECK ROOM AVAILABILITY ERROR:",
      error
    );

    return NextResponse.json(
      {
        message:
          "Gagal memeriksa ketersediaan kamar.",
      },
      { status: 500 }
    );
  }
}
