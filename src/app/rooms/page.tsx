"use client";

/* eslint-disable @next/next/no-img-element */

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useEffect, useMemo, useState } from "react";

type RoomType = {
  id: string;
  name: string;
  description: string;
  capacity: number;
  basePrice: number;
  image: string | null;
  totalUnits: number;
  availableUnits?: number | null;
  nights?: number | null;
  estimatedTotal?: number | null;
  amenities: string[];
};

type SortOption = "price-asc" | "price-desc" | "capacity-desc";

function formatRupiah(value: number) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value);
}

function getTodayWIB() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";

  return `${get("year")}-${get("month")}-${get("day")}`;
}

function addDays(dateStr: string, days: number) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function getRoomImageByName(name: string) {
  const images: Record<string, string> = {
    "Sharing Room": "/rooms/hostel_room.png",
    "Classic Family": "/rooms/classic_family.png",
    "Twin Deluxe": "/rooms/twin_deluxe.png",
    "Superior Family": "/rooms/superior_family.png",
    "Triple Deluxe": "/rooms/triple_deluxe.png",
    "VIP": "/rooms/vip.png",
    "VVIP": "/rooms/vvip.png",
  };

  return images[name] || "/IMG_0334.JPG";
}

function RoomsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const urlCheckIn = searchParams.get("checkIn") ?? "";
  const urlCheckOut = searchParams.get("checkOut") ?? "";
  const urlGuests = searchParams.get("guests") ?? "";

  const [checkIn, setCheckIn] = useState(urlCheckIn);
  const [checkOut, setCheckOut] = useState(urlCheckOut);
  const [guests, setGuests] = useState(urlGuests || "1");
  const [sortBy, setSortBy] = useState<SortOption>("price-asc");

  const [rooms, setRooms] = useState<RoomType[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const today = getTodayWIB();
  const isFiltered = Boolean(urlCheckIn && urlCheckOut);

  useEffect(() => {
    let active = true;
    const query = new URLSearchParams();
    if (urlCheckIn) query.set("checkIn", urlCheckIn);
    if (urlCheckOut) query.set("checkOut", urlCheckOut);
    if (urlGuests) query.set("guests", urlGuests);

    const qs = query.toString();
    const url = qs ? `/api/rooms?${qs}` : "/api/rooms";

    const timer = window.setTimeout(async () => {
      try {
        setLoading(true);
        setError("");

        const response = await fetch(url, { cache: "no-store" });
        const data = await response.json();

        if (!active) return;

        if (!response.ok) {
          setError(data.message || "Gagal mengambil data kamar.");
          setRooms([]);
          return;
        }

        setRooms(Array.isArray(data) ? data : []);
      } catch {
        if (active) {
          setError("Terjadi kesalahan saat mengambil data kamar.");
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [urlCheckIn, urlCheckOut, urlGuests]);

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if ((checkIn && !checkOut) || (!checkIn && checkOut)) {
      setError("Isi tanggal check-in dan check-out keduanya untuk mengecek ketersediaan.");
      return;
    }

    if (checkIn && checkOut && checkOut <= checkIn) {
      setError("Tanggal check-out harus setelah tanggal check-in.");
      return;
    }

    const query = new URLSearchParams();
    if (checkIn && checkOut) {
      query.set("checkIn", checkIn);
      query.set("checkOut", checkOut);
    }
    if (guests && Number(guests) >= 1) {
      query.set("guests", guests);
    }

    const qs = query.toString();
    router.push(qs ? `/rooms?${qs}` : "/rooms");
  }

  function handleReset() {
    setCheckIn("");
    setCheckOut("");
    setGuests("1");
    setError("");
    router.push("/rooms");
  }

  const sortedRooms = useMemo(() => {
    const list = [...rooms];
    if (sortBy === "price-desc") {
      list.sort((a, b) => b.basePrice - a.basePrice);
    } else if (sortBy === "capacity-desc") {
      list.sort((a, b) => b.capacity - a.capacity);
    } else {
      list.sort((a, b) => a.basePrice - b.basePrice);
    }
    return list;
  }, [rooms, sortBy]);

  function buildDetailHref(roomId: string) {
    if (!urlCheckIn || !urlCheckOut) return `/rooms/${roomId}`;
    const q = new URLSearchParams({
      checkIn: urlCheckIn,
      checkOut: urlCheckOut,
    });
    if (urlGuests) q.set("guests", urlGuests);
    return `/rooms/${roomId}?${q.toString()}`;
  }

  return (
    <main className="min-h-screen bg-[#f7f4ef] pt-24">
      {/* HEADER */}
      <section className="border-b border-[#e8e2d9] bg-white">
        <div className="mx-auto max-w-7xl px-6 py-10">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-800">
            Hotel UNIDA Gontor
          </p>

          <h1 className="mt-2 text-3xl font-semibold text-neutral-900 md:text-4xl">
            Pilih Kamar
          </h1>

          <p className="mt-2 max-w-2xl text-sm text-neutral-500">
            Cari ketersediaan kamar berdasarkan tanggal check-in, check-out, dan jumlah tamu Anda.
          </p>

          {/* SEARCH BAR */}
          <form
            onSubmit={handleSearch}
            className="mt-6 grid gap-3 rounded-2xl border border-[#e6dfd5] bg-[#faf8f4] p-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_130px_170px_auto]"
          >
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-neutral-600">
                Check-in
              </span>
              <input
                type="date"
                min={today}
                value={checkIn}
                onChange={(e) => {
                  const val = e.target.value;
                  setCheckIn(val);
                  if (val && (!checkOut || checkOut <= val)) {
                    setCheckOut(addDays(val, 1));
                  }
                }}
                className="w-full rounded-xl border border-[#ddd5c9] bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-amber-900"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-neutral-600">
                Check-out
              </span>
              <input
                type="date"
                min={checkIn ? addDays(checkIn, 1) : addDays(today, 1)}
                value={checkOut}
                onChange={(e) => setCheckOut(e.target.value)}
                className="w-full rounded-xl border border-[#ddd5c9] bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-amber-900"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-neutral-600">
                Jumlah Tamu
              </span>
              <input
                type="number"
                min={1}
                max={20}
                value={guests}
                onChange={(e) => setGuests(e.target.value)}
                className="w-full rounded-xl border border-[#ddd5c9] bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-amber-900"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-neutral-600">
                Urutkan
              </span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="w-full rounded-xl border border-[#ddd5c9] bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-amber-900"
              >
                <option value="price-asc">Harga Terendah</option>
                <option value="price-desc">Harga Tertinggi</option>
                <option value="capacity-desc">Kapasitas Terbesar</option>
              </select>
            </label>

            <div className="flex items-end gap-2">
              <button
                type="submit"
                className="w-full rounded-xl bg-[#382d22] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#4c3e30] lg:w-auto"
              >
                Cari Kamar
              </button>

              {(isFiltered || urlGuests) && (
                <button
                  type="button"
                  onClick={handleReset}
                  className="rounded-xl border border-[#ddd5c9] bg-white px-3.5 py-2.5 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
                >
                  Reset
                </button>
              )}
            </div>
          </form>

          {isFiltered && !loading && !error && (
            <p className="mt-3 text-xs text-neutral-600">
              Menampilkan ketersediaan untuk{" "}
              <strong className="text-neutral-900">{urlCheckIn}</strong> s/d{" "}
              <strong className="text-neutral-900">{urlCheckOut}</strong>
              {urlGuests ? (
                <>
                  {" "}
                  · minimal kapasitas{" "}
                  <strong className="text-neutral-900">{urlGuests} tamu</strong>
                </>
              ) : null}
              .
            </p>
          )}
        </div>
      </section>

      {/* CONTENT */}
      <section className="mx-auto max-w-7xl px-6 py-10">
        {loading && (
          <div className="py-20 text-center text-neutral-500">
            Memuat daftar kamar...
          </div>
        )}

        {error && (
          <div className="mb-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {error}
          </div>
        )}

        {!loading && !error && sortedRooms.length === 0 && (
          <div className="rounded-2xl border border-[#e6dfd5] bg-white py-16 text-center">
            <h2 className="text-xl font-semibold text-neutral-800">
              Kamar tidak ditemukan
            </h2>

            <p className="mt-2 text-sm text-neutral-500">
              Tidak ada tipe kamar yang sesuai dengan kriteria pencarian Anda.
            </p>

            {(isFiltered || urlGuests) && (
              <button
                type="button"
                onClick={handleReset}
                className="mt-5 rounded-xl bg-[#382d22] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#4c3e30]"
              >
                Tampilkan Semua Kamar
              </button>
            )}
          </div>
        )}

        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {sortedRooms.map((room) => {
            const hasAvailability =
              typeof room.availableUnits === "number";
            const isAvailable =
              !hasAvailability || (room.availableUnits ?? 0) > 0;

            return (
              <article
                key={room.id}
                className={`overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm transition hover:-translate-y-1 hover:shadow-md ${
                  !isAvailable ? "opacity-75" : ""
                }`}
              >
                {/* IMAGE */}
                <div className="relative aspect-[16/10] overflow-hidden bg-neutral-100">
                  <img
                    src={getRoomImageByName(room.name)}
                    alt={room.name}
                    className="h-full w-full object-cover"
                  />

                  {hasAvailability && (
                    <span
                      className={`absolute right-3 top-3 rounded-full px-3 py-1 text-xs font-semibold shadow-sm ${
                        isAvailable
                          ? "bg-emerald-600 text-white"
                          : "bg-red-600 text-white"
                      }`}
                    >
                      {isAvailable
                        ? `Tersedia ${room.availableUnits} unit`
                        : "Penuh di tanggal ini"}
                    </span>
                  )}
                </div>

                {/* BODY */}
                <div className="p-6">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h2 className="text-xl font-semibold text-neutral-900">
                        {room.name}
                      </h2>

                      <p className="mt-1 text-sm text-neutral-500">
                        Maks. {room.capacity} tamu
                      </p>
                    </div>

                    <span className="rounded-full bg-neutral-100 px-3 py-1 text-xs text-neutral-600">
                      {room.totalUnits} unit
                    </span>
                  </div>

                  <p className="mt-4 line-clamp-3 text-sm leading-6 text-neutral-500">
                    {room.description}
                  </p>

                  {room.amenities.length > 0 && (
                    <div className="mt-4 flex flex-wrap gap-2">
                      {room.amenities.slice(0, 4).map((amenity) => (
                        <span
                          key={amenity}
                          className="rounded-full border border-neutral-200 px-3 py-1 text-xs text-neutral-600"
                        >
                          {amenity}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="mt-6 border-t border-neutral-100 pt-5">
                    <p className="text-xs text-neutral-400">
                      {room.nights
                        ? `Estimasi ${room.nights} malam`
                        : "Mulai dari"}
                    </p>

                    <div className="mt-1 flex items-end justify-between gap-3">
                      <div>
                        <span className="text-xl font-semibold text-neutral-900">
                          {formatRupiah(
                            room.estimatedTotal ?? room.basePrice
                          )}
                        </span>

                        <span className="text-sm text-neutral-400">
                          {room.nights ? ` (${formatRupiah(room.basePrice)}/mlm)` : " / malam"}
                        </span>
                      </div>

                      <Link
                        href={buildDetailHref(room.id)}
                        className="shrink-0 rounded-xl bg-amber-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-amber-950"
                      >
                        {isAvailable ? "Pilih Kamar" : "Lihat Detail"}
                      </Link>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </main>
  );
}

export default function RoomsPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-[#f7f4ef] pt-32 text-center text-neutral-500">
          Memuat halaman kamar...
        </main>
      }
    >
      <RoomsContent />
    </Suspense>
  );
}
