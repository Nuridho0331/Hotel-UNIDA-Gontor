"use client";

import { IoClose, IoMenu } from "react-icons/io5";
import { useState } from "react";
import { useSession, signOut } from "next-auth/react";
import { usePathname } from "next/navigation";
import Image from "next/image";
import Link from "next/link";

type NavItem = {
  href: string;
  label: string;
  exact?: boolean;
};

export default function Navlink() {
  const [isOpen, setIsOpen] = useState(false);
  const { data: session } = useSession();
  const pathname = usePathname();

  const role = session?.user?.role;
  const isAdmin = role === "ADMIN";
  const isKaryawan = role === "KARYAWAN";
  const isUser = role === "USER";

  const guestLinks: NavItem[] = [
    { href: "/", label: "Home", exact: true },
    { href: "/about", label: "About" },
    { href: "/rooms", label: "Rooms" },
    { href: "/contact", label: "Contact" },
  ];

  if (isUser) {
    guestLinks.push(
      {
        href: "/my-reservation",
        label: "My Reservation",
      },
      {
        href: "/profile",
        label: "Profil",
      }
    );
  }

  const adminLinks: NavItem[] = [
    { href: "/admin", label: "Dashboard", exact: true },
    { href: "/admin/rooms", label: "Kamar" },
    { href: "/admin/reservations", label: "Reservasi" },
    { href: "/admin/reports", label: "Laporan" },
  ];

  const karyawanLinks: NavItem[] = [
    {
      href: "/admin/rooms",
      label: "Status Kamar",
      exact: true,
    },
  ];

  const links = isAdmin
    ? adminLinks
    : isKaryawan
      ? karyawanLinks
      : guestLinks;

  function isLinkActive(link: NavItem) {
    if (!pathname) return false;
    if (link.exact) {
      return pathname === link.href;
    }
    return (
      pathname === link.href ||
      pathname.startsWith(`${link.href}/`)
    );
  }

  const userInitial = (
    session?.user?.name?.trim()?.[0] ||
    session?.user?.email?.trim()?.[0] ||
    "U"
  ).toUpperCase();

  return (
    <>
      <button
        type="button"
        aria-label="Buka atau tutup navigasi"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
        className="rounded-lg p-2 text-neutral-700 lg:hidden"
      >
        {isOpen ? (
          <IoClose className="h-7 w-7" />
        ) : (
          <IoMenu className="h-7 w-7" />
        )}
      </button>

      <div
        className={`${
          isOpen ? "block" : "hidden"
        } absolute left-0 right-0 top-full border-t border-[#e8e2d9] bg-white shadow-md lg:static lg:block lg:border-0 lg:bg-transparent lg:shadow-none`}
      >
        <ul className="flex flex-col gap-1.5 p-4 lg:flex-row lg:items-center lg:gap-1.5 lg:p-0">
          {links.map((link) => {
            const active = isLinkActive(link);

            return (
              <li key={link.href}>
                <Link
                  href={link.href}
                  onClick={() => setIsOpen(false)}
                  className={`block whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-semibold uppercase tracking-wider transition ${
                    active
                      ? "bg-[#382d22] text-white shadow-xs"
                      : "text-neutral-700 hover:bg-[#f5f0e8] hover:text-[#382d22]"
                  }`}
                >
                  {link.label}
                </Link>
              </li>
            );
          })}

          {session ? (
            <li className="mt-2 flex items-center justify-between gap-2.5 border-t border-[#eee9e2] pt-3 lg:ml-3 lg:mt-0 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
              <div className="flex items-center gap-2">
                {session.user.image ? (
                  <Image
                    src={session.user.image}
                    alt="Avatar pengguna"
                    width={30}
                    height={30}
                    className="rounded-full object-cover"
                  />
                ) : (
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#ede6dc] text-xs font-bold text-[#4e3b28]">
                    {userInitial}
                  </span>
                )}
                <div className="leading-tight">
                  <span className="block max-w-[130px] truncate text-xs font-semibold text-neutral-800">
                    {session.user.name ||
                      (isAdmin
                        ? "Staf Hotel"
                        : isKaryawan
                          ? "Karyawan"
                          : "Tamu")}
                  </span>
                  {(isAdmin || isKaryawan) && (
                    <span className="block text-[10px] font-medium uppercase tracking-wider text-[#8c7659]">
                      {isAdmin ? "Staf / Admin" : "Karyawan"}
                    </span>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  signOut({ callbackUrl: "/signin" })
                }
                className="whitespace-nowrap rounded-lg border border-[#dfd8ce] bg-[#f8f6f2] px-3 py-1.5 text-xs font-semibold text-[#382d22] transition hover:bg-[#ebe5dc]"
              >
                Sign Out
              </button>
            </li>
          ) : (
            <li className="mt-2 lg:ml-2 lg:mt-0">
              <Link
                href="/signin"
                onClick={() => setIsOpen(false)}
                className="block whitespace-nowrap rounded-lg bg-[#382d22] px-5 py-2 text-center text-xs font-semibold text-white transition hover:bg-[#524232]"
              >
                Sign In
              </Link>
            </li>
          )}
        </ul>
      </div>
    </>
  );
}
