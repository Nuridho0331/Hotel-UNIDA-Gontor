
import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { auth } from "../../../../auth";
import { prisma } from "../../../../lib/prisma";
import {
  expirePendingDpReservations,
  getDpDeadline,
  getDpHoldCutoff,
  isDpExpiredNote,
} from "../../../../lib/reservation-expiry";

const BLOCKING_STATUSES = [
  "WAITING_DP_VERIFICATION",
  "CONFIRMED",
  "CHECKED_IN",
] as const;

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

async function requireUser() {
  const session = await auth();

  if (!session?.user?.id) {
    return {
      error: NextResponse.json(
        { message: "Silakan login terlebih dahulu." },
        { status: 401 }
      ),
      userId: null,
    };
  }

  if (session.user.role !== "USER") {
    return {
      error: NextResponse.json(
        {
          message:
            "Akun admin tidak dapat melakukan reservasi sebagai tamu.",
        },
        { status: 403 }
      ),
      userId: null,
    };
  }

  return {
    error: null,
    userId: session.user.id,
  };
}

export async function POST(request: Request) {
  try {
    const access = await requireUser();

    if (access.error) return access.error;

    const userId = access.userId;

    if (!userId) {
      return NextResponse.json(
        { message: "Sesi tidak valid." },
        { status: 401 }
      );
    }

    const body = await request.json();

    const roomTypeId = String(
      body.roomTypeId ?? ""
    ).trim();

    const checkIn = String(
      body.checkIn ?? ""
    ).trim();

    const checkOut = String(
      body.checkOut ?? ""
    ).trim();

    const guestCount = Number(body.guestCount);

    if (!roomTypeId || !checkIn || !checkOut) {
      return NextResponse.json(
        { message: "Data reservasi belum lengkap." },
        { status: 400 }
      );
    }

    if (
      !Number.isInteger(guestCount) ||
      guestCount < 1
    ) {
      return NextResponse.json(
        { message: "Jumlah tamu tidak valid." },
        { status: 400 }
      );
    }

    const datePattern = /^\d{4}-\d{2}-\d{2}$/;

    if (
      !datePattern.test(checkIn) ||
      !datePattern.test(checkOut)
    ) {
      return NextResponse.json(
        {
          message:
            "Format tanggal harus YYYY-MM-DD.",
        },
        { status: 400 }
      );
    }

    const checkInDate = new Date(
      `${checkIn}T00:00:00.000Z`
    );

    const checkOutDate = new Date(
      `${checkOut}T00:00:00.000Z`
    );

    if (
      Number.isNaN(checkInDate.getTime()) ||
      Number.isNaN(checkOutDate.getTime())
    ) {
      return NextResponse.json(
        { message: "Tanggal tidak valid." },
        { status: 400 }
      );
    }

    if (
      checkInDate.toISOString().slice(0, 10) !==
        checkIn ||
      checkOutDate.toISOString().slice(0, 10) !==
        checkOut
    ) {
      return NextResponse.json(
        {
          message:
            "Tanggal reservasi tidak valid.",
        },
        { status: 400 }
      );
    }

    const dateParts = new Intl.DateTimeFormat(
      "en-GB",
      {
        timeZone: "Asia/Jakarta",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }
    ).formatToParts(new Date());

    const part = (name: string) =>
      dateParts.find((item) => item.type === name)
        ?.value ?? "";

    const today =
      `${part("year")}-${part("month")}-${part("day")}`;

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
            "Tanggal check-out harus setelah check-in.",
        },
        { status: 400 }
      );
    }

    const roomType = await prisma.roomType.findUnique({
      where: { id: roomTypeId },
    });

    if (!roomType) {
      return NextResponse.json(
        { message: "Tipe kamar tidak ditemukan." },
        { status: 404 }
      );
    }

    if (guestCount > roomType.capacity) {
      return NextResponse.json(
        {
          message:
            `Kapasitas maksimal ${roomType.capacity} tamu.`,
        },
        { status: 400 }
      );
    }

    const DAY = 24 * 60 * 60 * 1000;

    const nights =
      (checkOutDate.getTime() -
        checkInDate.getTime()) /
      DAY;

    const totalPrice = nights * roomType.basePrice;

    if (
      !Number.isSafeInteger(totalPrice) ||
      totalPrice <= 0
    ) {
      return NextResponse.json(
        {
          message:
            "Total harga reservasi tidak valid.",
        },
        { status: 400 }
      );
    }

    const dpSetting =
      await prisma.systemSetting.findUnique({
        where: { key: "BOOKING_DP_AMOUNT" },
      });

    const dpAmount = Number(
      dpSetting?.value ?? "100000"
    );

    if (
      !Number.isSafeInteger(dpAmount) ||
      dpAmount <= 0
    ) {
      return NextResponse.json(
        { message: "Konfigurasi DP tidak valid." },
        { status: 500 }
      );
    }

    // Bersihkan reservasi DP yang telah kedaluwarsa.
    // Pemeriksaan cutoff di bawah tetap dilakukan,
    // sehingga kamar yang kedaluwarsa tidak terus tertahan.
    await expirePendingDpReservations();

    const reservation = await prisma.$transaction(
      async (tx) => {
        // Serialisasi proses booking untuk tipe kamar yang sama.
        await tx.$queryRaw`
          SELECT pg_advisory_xact_lock(
            hashtext(${roomTypeId})
          )::text AS locked
        `;

        const dpHoldCutoff = getDpHoldCutoff();

        const availableRoom =
          await tx.room.findFirst({
            where: {
              roomTypeId,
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
                    {
                      status: {
                        in: [...BLOCKING_STATUSES],
                      },
                    },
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
            orderBy: {
              roomNumber: "asc",
            },
          });

        if (!availableRoom) return null;

        let bookingCode = generateBookingCode();

        while (
          await tx.reservation.findUnique({
            where: { bookingCode },
          })
        ) {
          bookingCode = generateBookingCode();
        }

        return tx.reservation.create({
          data: {
            bookingCode,
            checkIn: checkInDate,
            checkOut: checkOutDate,
            guestCount,
            totalPrice,
            dpAmount,
            status: "PENDING_DP",
            userId,
            roomId: availableRoom.id,
            payments: {
              create: {
                type: "DP",
                amount: dpAmount,
                status: "UNPAID",
              },
            },
          },
          include: {
            room: {
              include: {
                roomType: true,
              },
            },
          },
        });
      }
    );

    if (!reservation) {
      return NextResponse.json(
        {
          message:
            "Kamar tidak tersedia untuk tanggal tersebut.",
        },
        { status: 409 }
      );
    }

    return NextResponse.json(
      {
        message: "Reservasi berhasil dibuat.",
        reservation: {
          id: reservation.id,
          bookingCode: reservation.bookingCode,
          checkIn: reservation.checkIn,
          checkOut: reservation.checkOut,
          guestCount: reservation.guestCount,
          nights,
          totalPrice: reservation.totalPrice,
          dpAmount: reservation.dpAmount,
          status: reservation.status,
          dpDeadline: getDpDeadline(
            reservation.createdAt
          ).toISOString(),
          room: {
            id: reservation.room.id,
            roomNumber: reservation.room.roomNumber,
            roomType: reservation.room.roomType.name,
          },
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error(
      "CREATE RESERVATION ERROR:",
      error
    );

    return NextResponse.json(
      { message: "Gagal membuat reservasi." },
      { status: 500 }
    );
  }
}

export async function GET() {
  try {
    const access = await requireUser();

    if (access.error) return access.error;

    const userId = access.userId;

    if (!userId) {
      return NextResponse.json(
        { message: "Sesi tidak valid." },
        { status: 401 }
      );
    }

    await expirePendingDpReservations();

    const reservations =
      await prisma.reservation.findMany({
        where: { userId },
        select: {
          id: true,
          bookingCode: true,
          checkIn: true,
          checkOut: true,
          totalPrice: true,
          status: true,
          createdAt: true,
          payments: {
            where: {
              type: "DP",
            },
            select: {
              notes: true,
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
        },
        orderBy: {
          createdAt: "desc",
        },
      });

    const data = reservations.map(
      ({
        createdAt,
        payments,
        ...reservation
      }) => {
        const isExpired =
          reservation.status === "CANCELLED" &&
          payments.some((payment) =>
            isDpExpiredNote(payment.notes)
          );

        return {
          ...reservation,
          isExpired,
          dpDeadline:
            reservation.status === "PENDING_DP"
              ? getDpDeadline(
                  createdAt
                ).toISOString()
              : null,
        };
      }
    );

    return NextResponse.json(
      { reservations: data },
      {
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (error) {
    console.error(
      "LIST RESERVATIONS ERROR:",
      error
    );

    return NextResponse.json(
      { message: "Gagal mengambil reservasi." },
      { status: 500 }
    );
  }
}
