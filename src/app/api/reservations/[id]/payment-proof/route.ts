
import { NextResponse } from "next/server";
import { auth } from "../../../../../../auth";
import { prisma } from "../../../../../../lib/prisma";
import {
  DP_EXPIRED_MESSAGE,
  DP_EXPIRED_NOTE,
  expirePendingDpReservations,
  getDpHoldCutoff,
  isDpExpiredNote,
} from "../../../../../../lib/reservation-expiry";

type Context = {
  params: Promise<{ id: string }>;
};

const MAX_PROOF_BYTES = 700 * 1024;
const MAX_BODY_BYTES = 1050 * 1024;

function validImage(dataUrl: unknown): dataUrl is string {
  if (typeof dataUrl !== "string") return false;

  const match = new RegExp(
    "^data:image/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$"
  ).exec(dataUrl);

  if (!match) return false;

  const encoded = match[2];

  if (
    encoded.length >
    Math.ceil(MAX_PROOF_BYTES / 3) * 4 + 4
  ) {
    return false;
  }

  const bytes = Buffer.from(encoded, "base64");

  if (!bytes.length || bytes.length > MAX_PROOF_BYTES) {
    return false;
  }

  if (bytes.toString("base64") !== encoded) {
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

export async function POST(
  request: Request,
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
            "Upload bukti DP hanya untuk akun tamu.",
        },
        { status: 403 }
      );
    }

    const contentLength = Number(
      request.headers.get("content-length") ?? 0
    );

    if (
      Number.isFinite(contentLength) &&
      contentLength > MAX_BODY_BYTES
    ) {
      return NextResponse.json(
        { message: "Bukti pembayaran terlalu besar." },
        { status: 413 }
      );
    }

    const rawBody = await request.text();

    if (
      Buffer.byteLength(rawBody, "utf8") >
      MAX_BODY_BYTES
    ) {
      return NextResponse.json(
        { message: "Bukti pembayaran terlalu besar." },
        { status: 413 }
      );
    }

    let body: unknown;

    try {
      body = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { message: "Format data tidak valid." },
        { status: 400 }
      );
    }

    const data = body as Record<string, unknown>;
    const method = data?.method;
    const proofImage = data?.proofImage;

    if (method !== "TRANSFER" && method !== "QRIS") {
      return NextResponse.json(
        { message: "Pilih TRANSFER atau QRIS." },
        { status: 400 }
      );
    }

    if (!validImage(proofImage)) {
      return NextResponse.json(
        {
          message:
            "Bukti harus JPG, PNG, atau WebP maksimal 700 KB.",
        },
        { status: 400 }
      );
    }

    const { id } = await context.params;

    // Membersihkan reservasi lama terlebih dahulu.
    // Pemeriksaan deadline tetap dilakukan kembali
    // di dalam transaksi sebelum bukti diterima.
    await expirePendingDpReservations();

    const outcome = await prisma.$transaction(
      async (tx) => {
        const reservation =
          await tx.reservation.findFirst({
            where: {
              id,
              userId: session.user.id,
            },
            select: {
              id: true,
              status: true,
              createdAt: true,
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

        if (!reservation) return "NOT_FOUND";

        const dp = reservation.payments[0];

        // Reservasi yang sudah ditandai kedaluwarsa
        // tidak boleh mengirim bukti pembayaran lagi.
        if (
          reservation.status === "CANCELLED" &&
          dp &&
          isDpExpiredNote(dp.notes)
        ) {
          return "EXPIRED";
        }

        if (reservation.status !== "PENDING_DP") {
          return "NOT_PENDING";
        }

        if (
          !dp ||
          (dp.status !== "UNPAID" &&
            dp.status !== "REJECTED")
        ) {
          return "NOT_PENDING";
        }

        // Hitung batas waktu sedekat mungkin dengan
        // perubahan status pembayaran.
        const cutoff = getDpHoldCutoff();

        if (reservation.createdAt <= cutoff) {
          const cancelled =
            await tx.reservation.updateMany({
              where: {
                id,
                userId: session.user.id,
                status: "PENDING_DP",
                createdAt: {
                  lte: cutoff,
                },
                payments: {
                  some: {
                    id: dp.id,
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

          if (cancelled.count !== 1) {
            return "STATE_CONFLICT";
          }

          const marked =
            await tx.payment.updateMany({
              where: {
                id: dp.id,
                status: {
                  in: ["UNPAID", "REJECTED"],
                },
              },
              data: {
                notes: dp.notes?.trim()
                  ? `${DP_EXPIRED_NOTE}\n${dp.notes.trim()}`
                  : DP_EXPIRED_NOTE,
              },
            });

          if (marked.count !== 1) {
            throw new Error(
              "RESERVATION_STATE_CONFLICT"
            );
          }

          return "EXPIRED";
        }

        // Simpan bukti pembayaran secara atomik.
        const updated = await tx.payment.updateMany({
          where: {
            id: dp.id,
            status: {
              in: ["UNPAID", "REJECTED"],
            },
          },
          data: {
            method,
            proofImage,
            status: "PENDING",
            paidAt: new Date(),
            notes: null,
            verifiedAt: null,
            verifiedById: null,
          },
        });

        if (updated.count !== 1) {
          return "STATE_CONFLICT";
        }

        // Pastikan reservasi belum berubah status.
        // Jika gagal, transaksi membatalkan perubahan DP.
        const waiting =
          await tx.reservation.updateMany({
            where: {
              id,
              userId: session.user.id,
              status: "PENDING_DP",
              createdAt: {
                gt: cutoff,
              },
            },
            data: {
              status: "WAITING_DP_VERIFICATION",
            },
          });

        if (waiting.count !== 1) {
          throw new Error(
            "RESERVATION_STATE_CONFLICT"
          );
        }

        return "OK";
      }
    );

    if (outcome === "NOT_FOUND") {
      return NextResponse.json(
        { message: "Reservasi tidak ditemukan." },
        { status: 404 }
      );
    }

    if (outcome === "EXPIRED") {
      return NextResponse.json(
        {
          message: DP_EXPIRED_MESSAGE,
          status: "CANCELLED",
          isExpired: true,
        },
        { status: 410 }
      );
    }

    if (outcome === "STATE_CONFLICT") {
      return NextResponse.json(
        {
          message:
            "Status pembayaran berubah. Muat ulang halaman sebelum mencoba kembali.",
        },
        { status: 409 }
      );
    }

    if (outcome !== "OK") {
      return NextResponse.json(
        {
          message:
            "Bukti DP sudah dikirim atau reservasi tidak menunggu DP.",
        },
        { status: 409 }
      );
    }

    return NextResponse.json({
      message:
        "Bukti DP berhasil dikirim dan menunggu verifikasi admin.",
      status: "WAITING_DP_VERIFICATION",
    });
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "RESERVATION_STATE_CONFLICT"
    ) {
      return NextResponse.json(
        {
          message:
            "Status reservasi berubah. Muat ulang halaman.",
        },
        { status: 409 }
      );
    }

    console.error("UPLOAD DP PROOF ERROR:", error);

    return NextResponse.json(
      { message: "Gagal mengirim bukti pembayaran." },
      { status: 500 }
    );
  }
}
