"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import Navlink from "./navlink";

const Navbar = () => {
  const { data: session, status } = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const role = session?.user?.role;
  const isAdmin = role === "ADMIN";
  const isKaryawan = role === "KARYAWAN";

  useEffect(() => {
    if (status !== "authenticated" || !pathname) return;

    if (
      isKaryawan &&
      pathname !== "/admin/rooms" &&
      !pathname.startsWith("/admin/rooms/")
    ) {
      router.replace("/admin/rooms");
      return;
    }

    if (
      isAdmin &&
      pathname !== "/admin" &&
      !pathname.startsWith("/admin/")
    ) {
      router.replace("/admin");
    }
  }, [status, isAdmin, isKaryawan, pathname, router]);

  const homeHref = isAdmin
    ? "/admin"
    : isKaryawan
      ? "/admin/rooms"
      : "/";

  return (
    <header className="fixed top-0 z-30 w-full border-b border-[#e8e2d9] bg-white/95 backdrop-blur-xs">
      <div className="mx-auto flex h-18 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link
          href={homeHref}
          className="flex items-center gap-3"
        >
          <Image
            src="/logoemas.png"
            alt="Logo Hotel UNIDA Gontor"
            width={46}
            height={46}
            priority
          />
          <span className="hidden text-sm font-bold tracking-tight text-[#2e2923] sm:block">
            Hotel UNIDA Gontor
          </span>
        </Link>

        <Navlink />
      </div>
    </header>
  );
};

export default Navbar;
