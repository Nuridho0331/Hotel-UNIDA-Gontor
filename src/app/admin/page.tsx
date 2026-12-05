import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "../../../auth";
import { prisma } from "../../../lib/prisma";
import {
  expirePendingDpReservations,
  getDpExpiryOriginalNote,
} from "../../../lib/reservation-expiry";
import { getStaffColor, parseStaffAndNote } from "../../../lib/staff";

export const dynamic = "force-dynamic";

const DAY_MS = 86_400_000;

const money = (v: number) =>
  "Rp " + new Intl.NumberFormat("id-ID").format(Math.round(v));

const shortDate = (v: Date) =>
  new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(v);

function todayRanges() {
  const p = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(new Date());
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  const today = `${g("year")}-${g("month")}-${g("day")}`;
  const stayStart = new Date(`${today}T00:00:00.000Z`);
  // Rentang pemasukan: tanggal 1 bulan ini 00:00 WIB s/d tanggal 1 bulan depan 00:00 WIB
  const y = Number(g("year"));
  const m = Number(g("month"));
  const nextY = m === 12 ? y + 1 : y;
  const nextM = m === 12 ? 1 : m + 1;
  const moneyStart = new Date(`${g("year")}-${g("month")}-01T00:00:00+07:00`);
  const moneyEnd = new Date(
    `${nextY}-${String(nextM).padStart(2, "0")}-01T00:00:00+07:00`
  );

  // 6 bulan terakhir (termasuk bulan ini) untuk grafik pendapatan
  const months6: Array<{ key: string; label: string; isCurrent: boolean }> = [];
  for (let offset = 5; offset >= 0; offset--) {
    const d = new Date(Date.UTC(y, m - 1 - offset, 1));
    const yy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
    months6.push({
      key: `${yy}-${mm}`,
      label: new Intl.DateTimeFormat("id-ID", {
        month: "short",
        timeZone: "UTC",
      }).format(d),
      isCurrent: offset === 0,
    });
  }
  const sixMonthStart = new Date(`${months6[0].key}-01T00:00:00+07:00`);

  return {
    stayStart,
    stayEnd: new Date(stayStart.getTime() + DAY_MS),
    moneyStart,
    moneyEnd,
    sixMonthStart,
    months6,
  };
}

const ROOM_STATUS = {
  VACANT: {
    label: "Vacant",
    dot: "bg-emerald-500",
    card: "border-emerald-200 bg-emerald-50/60 hover:border-emerald-400",
    text: "text-emerald-800",
  },
  OCCUPIED: {
    label: "Occupied",
    dot: "bg-[#382d22]",
    card: "border-[#382d22] bg-[#382d22] text-white",
    text: "text-[#e9dfd2]",
  },
  MAKE_UP_ROOM: {
    label: "Make Up Room",
    dot: "bg-sky-500",
    card: "border-sky-300 bg-sky-50 hover:border-sky-400",
    text: "text-sky-900",
  },
  CHECKED_OUT: {
    label: "Checked Out",
    dot: "bg-amber-500",
    card: "border-amber-300 bg-amber-50 hover:border-amber-400",
    text: "text-amber-800",
  },
  OUT_OF_ORDER: {
    label: "Out of Order",
    dot: "bg-stone-400",
    card: "border-stone-200 bg-stone-100 text-stone-500",
    text: "text-stone-500",
  },
} as const;

const REMINDERS = [
  "Pastikan status check-in & check-out tamu sudah benar",
  "Cek keadaan kamar & ketersediaan toiletries / amenities",
  "Berikan kupon sarapan kepada tamu",
  "Laporkan jika ada masalah kamar (sarana, teknis, kebutuhan)",
  "Teliti administrasi tamu (check & re-check)",
];

export default async function AdminDashboardPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/signin");
  if (session.user.role === "KARYAWAN") redirect("/admin/rooms");
  if (session.user.role !== "ADMIN") redirect("/");

  await expirePendingDpReservations();
  const { stayStart, stayEnd, moneyStart, moneyEnd, sixMonthStart, months6 } = todayRanges();

  const guestSelect = {
    id: true,
    bookingCode: true,
    checkIn: true,
    checkOut: true,
    status: true,
    totalPrice: true,
    user: { select: { name: true } },
    room: { select: { roomNumber: true } },
    payments: { where: { type: "DP" as const }, select: { notes: true } },
  };

  const [rooms, arrivals, departures, waitingDp, income, recentPayments] = await Promise.all([
    prisma.room.findMany({
      orderBy: { roomNumber: "asc" },
      select: {
        id: true,
        roomNumber: true,
        floor: true,
        status: true,
        roomType: { select: { name: true } },
        reservations: {
          where: {
            status: { in: ["CHECKED_IN", "CONFIRMED"] },
            checkIn: { lt: stayEnd },
            checkOut: { gte: stayStart },
          },
          orderBy: { checkIn: "asc" },
          take: 2,
          select: {
            checkIn: true,
            checkOut: true,
            status: true,
            user: { select: { name: true } },
          },
        },
      },
    }),
    prisma.reservation.findMany({
      where: { checkIn: { gte: stayStart, lt: stayEnd }, status: { in: ["CONFIRMED", "CHECKED_IN"] } },
      orderBy: { status: "asc" },
      select: guestSelect,
    }),
    prisma.reservation.findMany({
      where: { checkOut: { gte: stayStart, lt: stayEnd }, status: { in: ["CHECKED_IN", "CHECKED_OUT"] } },
      orderBy: { status: "asc" },
      select: guestSelect,
    }),
    prisma.reservation.count({ where: { status: "WAITING_DP_VERIFICATION" } }),
    prisma.payment.aggregate({
      where: { status: "VERIFIED", amount: { gt: 0 }, verifiedAt: { gte: moneyStart, lt: moneyEnd } },
      _sum: { amount: true },
      _count: true,
    }),
    prisma.payment.findMany({
      where: { status: "VERIFIED", amount: { gt: 0 }, verifiedAt: { gte: sixMonthStart, lt: moneyEnd } },
      select: { amount: true, verifiedAt: true },
    }),
  ]);

  const monthTotals = new Map<string, number>();
  for (const pm of recentPayments) {
    if (!pm.verifiedAt) continue;
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Jakarta",
      year: "numeric",
      month: "2-digit",
    }).formatToParts(pm.verifiedAt);
    const yy = parts.find((x) => x.type === "year")?.value ?? "";
    const mm = parts.find((x) => x.type === "month")?.value ?? "";
    const key = `${yy}-${mm}`;
    monthTotals.set(key, (monthTotals.get(key) ?? 0) + pm.amount);
  }
  const revenueSeries = months6.map((mItem) => ({
    ...mItem,
    amount: monthTotals.get(mItem.key) ?? 0,
  }));
  const maxRevenue = Math.max(...revenueSeries.map((x) => x.amount), 1);
  const total6Months = revenueSeries.reduce((sum, x) => sum + x.amount, 0);

  const count = (s: string) => rooms.filter((r) => r.status === s).length;
  const occupied = count("OCCUPIED") + count("MAKE_UP_ROOM");
  const vacant = count("VACANT");
  const makeUp = count("MAKE_UP_ROOM");
  const dirty = count("CHECKED_OUT");
  const sellable = rooms.length - count("OUT_OF_ORDER");
  const occupancy = sellable ? Math.round((occupied / sellable) * 100) : 0;

  const arrivalsPending = arrivals.filter((r) => r.status === "CONFIRMED").length;
  const departuresPending = departures.filter((r) => r.status === "CHECKED_IN").length;

  const floors = new Map<string, typeof rooms>();
  for (const r of rooms) {
    const f = r.floor ?? r.roomNumber.charAt(0);
    floors.set(f, [...(floors.get(f) ?? []), r]);
  }

  const greeting = new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Asia/Jakarta",
  }).format(new Date());

  const staffOf = (notes?: string | null) =>
    parseStaffAndNote(getDpExpiryOriginalNote(notes)).staffName;

  return (
    <main className="min-h-screen bg-[#f7f5f1] px-4 pb-16 pt-24 text-[#241d17] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl space-y-6">
        {/* HEADER */}
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-sm capitalize text-[#8a7f72]">{greeting}</p>
            <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
          </div>
          <div className="flex gap-2">
            <Link href="/admin/reports" className="rounded-lg border border-[#e2dbd0] bg-white px-3 py-2 text-sm font-medium text-[#4b3e32] hover:bg-[#f6f3ee]">
              Laporan
            </Link>
            <Link href="/admin/reservations" className="rounded-lg bg-[#382d22] px-4 py-2 text-sm font-semibold text-white hover:bg-[#4b3d2f]">
              + Reservasi
            </Link>
          </div>
        </header>

        {/* ALERT DP */}
        {waitingDp > 0 && (
          <Link
            href="/admin/reservations"
            className="flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900 hover:bg-blue-100"
          >
            <span>
              <strong>{waitingDp} bukti DP</strong> dari tamu online menunggu dicek
            </span>
            <span className="font-medium">Cek sekarang →</span>
          </Link>
        )}

        {/* KPI HARI INI */}
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-[#ebe5dc] bg-white p-4">
            <p className="text-xs text-[#8a7f72]">Okupansi</p>
            <p className="mt-1 text-2xl font-semibold">{occupancy}%</p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#f1ede6]">
              <div className="h-full rounded-full bg-[#382d22]" style={{ width: `${occupancy}%` }} />
            </div>
            <p className="mt-1.5 text-xs text-[#8a7f72]">{occupied} dari {sellable} kamar</p>
          </div>
          <div className="rounded-xl border border-[#ebe5dc] bg-white p-4">
            <p className="text-xs text-[#8a7f72]">Check-in hari ini</p>
            <p className="mt-1 text-2xl font-semibold">{arrivals.length}</p>
            <p className="mt-1.5 text-xs text-[#8a7f72]">
              {arrivalsPending > 0 ? `${arrivalsPending} belum datang` : "Semua sudah datang"}
            </p>
          </div>
          <div className="rounded-xl border border-[#ebe5dc] bg-white p-4">
            <p className="text-xs text-[#8a7f72]">Check-out hari ini</p>
            <p className="mt-1 text-2xl font-semibold">{departures.length}</p>
            <p className="mt-1.5 text-xs text-[#8a7f72]">
              {departuresPending > 0 ? `${departuresPending} belum keluar` : "Semua sudah keluar"}
            </p>
          </div>
          <div className="rounded-xl bg-[#382d22] p-4 text-white">
            <p className="text-xs capitalize text-[#d6cabb]">
              Pemasukan{" "}
              {new Intl.DateTimeFormat("id-ID", {
                month: "long",
                year: "numeric",
                timeZone: "Asia/Jakarta",
              }).format(new Date())}
            </p>
            <p className="mt-1 truncate text-2xl font-semibold">{money(income._sum.amount ?? 0)}</p>
            <p className="mt-1.5 text-xs text-[#d6cabb]">{income._count} transaksi</p>
          </div>
        </section>

        {/* GRAFIK PENDAPATAN 6 BULAN TERAKHIR */}
        <section className="rounded-xl border border-[#ebe5dc] bg-white p-5">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="font-semibold">Pendapatan 6 bulan terakhir</h2>
              <p className="mt-0.5 text-xs text-[#8a7f72]">
                Total pembayaran terverifikasi (DP &amp; pelunasan)
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs text-[#8a7f72]">Total 6 bulan</p>
              <p className="text-sm font-semibold tabular-nums">{money(total6Months)}</p>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-6 items-end gap-3 pt-2">
            {revenueSeries.map((item) => {
              const pct = item.amount > 0 ? Math.max(10, Math.round((item.amount / maxRevenue) * 100)) : 4;
              return (
                <div key={item.key} className="flex flex-col items-center gap-1.5">
                  <span
                    className="max-w-full truncate text-[10px] font-medium text-[#6b6157] tabular-nums"
                    title={money(item.amount)}
                  >
                    {item.amount > 0
                      ? item.amount >= 1_000_000
                        ? `${(item.amount / 1_000_000).toFixed(1)} jt`
                        : `${Math.round(item.amount / 1_000)} rb`
                      : "Rp 0"}
                  </span>
                  <div className="flex h-28 w-full items-end rounded-lg bg-[#f6f3ee] p-1">
                    <div
                      className={`w-full rounded-md transition-all ${
                        item.isCurrent ? "bg-[#382d22]" : "bg-[#c9b89f]"
                      }`}
                      style={{ height: `${pct}%` }}
                      title={`${item.label}: ${money(item.amount)}`}
                    />
                  </div>
                  <span
                    className={`text-xs ${
                      item.isCurrent ? "font-semibold text-[#241d17]" : "text-[#8a7f72]"
                    }`}
                  >
                    {item.label}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        <div className="grid items-start gap-6 lg:grid-cols-[1fr_340px]">
          {/* STATUS KAMAR */}
          <section className="rounded-xl border border-[#ebe5dc] bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-semibold">Status kamar</h2>
              <div className="flex flex-wrap gap-3 text-xs text-[#6b6157]">
                {(["VACANT", "OCCUPIED", "MAKE_UP_ROOM", "CHECKED_OUT", "OUT_OF_ORDER"] as const).map((s) => (
                  <span key={s} className="inline-flex items-center gap-1.5">
                    <span className={`h-2 w-2 rounded-full ${ROOM_STATUS[s].dot}`} />
                    {ROOM_STATUS[s].label} <strong>{count(s)}</strong>
                  </span>
                ))}
              </div>
            </div>

            {(dirty > 0 || makeUp > 0) && (
              <div className="mt-3 space-y-1.5">
                {makeUp > 0 && (
                  <Link href="/admin/rooms" className="block rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-900 hover:bg-sky-100">
                    🧹 <strong>{makeUp} kamar Make Up Room</strong> (tamu sedang menginap minta kamar dibersihkan) →
                  </Link>
                )}
                {dirty > 0 && (
                  <Link href="/admin/rooms" className="block rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 hover:bg-amber-100">
                    <strong>{dirty} kamar Checked Out</strong> perlu dibersihkan sebelum siap dipakai tamu baru →
                  </Link>
                )}
              </div>
            )}

            <div className="mt-4 space-y-5">
              {[...floors.entries()].map(([floor, list]) => (
                <div key={floor}>
                  <p className="mb-2 text-xs font-medium text-[#a39889]">Lantai {floor}</p>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
                    {list.map((room) => {
                      const st = ROOM_STATUS[room.status as keyof typeof ROOM_STATUS] ?? ROOM_STATUS.OUT_OF_ORDER;
                      const inHouseGuest = room.reservations.find(
                        (r) => r.status === "CHECKED_IN"
                      );
                      const nextBooking = room.reservations.find(
                        (r) => r.status === "CONFIRMED"
                      );
                      const guest = inHouseGuest ?? nextBooking;
                      const isInHouse = room.status === "OCCUPIED" || room.status === "MAKE_UP_ROOM";
                      return (
                        <Link
                          key={room.id}
                          href={room.status === "CHECKED_OUT" || room.status === "MAKE_UP_ROOM" || room.status === "OUT_OF_ORDER" ? "/admin/rooms" : "/admin/reservations"}
                          className={`rounded-lg border p-2.5 transition ${st.card}`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold">{room.roomNumber}</span>
                            <span className={`h-2 w-2 rounded-full ${st.dot}`} />
                          </div>
                          <p className={`mt-1 truncate text-[11px] ${st.text}`}>
                            {isInHouse && inHouseGuest
                              ? inHouseGuest.user.name
                              : nextBooking
                                ? `Masuk: ${nextBooking.user.name}`
                                : st.label}
                          </p>
                          <p className={`truncate text-[10px] opacity-75 ${st.text}`}>
                            {room.status === "MAKE_UP_ROOM"
                              ? "Make Up Room"
                              : isInHouse && guest
                                ? `s/d ${shortDate(guest.checkOut)}`
                                : room.roomType.name}
                          </p>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* SIDEBAR: TAMU HARI INI + PENGINGAT */}
          <aside className="space-y-4">
            {[
              { title: "Datang hari ini", list: arrivals, doneStatus: "CHECKED_IN", doneLabel: "Sudah masuk", todo: "Check-in" },
              { title: "Pulang hari ini", list: departures, doneStatus: "CHECKED_OUT", doneLabel: "Sudah keluar", todo: "Check-out" },
            ].map((box) => (
              <section key={box.title} className="rounded-xl border border-[#ebe5dc] bg-white">
                <div className="flex items-center justify-between border-b border-[#f1ede6] px-4 py-3">
                  <h2 className="text-sm font-semibold">{box.title}</h2>
                  <span className="text-xs text-[#8a7f72]">{box.list.length}</span>
                </div>
                {box.list.length === 0 ? (
                  <p className="px-4 py-5 text-center text-xs text-[#a39889]">Tidak ada</p>
                ) : (
                  <ul className="divide-y divide-[#f4f0ea]">
                    {box.list.map((r) => {
                      const done = r.status === box.doneStatus;
                      const staff = staffOf(r.payments[0]?.notes);
                      return (
                        <li key={r.id}>
                          <Link href="/admin/reservations" className="flex items-center gap-3 px-4 py-2.5 hover:bg-[#faf8f4]">
                            <span className="w-10 rounded-md bg-[#f4f1ec] py-1 text-center text-xs font-semibold">
                              {r.room.roomNumber}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className={`block truncate text-sm ${done ? "text-[#a39889] line-through" : "font-medium"}`}>
                                {r.user.name}
                              </span>
                              {staff && (
                                <span className={`text-[11px] ${getStaffColor(staff).text}`}>{staff}</span>
                              )}
                            </span>
                            <span className={`text-xs font-medium ${done ? "text-emerald-600" : "text-[#8a6d4b]"}`}>
                              {done ? `✓ ${box.doneLabel}` : `${box.todo} →`}
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            ))}

            <section className="rounded-xl border border-[#ebe5dc] bg-white p-4">
              <h2 className="text-sm font-semibold">Pengingat shift</h2>
              <ul className="mt-3 space-y-2">
                {REMINDERS.map((t) => (
                  <li key={t} className="flex gap-2 text-xs text-[#5b4f43]">
                    <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#c9b89f]" />
                    {t}
                  </li>
                ))}
              </ul>
            </section>

            <p className="text-center text-xs text-[#a39889]">
              Vacant {vacant} · Terisi {occupied} · Kotor {dirty}
            </p>
          </aside>
        </div>
      </div>
    </main>
  );
}
