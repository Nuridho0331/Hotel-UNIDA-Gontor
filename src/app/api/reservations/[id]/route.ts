
import { NextResponse } from "next/server";
import { auth } from "../../../../../auth";
import { prisma } from "../../../../../lib/prisma";
import {
  expirePendingDpReservations,
  getDpDeadline,
  getDpExpiryOriginalNote,
  isDpExpiredNote,
} from "../../../../../lib/reservation-expiry";
import { parseStaffAndNote } from "../../../../../lib/staff";

type Context = {
  params: Promise<{ id: string }>;
};

export async function GET(
  _request: Request,
  context: Context
) {
  try {
    const session = await auth();

    if (!session?.user?.id) {
      return NextResponse.json(
        { message: "Silakan login terlebih dahulu." },
        { status: 401 }
      );
    }

    if (session.user.role !== "USER") {
      return NextResponse.json(
        {
          message:
            "Detail reservasi pribadi hanya untuk tamu.",
        },
        { status: 403 }
      );
    }

    const { id } = await context.params;

    // Perbarui reservasi DP yang melewati batas dua jam.
    await expirePendingDpReservations();

    const reservation =
      await prisma.reservation.findFirst({
        where: {
          id,
          userId: session.user.id,
        },
        select: {
          id: true,
          bookingCode: true,
          checkIn: true,
          checkOut: true,
          guestCount: true,
          totalPrice: true,
          dpAmount: true,
          status: true,
          createdAt: true,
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
                  image: true,
                  capacity: true,
                },
              },
            },
          },
          payments: {
            select: {
              id: true,
              type: true,
              amount: true,
              method: true,
              status: true,
              proofImage: true,
              paidAt: true,
              verifiedAt: true,
              notes: true,
            },
            orderBy: {
              createdAt: "asc",
            },
          },
        },
      });

    if (!reservation) {
      return NextResponse.json(
        { message: "Reservasi tidak ditemukan." },
        { status: 404 }
      );
    }

    const dpPayment = reservation.payments.find(
      (payment) => payment.type === "DP"
    );

    const isExpired =
      reservation.status === "CANCELLED" &&
      isDpExpiredNote(dpPayment?.notes);

    const dpDeadline =
      reservation.status === "PENDING_DP" ||
      isExpired
        ? getDpDeadline(
            reservation.createdAt
          ).toISOString()
        : null;

    // Jangan mengirim penanda internal kedaluwarsa
    // kepada pengguna melalui catatan pembayaran.
    const payments = reservation.payments.map(
      (payment) => {
        const cleanedExpiry = getDpExpiryOriginalNote(
          payment.notes
        );
        const parsed = parseStaffAndNote(cleanedExpiry);
        return {
          ...payment,
          notes: parsed.note || null,
        };
      }
    );

    return NextResponse.json(
      {
        reservation: {
          ...reservation,
          payments,
          isExpired,
          dpDeadline,
        },
      },
      {
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (error) {
    console.error(
      "GET RESERVATION DETAIL ERROR:",
      error
    );

    return NextResponse.json(
      {
        message:
          "Gagal mengambil detail reservasi.",
      },
      { status: 500 }
    );
  }
}
