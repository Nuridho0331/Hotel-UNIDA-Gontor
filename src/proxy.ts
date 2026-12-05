import { NextRequest, NextResponse } from "next/server";
import { auth } from "../auth";

const protectedRoutes = [
  "/my-reservation",
  "/profile",
  "/checkout",
  "/admin",
];

const guestRoutesForStaffBlock = [
  "/about",
  "/rooms",
  "/contact",
  "/my-reservation",
  "/profile",
  "/checkout",
  "/signin",
  "/register",
];

export async function proxy(req: NextRequest) {
  const session = await auth();

  const isLoggedIn = !!session?.user;
  const role = session?.user?.role;
  const pathname = req.nextUrl.pathname;

  const isProtected = protectedRoutes.some(
    (route) =>
      pathname === route || pathname.startsWith(`${route}/`)
  );

  const isAdminRoute =
    pathname === "/admin" || pathname.startsWith("/admin/");

  const isKaryawanAllowedRoute =
    pathname === "/admin/rooms" ||
    pathname.startsWith("/admin/rooms/");

  const isUserReservation =
    pathname === "/my-reservation" ||
    pathname.startsWith("/my-reservation/") ||
    pathname === "/checkout" ||
    pathname.startsWith("/checkout/");

  const isBlockedForStaff =
    pathname === "/" ||
    guestRoutesForStaffBlock.some(
      (route) =>
        pathname === route || pathname.startsWith(`${route}/`)
    );

  if (!isLoggedIn && isProtected) {
    return NextResponse.redirect(
      new URL("/signin", req.url)
    );
  }

  if (isLoggedIn) {
    // 1. Role KARYAWAN: hanya boleh mengakses /admin/rooms (Status Kamar)
    if (role === "KARYAWAN" && !isKaryawanAllowedRoute) {
      return NextResponse.redirect(
        new URL("/admin/rooms", req.url)
      );
    }

    // 2. Role ADMIN (Staf Resepsionis): seluruh halaman tamu ditutup & diarahkan ke /admin
    if (role === "ADMIN" && isBlockedForStaff) {
      return NextResponse.redirect(
        new URL("/admin", req.url)
      );
    }

    // 3. Role USER (Pelanggan): tidak boleh masuk ke /admin/*
    if (
      role !== "ADMIN" &&
      role !== "KARYAWAN" &&
      isAdminRoute
    ) {
      return NextResponse.redirect(
        new URL("/", req.url)
      );
    }

    if (role !== "USER" && isUserReservation) {
      return NextResponse.redirect(
        new URL(
          role === "ADMIN"
            ? "/admin"
            : role === "KARYAWAN"
              ? "/admin/rooms"
              : "/",
          req.url
        )
      );
    }

    if (
      pathname === "/signin" ||
      pathname === "/register"
    ) {
      return NextResponse.redirect(
        new URL(
          role === "ADMIN"
            ? "/admin"
            : role === "KARYAWAN"
              ? "/admin/rooms"
              : "/",
          req.url
        )
      );
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico).*)",
  ],
};
