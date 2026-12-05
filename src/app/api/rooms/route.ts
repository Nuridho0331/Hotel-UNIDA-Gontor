import { NextResponse } from "next/server";
import { prisma } from "../../../../lib/prisma";
import { getDpHoldCutoff } from "../../../../lib/reservation-expiry";

const DAY_IN_MS = 24 * 60 * 60 * 1000;

const BLOCKING_RESERVATION_STATUSES = [
  "WAITING_DP_VERIFICATION",
  "CONFIRMED",
  "CHECKED_IN",
] as const;

function getTodayWIB(): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const getPart = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";

  return [getPart("year"), getPart("month"), getPart("day")].join("-");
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

async function queryRoomTypes(params: {
  guests: number | null;
  checkInDate: Date | null;
  checkOutDate: Date | null;
  dpCutoff: Date;
}) {
  const { guests, checkInDate, checkOutDate, dpCutoff } = params;

  return prisma.roomType.findMany({
    where: guests ? { capacity: { gte: guests } } : undefined,
    orderBy: {
      basePrice: "asc",
    },
    include: {
      amenities: {
        include: {
          amenity: true,
        },
      },
      ...(checkInDate && checkOutDate
        ? {
            rooms: {
              where: {
                status: "VACANT",
                reservations: {
                  none: {
                    checkIn: { lt: checkOutDate },
                    checkOut: { gt: checkInDate },
                    OR: [
                      {
                        status: {
                          in: [...BLOCKING_RESERVATION_STATUSES],
                        },
                      },
                      {
                        status: "PENDING_DP",
                        createdAt: { gt: dpCutoff },
                      },
                    ],
                  },
                },
              },
              select: { id: true },
            },
          }
        : {}),
      _count: {
        select: {
          rooms: true,
        },
      },
    },
  });
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const checkIn = searchParams.get("checkIn")?.trim() || "";
    const checkOut = searchParams.get("checkOut")?.trim() || "";
    const guestsParam = searchParams.get("guests")?.trim() || "";

    const hasDateFilter = Boolean(checkIn || checkOut);
    let checkInDate: Date | null = null;
    let checkOutDate: Date | null = null;
    let nights: number | null = null;

    if (hasDateFilter) {
      if (!checkIn || !checkOut) {
        return NextResponse.json(
          { message: "Tanggal check-in dan check-out harus diisi keduanya." },
          { status: 400 }
        );
      }

      checkInDate = parseHotelDate(checkIn);
      checkOutDate = parseHotelDate(checkOut);

      if (!checkInDate || !checkOutDate) {
        return NextResponse.json(
          { message: "Format tanggal tidak valid (gunakan YYYY-MM-DD)." },
          { status: 400 }
        );
      }

      const today = getTodayWIB();
      if (checkIn < today) {
        return NextResponse.json(
          { message: "Tanggal check-in tidak boleh di masa lalu." },
          { status: 400 }
        );
      }

      if (checkOutDate <= checkInDate) {
        return NextResponse.json(
          { message: "Tanggal check-out harus setelah tanggal check-in." },
          { status: 400 }
        );
      }

      nights = Math.round(
        (checkOutDate.getTime() - checkInDate.getTime()) / DAY_IN_MS
      );
    }

    let guests: number | null = null;
    if (guestsParam) {
      const parsed = Number(guestsParam);
      if (!Number.isInteger(parsed) || parsed < 1) {
        return NextResponse.json(
          { message: "Jumlah tamu harus berupa angka minimal 1." },
          { status: 400 }
        );
      }
      guests = parsed;
    }

    const dpCutoff = getDpHoldCutoff();

    let roomTypes;
    try {
      roomTypes = await queryRoomTypes({
        guests,
        checkInDate,
        checkOutDate,
        dpCutoff,
      });
    } catch (firstErr) {
      console.warn("Retrying GET /api/rooms after initial DB wake-up:", firstErr);
      roomTypes = await queryRoomTypes({
        guests,
        checkInDate,
        checkOutDate,
        dpCutoff,
      });
    }

    const data = roomTypes.map((roomType) => {
      const availableUnits =
        checkInDate && checkOutDate && "rooms" in roomType && Array.isArray(roomType.rooms)
          ? roomType.rooms.length
          : null;

      return {
        id: roomType.id,
        name: roomType.name,
        description: roomType.description,
        capacity: roomType.capacity,
        basePrice: roomType.basePrice,
        image: roomType.image,
        totalUnits: roomType._count.rooms,
        availableUnits,
        nights,
        estimatedTotal: nights ? roomType.basePrice * nights : null,
        amenities: roomType.amenities.map((item) => item.amenity.name),
      };
    });

    return NextResponse.json(data);
  } catch (error) {
    console.error("GET PUBLIC ROOMS ERROR:", error);

    return NextResponse.json(
      {
        message: "Gagal mengambil data kamar.",
      },
      {
        status: 500,
      }
    );
  }
}
