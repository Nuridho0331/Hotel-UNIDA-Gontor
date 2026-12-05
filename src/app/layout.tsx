
import type { Metadata } from "next";
import { Raleway } from "next/font/google";
import { SessionProvider } from "next-auth/react";

import "./globals.css";
import Navbar from "./components/navbar/navbar";
import { auth } from "../../auth";

const raleway = Raleway({
  variable: "--font-raleway",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Hotel UNIDA Gontor",
    template: "%s | Hotel UNIDA Gontor",
  },

  description:
    "Sistem informasi dan pemesanan kamar Hotel UNIDA Gontor. Temukan pilihan kamar, cek ketersediaan, dan kelola reservasi secara online.",

  applicationName: "Hotel UNIDA Gontor",

  keywords: [
    "Hotel UNIDA Gontor",
    "Reservasi Hotel",
    "Booking Kamar",
    "Hotel",
  ],

  robots: {
    index: true,
    follow: true,
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const session = await auth();

  return (
    <html lang="id">
      <body className={`${raleway.variable} antialiased`}>
        <SessionProvider session={session}>
          <Navbar />

          <div className="min-h-screen bg-[#f7f4ef]">
            {children}
          </div>
        </SessionProvider>
      </body>
    </html>
  );
}
