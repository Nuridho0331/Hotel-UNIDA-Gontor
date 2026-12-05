import { prisma } from "./prisma";

export const DP_HOLD_DURATION_MS =
  2 * 60 * 60 * 1000;

export const DP_EXPIRED_NOTE =
  "SYSTEM_EXPIRED_DP_2H";

export const DP_EXPIRED_MESSAGE =
  "Batas pembayaran DP 2 jam telah berakhir. Silakan buat reservasi baru.";

export function getDpDeadline(
  createdAt: Date | string
): Date {
  const createdAtMs =
    createdAt instanceof Date
      ? createdAt.getTime()
      : new Date(createdAt).getTime();

  if (!Number.isFinite(createdAtMs)) {
    throw new Error("Tanggal reservasi tidak valid.");
  }

  return new Date(
    createdAtMs + DP_HOLD_DURATION_MS
  );
}

export function getDpHoldCutoff(
  now: Date = new Date()
): Date {
  return new Date(
    now.getTime() - DP_HOLD_DURATION_MS
  );
}

export function isDpHoldExpired(
  createdAt: Date | string,
  now: Date = new Date()
): boolean {
  return (
    now.getTime() >=
    getDpDeadline(createdAt).getTime()
  );
}

export function isDpExpiredNote(
  value: string | null | undefined
): boolean {
  return Boolean(
    value &&
      (value === DP_EXPIRED_NOTE ||
        value.startsWith(`${DP_EXPIRED_NOTE}\n`))
  );
}

export function getDpExpiryOriginalNote(
  value: string | null | undefined
): string | null {
  if (!value) return null;

  if (!isDpExpiredNote(value)) {
    return value;
  }

  return (
    value
      .slice(DP_EXPIRED_NOTE.length)
      .replace(/^\r?\n/, "") || null
  );
}

function markDpExpiredNote(
  value: string | null | undefined
): string {
  if (isDpExpiredNote(value)) {
    return value as string;
  }

  const originalNote = value?.trim();

  return originalNote
    ? `${DP_EXPIRED_NOTE}\n${originalNote}`
    : DP_EXPIRED_NOTE;
}

/**
 * Menandai reservasi PENDING_DP yang telah melewati
 * batas dua jam sebagai CANCELLED.
 *
 * Penanda kedaluwarsa disimpan pada Payment.notes,
 * sehingga tidak membutuhkan perubahan schema Prisma.
 *
 * Reservasi yang sudah menunggu verifikasi admin tidak
 * ikut dibatalkan hanya karena waktu dua jam berlalu.
 */
export async function expirePendingDpReservations(
  now: Date = new Date()
): Promise<number> {
  const cutoff = getDpHoldCutoff(now);

  const staleReservations =
    await prisma.reservation.findMany({
      where: {
        status: "PENDING_DP",
        createdAt: {
          lte: cutoff,
        },
        payments: {
          some: {
            type: "DP",
            status: {
              in: ["UNPAID", "REJECTED"],
            },
          },
        },
      },
      select: {
        id: true,
        payments: {
          where: {
            type: "DP",
          },
          select: {
            id: true,
            status: true,
            notes: true,
          },
        },
      },
    });

  let expiredCount = 0;

  for (const reservation of staleReservations) {
    const dp = reservation.payments[0];

    if (
      !dp ||
      (dp.status !== "UNPAID" &&
        dp.status !== "REJECTED")
    ) {
      continue;
    }

    try {
      const expired = await prisma.$transaction(
        async (tx) => {
          const updatedReservation =
            await tx.reservation.updateMany({
              where: {
                id: reservation.id,
                status: "PENDING_DP",
                createdAt: {
                  lte: cutoff,
                },
                payments: {
                  some: {
                    type: "DP",
                    status: {
                      in: ["UNPAID", "REJECTED"],
                    },
                  },
                },
              },
              data: {
                status: "CANCELLED",
              },
            });

          if (updatedReservation.count !== 1) {
            return false;
          }

          const updatedPayment =
            await tx.payment.updateMany({
              where: {
                id: dp.id,
                status: {
                  in: ["UNPAID", "REJECTED"],
                },
              },
              data: {
                notes: markDpExpiredNote(dp.notes),
              },
            });

          if (updatedPayment.count !== 1) {
            throw new Error(
              "DP_EXPIRY_PAYMENT_STATE_CHANGED"
            );
          }

          return true;
        }
      );

      if (expired) {
        expiredCount += 1;
      }
    } catch (error) {
      if (
        error instanceof Error &&
        error.message ===
          "DP_EXPIRY_PAYMENT_STATE_CHANGED"
      ) {
        // Kondisi pembayaran berubah saat diproses.
        // Transaksi dibatalkan agar status tidak parsial.
        continue;
      }

      throw error;
    }
  }

  return expiredCount;
}