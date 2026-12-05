"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";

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

export default function HomeSearchBar() {
  const router = useRouter();
  const today = getTodayWIB();
  const [checkIn, setCheckIn] = useState(today);
  const [checkOut, setCheckOut] = useState(addDays(today, 1));
  const [guests, setGuests] = useState("1");

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const q = new URLSearchParams();
    if (checkIn) q.set("checkIn", checkIn);
    if (checkOut) q.set("checkOut", checkOut);
    if (guests) q.set("guests", guests);
    router.push(`/rooms?${q.toString()}`);
  }

  return (
    <section className="relative z-10 mx-auto -mt-10 max-w-5xl px-6">
      <form
        onSubmit={handleSubmit}
        className="grid gap-3 rounded-2xl border border-[#e6dfd5] bg-white p-5 shadow-lg sm:grid-cols-2 lg:grid-cols-[1fr_1fr_140px_auto]"
      >
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-neutral-500">
            Check-in
          </span>
          <input
            type="date"
            required
            min={today}
            value={checkIn}
            onChange={(e) => {
              const val = e.target.value;
              setCheckIn(val);
              if (val && (!checkOut || checkOut <= val)) {
                setCheckOut(addDays(val, 1));
              }
            }}
            className="w-full rounded-xl border border-neutral-200 bg-[#faf8f4] px-3.5 py-2.5 text-sm text-neutral-900 outline-none focus:border-amber-900 focus:bg-white"
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-medium text-neutral-500">
            Check-out
          </span>
          <input
            type="date"
            required
            min={checkIn ? addDays(checkIn, 1) : addDays(today, 1)}
            value={checkOut}
            onChange={(e) => setCheckOut(e.target.value)}
            className="w-full rounded-xl border border-neutral-200 bg-[#faf8f4] px-3.5 py-2.5 text-sm text-neutral-900 outline-none focus:border-amber-900 focus:bg-white"
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-medium text-neutral-500">
            Jumlah Tamu
          </span>
          <input
            type="number"
            min={1}
            max={20}
            value={guests}
            onChange={(e) => setGuests(e.target.value)}
            className="w-full rounded-xl border border-neutral-200 bg-[#faf8f4] px-3.5 py-2.5 text-sm text-neutral-900 outline-none focus:border-amber-900 focus:bg-white"
          />
        </label>

        <div className="flex items-end">
          <button
            type="submit"
            className="w-full rounded-xl bg-[#382d22] px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-[#4c3e30] lg:w-auto"
          >
            Cari Kamar
          </button>
        </div>
      </form>
    </section>
  );
}
