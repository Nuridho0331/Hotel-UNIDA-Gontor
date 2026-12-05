import { NextResponse } from "next/server";
import { compare, hash } from "bcryptjs";
import { auth } from "../../../../auth";
import { prisma } from "../../../../lib/prisma";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json(
        { message: "Silakan login terlebih dahulu." },
        { status: 401 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        createdAt: true,
      },
    });

    if (!user) {
      return NextResponse.json(
        { message: "Akun tidak ditemukan." },
        { status: 404 }
      );
    }

    return NextResponse.json({ user });
  } catch (error) {
    console.error("GET PROFILE ERROR:", error);
    return NextResponse.json(
      { message: "Gagal memuat profil pengguna." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json(
        { message: "Silakan login terlebih dahulu." },
        { status: 401 }
      );
    }

    const body = (await request.json()) as {
      action?: "UPDATE_INFO" | "CHANGE_PASSWORD";
      name?: string;
      phone?: string;
      currentPassword?: string;
      newPassword?: string;
    };

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        passwordHash: true,
      },
    });

    if (!user) {
      return NextResponse.json(
        { message: "Akun tidak ditemukan." },
        { status: 404 }
      );
    }

    if (body.action === "CHANGE_PASSWORD") {
      const currentPassword = String(body.currentPassword ?? "");
      const newPassword = String(body.newPassword ?? "");

      if (!currentPassword || !newPassword) {
        return NextResponse.json(
          { message: "Kata sandi saat ini dan kata sandi baru wajib diisi." },
          { status: 400 }
        );
      }

      if (newPassword.length < 6) {
        return NextResponse.json(
          { message: "Kata sandi baru minimal 6 karakter." },
          { status: 400 }
        );
      }

      const valid = await compare(currentPassword, user.passwordHash);
      if (!valid) {
        return NextResponse.json(
          { message: "Kata sandi saat ini tidak sesuai." },
          { status: 400 }
        );
      }

      const passwordHash = await hash(newPassword, 10);
      await prisma.user.update({
        where: { id: user.id },
        data: { passwordHash },
      });

      return NextResponse.json({
        message: "Kata sandi berhasil diperbarui.",
      });
    }

    const name = String(body.name ?? "").trim();
    const phone = String(body.phone ?? "").trim();

    if (name.length < 2) {
      return NextResponse.json(
        { message: "Nama lengkap minimal 2 karakter." },
        { status: 400 }
      );
    }

    if (phone && !/^[0-9+\-\s()]{8,20}$/.test(phone)) {
      return NextResponse.json(
        { message: "Format nomor telepon/WhatsApp tidak valid." },
        { status: 400 }
      );
    }

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        name,
        phone: phone || null,
      },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        createdAt: true,
      },
    });

    return NextResponse.json({
      message: "Profil berhasil diperbarui.",
      user: updated,
    });
  } catch (error) {
    console.error("PATCH PROFILE ERROR:", error);
    return NextResponse.json(
      { message: "Gagal memperbarui profil." },
      { status: 500 }
    );
  }
}
