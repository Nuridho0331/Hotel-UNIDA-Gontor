import { NextResponse } from "next/server";
import { auth } from "../../../../../../auth";
import { prisma } from "../../../../../../lib/prisma";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

const allowedStatuses = [
  "VACANT",
  "OCCUPIED",
  "MAKE_UP_ROOM",
  "CHECKED_OUT",
  "OUT_OF_ORDER",
] as const;

type RoomStatusValue = (typeof allowedStatuses)[number];

// EDIT UNIT KAMAR / UPDATE STATUS KEBERSIHAN KAMAR
export async function PATCH(
  request: Request,
  context: RouteContext
) {
  try {
    const session = await auth();

    if (!session?.user) {
      return NextResponse.json(
        { message: "Unauthorized" },
        { status: 401 }
      );
    }

    const role = session.user.role;
    if (role !== "ADMIN" && role !== "KARYAWAN") {
      return NextResponse.json(
        { message: "Forbidden" },
        { status: 403 }
      );
    }

    const { id } = await context.params;
    const body = await request.json();

    const currentRoom = await prisma.room.findUnique({
      where: {
        id,
      },
      include: {
        reservations: {
          where: {
            status: "CHECKED_IN",
          },
          select: {
            id: true,
            bookingCode: true,
            user: {
              select: {
                name: true,
              },
            },
          },
          take: 1,
        },
      },
    });

    if (!currentRoom) {
      return NextResponse.json(
        { message: "Unit kamar tidak ditemukan." },
        { status: 404 }
      );
    }

    const activeStay = currentRoom.reservations[0] ?? null;

    let requestedStatus = String(
      body.status ?? currentRoom.status
    ).trim() as RoomStatusValue;

    if (!allowedStatuses.includes(requestedStatus)) {
      return NextResponse.json(
        { message: "Status kamar tidak valid." },
        { status: 400 }
      );
    }

    // Jika kamar sedang ada tamu CHECKED_IN (misal menginap 3 hari, hari ke-2 minta dibersihkan / MAKE_UP_ROOM),
    // lalu selesai dibersihkan (dikirim VACANT, OCCUPIED, atau finishCleaning), otomatis kembalikan ke OCCUPIED!
    if (
      activeStay &&
      (body.finishCleaning === true ||
        ((currentRoom.status === "CHECKED_OUT" ||
          currentRoom.status === "MAKE_UP_ROOM") &&
          (requestedStatus === "VACANT" ||
            requestedStatus === "OCCUPIED")))
    ) {
      requestedStatus = "OCCUPIED";
    }

    // Jika kamar sedang ada tamu menginap (activeStay) dan belum check-out,
    // jangan izinkan statusnya diubah menjadi VACANT (kosong) secara paksa.
    if (activeStay && requestedStatus === "VACANT") {
      return NextResponse.json(
        {
          message: `Kamar ${currentRoom.roomNumber} masih ditempati oleh tamu (${activeStay.user.name}). Jika diminta dibersihkan saat tamu masih menginap, pilih status Make Up Room.`,
        },
        { status: 409 }
      );
    }

    // Jika role KARYAWAN (atau mode update status cepat):
    if (role === "KARYAWAN" || body.onlyStatus === true) {
      const updatedRoom = await prisma.room.update({
        where: { id },
        data: {
          status: requestedStatus,
        },
        include: {
          roomType: true,
        },
      });

      const statusMsg =
        requestedStatus === "OCCUPIED" && activeStay
          ? `Kamar ${updatedRoom.roomNumber} selesai dibersihkan. Status kembali Occupied (Tamu: ${activeStay.user.name}).`
          : requestedStatus === "MAKE_UP_ROOM"
            ? `Kamar ${updatedRoom.roomNumber} ditandai Make Up Room (tamu minta dibersihkan${activeStay ? ` · ${activeStay.user.name}` : ""}).`
            : requestedStatus === "VACANT"
              ? `Kamar ${updatedRoom.roomNumber} selesai dibersihkan dan kini Siap Huni (Vacant).`
              : requestedStatus === "CHECKED_OUT"
                ? `Kamar ${updatedRoom.roomNumber} ditandai Checked Out (perlu dibersihkan setelah tamu keluar).`
                : `Status Kamar ${updatedRoom.roomNumber} berhasil diubah menjadi ${requestedStatus}.`;

      return NextResponse.json({
        message: statusMsg,
        room: updatedRoom,
      });
    }

    // Role ADMIN: bisa mengubah nomor kamar, lantai, tipe kamar, dan status
    const roomNumber = String(
      body.roomNumber ?? currentRoom.roomNumber
    ).trim();
    const floor =
      body.floor !== undefined
        ? String(body.floor ?? "").trim()
        : (currentRoom.floor ?? "");
    const roomTypeId = String(
      body.roomTypeId ?? currentRoom.roomTypeId
    ).trim();

    if (!roomNumber) {
      return NextResponse.json(
        { message: "Nomor kamar wajib diisi." },
        { status: 400 }
      );
    }

    if (!roomTypeId) {
      return NextResponse.json(
        { message: "Tipe kamar wajib dipilih." },
        { status: 400 }
      );
    }

    const duplicateRoomNumber =
      await prisma.room.findFirst({
        where: {
          roomNumber,
          NOT: {
            id,
          },
        },
      });

    if (duplicateRoomNumber) {
      return NextResponse.json(
        { message: "Nomor kamar sudah digunakan." },
        { status: 409 }
      );
    }

    const roomType = await prisma.roomType.findUnique({
      where: {
        id: roomTypeId,
      },
    });

    if (!roomType) {
      return NextResponse.json(
        { message: "Tipe kamar tidak ditemukan." },
        { status: 404 }
      );
    }

    const updatedRoom = await prisma.room.update({
      where: {
        id,
      },
      data: {
        roomNumber,
        floor: floor || null,
        roomTypeId,
        status: requestedStatus,
      },
      include: {
        roomType: true,
      },
    });

    return NextResponse.json({
      message: "Unit kamar berhasil diperbarui.",
      room: updatedRoom,
    });
  } catch (error) {
    console.error("UPDATE ROOM ERROR:", error);

    return NextResponse.json(
      {
        message: "Gagal memperbarui unit kamar.",
      },
      {
        status: 500,
      }
    );
  }
}

// DELETE UNIT KAMAR (Hanya ADMIN)
export async function DELETE(
  request: Request,
  context: RouteContext
) {
  try {
    const session = await auth();

    if (!session?.user) {
      return NextResponse.json(
        { message: "Unauthorized" },
        { status: 401 }
      );
    }

    if (session.user.role !== "ADMIN") {
      return NextResponse.json(
        { message: "Forbidden" },
        { status: 403 }
      );
    }

    const { id } = await context.params;

    const room = await prisma.room.findUnique({
      where: {
        id,
      },
      include: {
        _count: {
          select: {
            reservations: true,
          },
        },
      },
    });

    if (!room) {
      return NextResponse.json(
        { message: "Unit kamar tidak ditemukan." },
        { status: 404 }
      );
    }

    if (room._count.reservations > 0) {
      return NextResponse.json(
        {
          message:
            "Unit kamar tidak dapat dihapus karena sudah memiliki data reservasi.",
        },
        {
          status: 409,
        }
      );
    }

    await prisma.room.delete({
      where: {
        id,
      },
    });

    return NextResponse.json({
      message: "Unit kamar berhasil dihapus.",
    });
  } catch (error) {
    console.error("DELETE ROOM ERROR:", error);

    return NextResponse.json(
      {
        message: "Gagal memperbarui atau menghapus unit kamar.",
      },
      {
        status: 500,
      }
    );
  }
}
