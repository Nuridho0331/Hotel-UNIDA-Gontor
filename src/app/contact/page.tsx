import type { Metadata } from "next";
import Link from "next/link";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Kontak & Lokasi — Hotel UNIDA Gontor",
  description:
    "Alamat, peta lokasi, jam operasional resepsionis, dan saluran komunikasi resmi Hotel UNIDA Gontor di Siman, Ponorogo.",
};

const DEFAULT_ADDRESS =
  "Kampus Universitas Darussalam Gontor, Jl. Raya Siman Km. 6, Kec. Siman, Kab. Ponorogo, Jawa Timur 63471";

const MAPS_QUERY = encodeURIComponent(
  "Hotel UNIDA Gontor, Universitas Darussalam Gontor, Siman, Ponorogo"
);

export default function ContactPage() {
  const phone = process.env.HOTEL_CONTACT_PHONE?.trim() || "";
  const email = process.env.HOTEL_CONTACT_EMAIL?.trim() || "";
  const address =
    process.env.HOTEL_CONTACT_ADDRESS?.trim() || DEFAULT_ADDRESS;
  const whatsappRaw =
    process.env.HOTEL_CONTACT_WHATSAPP?.replace(/\D/g, "") || "";
  const whatsappUrl = whatsappRaw
    ? `https://wa.me/${whatsappRaw}?text=${encodeURIComponent(
        "Assalamu'alaikum, saya ingin menanyakan informasi reservasi kamar Hotel UNIDA Gontor."
      )}`
    : "";

  return (
    <main className="min-h-screen bg-[#f7f4ef] pb-24 pt-28 text-[#1d1b18]">
      {/* HEADER EDITORIAL */}
      <section className="mx-auto max-w-6xl px-6 lg:px-10">
        <div className="border-b border-[#e2dad0] pb-10">
          <p className="text-xs font-medium uppercase tracking-[0.22em] text-[#8a5a2b]">
            Lokasi &amp; Resepsionis
          </p>
          <div className="mt-4 grid gap-6 lg:grid-cols-[1.2fr_0.8fr] lg:items-end">
            <h1 className="text-4xl font-semibold leading-[1.08] tracking-[-0.03em] md:text-5xl">
              Hubungi Hotel
              <br />
              UNIDA Gontor
            </h1>
            <p className="text-sm leading-7 text-neutral-600 md:text-base">
              Berada di dalam lingkungan Kampus Universitas Darussalam Gontor,
              Siman, Ponorogo. Untuk keperluan reservasi rombongan, kegiatan
              kampus, atau konfirmasi pembayaran DP, silakan hubungi resepsionis
              kami.
            </p>
          </div>
        </div>

        {/* INFORMASI UTAMA + FOTO */}
        <div className="mt-12 grid gap-10 lg:grid-cols-[1fr_1.05fr] lg:items-start">
          {/* KOLOM KIRI: DETAIL KONTAK TERSTRUKTUR */}
          <div className="space-y-8">
            <div className="divide-y divide-[#e5ded4] border-y border-[#e5ded4]">
              <div className="py-5">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#8a7f72]">
                  Alamat
                </p>
                <p className="mt-2 text-sm leading-7 text-[#1d1b18]">
                  {address}
                </p>
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${MAPS_QUERY}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#8a5a2b] hover:underline"
                >
                  Buka petunjuk arah di Google Maps →
                </a>
              </div>

              {(phone || whatsappUrl) && (
                <div className="py-5">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#8a7f72]">
                    Resepsionis &amp; WhatsApp
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
                    {phone && (
                      <a
                        href={`tel:${phone}`}
                        className="font-semibold text-[#1d1b18] hover:text-[#8a5a2b]"
                      >
                        {phone}
                      </a>
                    )}
                    {whatsappUrl && (
                      <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#382d22] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#4e3f30]"
                      >
                        Chat WhatsApp Resepsionis
                      </a>
                    )}
                  </div>
                </div>
              )}

              {email && (
                <div className="py-5">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#8a7f72]">
                    Email Resmi
                  </p>
                  <a
                    href={`mailto:${email}`}
                    className="mt-2 inline-block break-all text-sm font-semibold text-[#1d1b18] hover:text-[#8a5a2b]"
                  >
                    {email}
                  </a>
                </div>
              )}

              <div className="grid gap-6 py-5 sm:grid-cols-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#8a7f72]">
                    Jam Meja Resepsionis
                  </p>
                  <ul className="mt-2 space-y-1 text-sm text-[#1d1b18]">
                    <li>Pagi: 07.00 – 12.00 WIB</li>
                    <li>Siang: 13.00 – 18.00 WIB</li>
                    <li>Malam: 19.00 – 22.00 WIB</li>
                  </ul>
                </div>

                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#8a7f72]">
                    Waktu Menginap
                  </p>
                  <ul className="mt-2 space-y-1 text-sm text-[#1d1b18]">
                    <li>Check-in mulai 14.00 WIB</li>
                    <li>Check-out sebelum 12.00 WIB</li>
                  </ul>
                </div>
              </div>
            </div>

            {/* AKSI CEPAT RESERVASI */}
            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/rooms"
                className="rounded-lg bg-[#382d22] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#4e3f30]"
              >
                Cek Ketersediaan Kamar
              </Link>
              <Link
                href="/my-reservation"
                className="rounded-lg border border-[#d6cdc1] bg-white px-5 py-2.5 text-sm font-medium text-[#2c241d] transition hover:bg-[#f2ede5]"
              >
                Cek Status Reservasi Saya
              </Link>
            </div>
          </div>

          {/* KOLOM KANAN: FOTO HOTEL & PETA */}
          <div className="space-y-4">
            <div className="overflow-hidden rounded-xl border border-[#e5ded4] bg-[#ece6dc]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/IMG_0334.JPG"
                alt="Gedung Hotel UNIDA Gontor"
                className="h-56 w-full object-cover sm:h-64"
              />
            </div>

            <div className="overflow-hidden rounded-xl border border-[#e5ded4] bg-white">
              <iframe
                title="Peta Lokasi Hotel UNIDA Gontor"
                src={`https://www.google.com/maps?q=${MAPS_QUERY}&output=embed`}
                className="h-64 w-full border-0"
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
              />
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
