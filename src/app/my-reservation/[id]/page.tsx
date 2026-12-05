"use client";

/* eslint-disable @next/next/no-img-element */

import Link from "next/link";
import { useParams } from "next/navigation";
import { ChangeEvent, useEffect, useState } from "react";
import { prepareProofImageDataUrl } from "../../../../lib/client-image";

type Payment = {
  id: string;
  type: string;
  amount: number;
  method: string | null;
  status: string;
  proofImage: string | null;
  notes: string | null;
};

type Reservation = {
  id: string;
  bookingCode: string;
  checkIn: string;
  checkOut: string;
  guestCount: number;
  totalPrice: number;
  dpAmount: number;
  status: string;
  createdAt?: string;
  isExpired?: boolean;
  dpDeadline?: string | null;
  user?: {
    name: string;
    email: string;
    phone: string | null;
  };
  room: {
    roomNumber: string;
    roomType: {
      name: string;
    };
  };
  payments: Payment[];
};

type ReservationResult = {
  id: string;
  reservation: Reservation | null;
  error: string;
};

function money(value: number) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value);
}

function date(value: string) {
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(value));
}

function escapeHtml(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function printBookingReceipt(item: Reservation) {
  const dp = item.payments.find((p) => p.type === "DP");
  const settlement = item.payments.find((p) => p.type === "SETTLEMENT");
  const verifiedTotal = item.payments
    .filter((p) => p.status === "VERIFIED")
    .reduce((sum, p) => sum + p.amount, 0);
  const remaining = Math.max(0, item.totalPrice - verifiedTotal);
  const nights = Math.max(
    1,
    Math.round(
      (new Date(item.checkOut).getTime() - new Date(item.checkIn).getTime()) /
        86_400_000
    )
  );
  const printedAt = new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  }).format(new Date());

  const html = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>Bukti Reservasi ${escapeHtml(item.bookingCode)} - Hotel UNIDA Gontor</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: "Segoe UI", Arial, sans-serif; color: #241d17; margin: 0; padding: 32px; background: #fff; }
    .box { max-width: 720px; margin: 0 auto; border: 1px solid #dfd7cc; border-radius: 14px; overflow: hidden; }
    .head { background: #382d22; color: #fff; padding: 24px 28px; display: flex; justify-content: space-between; align-items: center; gap: 16px; }
    .head h1 { margin: 0; font-size: 20px; letter-spacing: 0.02em; }
    .head p { margin: 4px 0 0; font-size: 12px; color: #e2d7c8; }
    .badge { background: rgba(255,255,255,0.14); padding: 6px 12px; border-radius: 999px; font-size: 11px; font-weight: 600; }
    .body { padding: 24px 28px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px 24px; margin-bottom: 20px; }
    .label { font-size: 11px; color: #7a6f63; text-transform: uppercase; letter-spacing: 0.06em; }
    .val { font-size: 14px; font-weight: 600; margin-top: 3px; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 13px; }
    th, td { padding: 10px 12px; border-bottom: 1px solid #efeae2; text-align: left; }
    th { background: #faf8f4; font-size: 11px; text-transform: uppercase; color: #6b6157; }
    .right { text-align: right; }
    .total-row td { font-weight: 700; background: #faf8f4; font-size: 14px; }
    .note { margin-top: 20px; padding: 12px 14px; background: #faf8f4; border-radius: 10px; font-size: 12px; color: #5b5147; line-height: 1.6; }
    .foot { margin-top: 18px; display: flex; justify-content: space-between; font-size: 11px; color: #8a7f72; }
    @media print { body { padding: 0; } .box { border: none; } }
  </style>
</head>
<body>
  <div class="box">
    <div class="head">
      <div>
        <h1>HOTEL UNIDA GONTOR</h1>
        <p>Berbasis Wakaf, Bernuansa Islami · Bukti Reservasi &amp; Tagihan DP</p>
      </div>
      <span class="badge">${escapeHtml(item.status.replaceAll("_", " "))}</span>
    </div>
    <div class="body">
      <div class="grid">
        <div><div class="label">Kode Booking</div><div class="val">${escapeHtml(item.bookingCode)}</div></div>
        <div><div class="label">Nama Tamu</div><div class="val">${escapeHtml(item.user?.name || "-")}</div></div>
        <div><div class="label">Tipe Kamar &amp; Unit</div><div class="val">${escapeHtml(item.room.roomType.name)} · Kamar ${escapeHtml(item.room.roomNumber)}</div></div>
        <div><div class="label">Jumlah Tamu / Durasi</div><div class="val">${item.guestCount} tamu · ${nights} malam</div></div>
        <div><div class="label">Check-in</div><div class="val">${escapeHtml(date(item.checkIn))} (14.00 WIB)</div></div>
        <div><div class="label">Check-out</div><div class="val">${escapeHtml(date(item.checkOut))} (12.00 WIB)</div></div>
      </div>

      <table>
        <thead>
          <tr>
            <th>Rincian Transaksi</th>
            <th>Status / Metode</th>
            <th class="right">Nominal</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Biaya Kamar (${escapeHtml(item.room.roomType.name)} × ${nights} malam)</td>
            <td>Tagihan Reservasi</td>
            <td class="right">${escapeHtml(money(item.totalPrice))}</td>
          </tr>
          <tr>
            <td>Uang Muka (DP) Reservasi</td>
            <td>${escapeHtml(dp?.status ?? "BELUM DIBAYAR")}${dp?.method ? ` · ${escapeHtml(dp.method)}` : ""}</td>
            <td class="right">${escapeHtml(money(item.dpAmount))}</td>
          </tr>
          ${
            settlement
              ? `<tr><td>Pelunasan</td><td>${escapeHtml(settlement.status)}${settlement.method ? ` · ${escapeHtml(settlement.method)}` : ""}</td><td class="right">${escapeHtml(money(settlement.amount))}</td></tr>`
              : ""
          }
          <tr>
            <td>Total Pembayaran Terverifikasi</td>
            <td>Diterima Hotel</td>
            <td class="right">${escapeHtml(money(verifiedTotal))}</td>
          </tr>
          <tr class="total-row">
            <td colspan="2">Sisa Tagihan</td>
            <td class="right">${escapeHtml(money(remaining))}</td>
          </tr>
        </tbody>
      </table>

      <div class="note">
        Tunjukkan bukti reservasi ini kepada staf resepsionis saat proses check-in di Hotel UNIDA Gontor.
        Pembayaran DP diverifikasi secara manual oleh admin hotel.
      </div>

      <div class="foot">
        <span>Kampus Universitas Darussalam Gontor, Siman, Ponorogo</span>
        <span>Dicetak: ${escapeHtml(printedAt)} WIB</span>
      </div>
    </div>
  </div>
  <script>window.onload = function () { window.print(); };</script>
</body>
</html>`;

  const w = window.open("", "_blank", "width=840,height=720");
  if (!w) return;
  w.document.open();
  w.document.write(html);
  w.document.close();
}

async function fetchReservation(
  id: string
): Promise<Reservation> {
  const response = await fetch(
    `/api/reservations/${id}`,
    { cache: "no-store" }
  );

  const result = await response.json();

  if (!response.ok) {
    throw new Error(
      result.message || "Tidak dapat mengambil reservasi."
    );
  }

  return result.reservation as Reservation;
}

export default function ReservationDetailPage() {
  const params = useParams();

  const id =
    typeof params.id === "string" ? params.id : "";

  const [result, setResult] =
    useState<ReservationResult | null>(null);

  const [method, setMethod] =
    useState<"TRANSFER" | "QRIS">("TRANSFER");

  const [proof, setProof] = useState("");
  const [compressing, setCompressing] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loading = Boolean(id) && result?.id !== id;

  const item =
    result?.id === id ? result.reservation : null;

  const loadError =
    !id
      ? "ID reservasi tidak valid."
      : result?.id === id
        ? result.error
        : "";

  useEffect(() => {
    if (!id) return;

    let active = true;

    fetchReservation(id)
      .then((reservation) => {
        if (active) {
          setResult({
            id,
            reservation,
            error: "",
          });
        }
      })
      .catch((reason: unknown) => {
        if (active) {
          setResult({
            id,
            reservation: null,
            error:
              reason instanceof Error
                ? reason.message
                : "Tidak dapat mengambil reservasi.",
          });
        }
      });

    return () => {
      active = false;
    };
  }, [id]);

  async function chooseProof(
    event: ChangeEvent<HTMLInputElement>
  ) {
    const file = event.target.files?.[0];
    event.target.value = "";

    setProof("");
    setMessage("");
    setError("");

    if (!file) return;

    setCompressing(true);
    try {
      const compressedDataUrl =
        await prepareProofImageDataUrl(file);
      setProof(compressedDataUrl);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Gagal membaca gambar."
      );
    } finally {
      setCompressing(false);
    }
  }

  async function sendProof() {
    if (!item || !proof || sending) return;

    setSending(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch(
        `/api/reservations/${item.id}/payment-proof`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            method,
            proofImage: proof,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.message || "Gagal mengirim bukti pembayaran."
        );
      }

      setProof("");
      setMessage(data.message);

      const updated = await fetchReservation(item.id);

      setResult({
        id: item.id,
        reservation: updated,
        error: "",
      });
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Gagal mengirim bukti pembayaran."
      );
    } finally {
      setSending(false);
    }
  }

  const dp = item?.payments.find(
    (payment) => payment.type === "DP"
  );

  const canUpload =
    item?.status === "PENDING_DP" &&
    (dp?.status === "UNPAID" ||
      dp?.status === "REJECTED");

  // Hitung mundur batas pembayaran DP
  const [now, setNow] = useState(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!item?.dpDeadline || item.status !== "PENDING_DP") return;
    const first = window.setTimeout(() => setNow(Date.now()), 0);
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [item?.dpDeadline, item?.status]);

  const remainingMs =
    item?.dpDeadline && now > 0
      ? new Date(item.dpDeadline).getTime() - now
      : null;

  function formatCountdown(ms: number) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = String(Math.floor(total / 3600)).padStart(2, "0");
    const m = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
    const s = String(total % 60).padStart(2, "0");
    return `${h}:${m}:${s}`;
  }

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {}
  }

  const nights = item
    ? Math.max(
        1,
        Math.round(
          (new Date(item.checkOut).getTime() -
            new Date(item.checkIn).getTime()) /
            86_400_000
        )
      )
    : 0;

  const pricePerNight = item ? Math.round(item.totalPrice / nights) : 0;
  const remainingBill = item ? Math.max(0, item.totalPrice - item.dpAmount) : 0;

  const STATUS_META: Record<string, { label: string; cls: string }> = {
    PENDING_DP: { label: "Menunggu Pembayaran DP", cls: "bg-amber-100 text-amber-900" },
    WAITING_DP_VERIFICATION: { label: "Menunggu Verifikasi", cls: "bg-sky-100 text-sky-900" },
    CONFIRMED: { label: "Terkonfirmasi", cls: "bg-emerald-100 text-emerald-800" },
    CHECKED_IN: { label: "Sedang Menginap", cls: "bg-[#382d22] text-white" },
    CHECKED_OUT: { label: "Selesai", cls: "bg-neutral-200 text-neutral-700" },
    CANCELLED: { label: item?.isExpired ? "Kedaluwarsa" : "Dibatalkan", cls: "bg-red-100 text-red-700" },
  };
  const statusMeta = item
    ? STATUS_META[item.status] ?? { label: item.status.replaceAll("_", " "), cls: "bg-neutral-100 text-neutral-700" }
    : null;

  const STEPS = ["Pesanan dibuat", "Bayar DP", "Verifikasi", "Terkonfirmasi", "Check-in"];
  const stepIndex: Record<string, number> = {
    PENDING_DP: 1,
    WAITING_DP_VERIFICATION: 2,
    CONFIRMED: 3,
    CHECKED_IN: 4,
    CHECKED_OUT: 5,
  };
  const currentStep = item ? stepIndex[item.status] ?? -1 : -1;

  const roomImages: Record<string, string> = {
    "Sharing Room": "/rooms/hostel_room.png",
    "Classic Family": "/rooms/classic_family.png",
    "Twin Deluxe": "/rooms/twin_deluxe.png",
    "Superior Family": "/rooms/superior_family.png",
    "Triple Deluxe": "/rooms/triple_deluxe.png",
    VIP: "/rooms/vip.png",
    VVIP: "/rooms/vvip.png",
  };

  const shortDay = (value: string) =>
    new Intl.DateTimeFormat("id-ID", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(value));

  return (
    <main className="min-h-screen bg-[#f5f3ef] px-4 pb-20 pt-24 text-neutral-900 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <Link
          href="/my-reservation"
          className="inline-flex items-center gap-1 text-sm font-medium text-neutral-600 hover:text-[#382d22]"
        >
          ← Pesanan Saya
        </Link>

        {loading && (
          <div className="mt-6 space-y-4">
            <div className="h-24 animate-pulse rounded-2xl bg-white" />
            <div className="h-64 animate-pulse rounded-2xl bg-white" />
          </div>
        )}

        {(loadError || error) && (
          <div role="alert" className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {loadError || error}
          </div>
        )}

        {message && (
          <div role="status" className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
            {message}
          </div>
        )}

        {item && statusMeta && (
          <>
            {/* HEADER PESANAN */}
            <header className="mt-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Detail Pesanan</h1>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-neutral-500">
                  <span>Kode Booking</span>
                  <button
                    type="button"
                    onClick={() => void copyCode(item.bookingCode)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-white px-2 py-0.5 font-mono text-sm font-semibold text-neutral-900 ring-1 ring-neutral-200 hover:ring-[#382d22]"
                    title="Salin kode booking"
                  >
                    {item.bookingCode}
                    <span className="text-xs font-sans font-medium text-[#8a6d4b]">
                      {copied ? "✓ Tersalin" : "Salin"}
                    </span>
                  </button>
                </div>
              </div>
              <span className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${statusMeta.cls}`}>
                {statusMeta.label}
              </span>
            </header>

            {/* BANNER HITUNG MUNDUR */}
            {item.status === "PENDING_DP" && remainingMs !== null && (
              <div
                className={`mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-4 ${
                  remainingMs > 0 ? "bg-[#382d22] text-white" : "bg-red-600 text-white"
                }`}
              >
                <div>
                  <p className="text-sm font-semibold">
                    {remainingMs > 0 ? "Selesaikan pembayaran DP sebelum waktu habis" : "Batas waktu pembayaran DP telah habis"}
                  </p>
                  <p className="mt-0.5 text-xs text-white/75">
                    {remainingMs > 0
                      ? "Kamar ditahan sementara untuk Anda. Setelah batas waktu, pesanan otomatis dibatalkan."
                      : "Muat ulang halaman untuk melihat status terbaru pesanan Anda."}
                  </p>
                </div>
                <span className="rounded-xl bg-white/15 px-4 py-2 font-mono text-2xl font-bold tabular-nums tracking-wider">
                  {formatCountdown(remainingMs)}
                </span>
              </div>
            )}

            {/* STEPPER STATUS */}
            {currentStep >= 0 ? (
              <ol className="mt-5 grid grid-cols-5 gap-1 rounded-2xl bg-white p-4 sm:p-5">
                {STEPS.map((label, i) => {
                  const done = i < currentStep;
                  const active = i === currentStep;
                  return (
                    <li key={label} className="relative flex flex-col items-center text-center">
                      {i > 0 && (
                        <span
                          className={`absolute right-1/2 top-3.5 h-0.5 w-full -translate-y-1/2 ${
                            i <= currentStep ? "bg-[#382d22]" : "bg-neutral-200"
                          }`}
                        />
                      )}
                      <span
                        className={`relative z-10 flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                          done
                            ? "bg-[#382d22] text-white"
                            : active
                              ? "bg-white text-[#382d22] ring-2 ring-[#382d22]"
                              : "bg-neutral-100 text-neutral-400"
                        }`}
                      >
                        {done ? "✓" : i + 1}
                      </span>
                      <span
                        className={`mt-2 text-[11px] leading-tight sm:text-xs ${
                          active ? "font-semibold text-neutral-900" : done ? "text-neutral-700" : "text-neutral-400"
                        }`}
                      >
                        {label}
                      </span>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <div className="mt-5 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                {item.isExpired
                  ? "Pesanan dibatalkan otomatis karena DP tidak dibayar sebelum batas waktu."
                  : "Pesanan ini telah dibatalkan."}
              </div>
            )}

            <div className="mt-6 grid items-start gap-6 lg:grid-cols-[1fr_360px]">
              {/* ================= KOLOM KIRI ================= */}
              <div className="space-y-5">
                {/* KARTU HOTEL & KAMAR */}
                <section className="overflow-hidden rounded-2xl bg-white">
                  <div className="flex flex-col sm:flex-row">
                    <img
                      src={roomImages[item.room.roomType.name] ?? "/IMG_0334.JPG"}
                      alt={item.room.roomType.name}
                      className="h-44 w-full object-cover sm:h-auto sm:w-52"
                    />
                    <div className="flex-1 p-5">
                      <p className="text-xs font-semibold uppercase tracking-wider text-[#8a6d4b]">Hotel UNIDA Gontor</p>
                      <h2 className="mt-1 text-lg font-bold">{item.room.roomType.name}</h2>
                      <p className="mt-0.5 text-sm text-neutral-500">
                        Kamar No. {item.room.roomNumber} · {item.guestCount} tamu
                      </p>
                      <p className="mt-2 text-xs text-neutral-400">
                        Kampus Universitas Darussalam Gontor, Siman, Ponorogo
                      </p>
                    </div>
                  </div>

                  {/* TIMELINE CHECK-IN / CHECK-OUT */}
                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 border-t border-neutral-100 px-5 py-4">
                    <div>
                      <p className="text-xs text-neutral-500">Check-in</p>
                      <p className="mt-0.5 font-semibold">{shortDay(item.checkIn)}</p>
                      <p className="text-xs text-neutral-500">Mulai 14.00 WIB</p>
                    </div>
                    <div className="flex flex-col items-center">
                      <span className="rounded-full bg-[#f5f0e8] px-3 py-1 text-xs font-semibold text-[#5b4636]">
                        {nights} malam
                      </span>
                      <span className="mt-1 h-px w-16 bg-neutral-200" />
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-neutral-500">Check-out</p>
                      <p className="mt-0.5 font-semibold">{shortDay(item.checkOut)}</p>
                      <p className="text-xs text-neutral-500">Sebelum 12.00 WIB</p>
                    </div>
                  </div>
                </section>

                {/* DATA PEMESAN */}
                {item.user && (
                  <section className="rounded-2xl bg-white p-5">
                    <h3 className="font-semibold">Data Pemesan</h3>
                    <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
                      <div>
                        <dt className="text-xs text-neutral-500">Nama</dt>
                        <dd className="mt-0.5 font-medium">{item.user.name}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-neutral-500">Email</dt>
                        <dd className="mt-0.5 break-all font-medium">{item.user.email}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-neutral-500">No. HP</dt>
                        <dd className="mt-0.5 font-medium">{item.user.phone || "-"}</dd>
                      </div>
                    </dl>
                  </section>
                )}

                {/* STATUS INFO */}
                {item.status === "WAITING_DP_VERIFICATION" && (
                  <div className="flex gap-3 rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900">
                    <span className="text-lg">⏳</span>
                    <div>
                      <p className="font-semibold">Bukti DP sedang diverifikasi</p>
                      <p className="mt-0.5 text-sky-800">Admin hotel akan memeriksa bukti pembayaran Anda. Status akan berubah otomatis setelah diverifikasi.</p>
                    </div>
                  </div>
                )}

                {item.status === "CONFIRMED" && (
                  <div className="flex gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                    <span className="text-lg">✅</span>
                    <div>
                      <p className="font-semibold">Pesanan terkonfirmasi</p>
                      <p className="mt-0.5 text-emerald-800">Tunjukkan bukti reservasi kepada resepsionis saat check-in. Sisa tagihan dibayar di hotel.</p>
                    </div>
                  </div>
                )}

                {/* FORM PEMBAYARAN DP */}
                {canUpload && (
                  <section className="rounded-2xl bg-white p-5">
                    <h3 className="font-semibold">Pembayaran DP</h3>
                    <p className="mt-1 text-sm text-neutral-500">
                      Bayar DP sesuai instruksi resmi Hotel UNIDA Gontor, lalu unggah bukti transaksinya.
                    </p>

                    {dp?.status === "REJECTED" && (
                      <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                        <strong>Bukti sebelumnya ditolak.</strong> {dp.notes || "Silakan kirim bukti yang benar."}
                      </div>
                    )}

                    {/* PILIH METODE */}
                    <p className="mt-5 text-sm font-medium">Pilih metode pembayaran</p>
                    <div className="mt-2 grid grid-cols-2 gap-3">
                      {(
                        [
                          { key: "TRANSFER", title: "Transfer Bank", desc: "Transfer ke rekening hotel" },
                          { key: "QRIS", title: "QRIS", desc: "Scan dari e-wallet / m-banking" },
                        ] as const
                      ).map((opt) => {
                        const active = method === opt.key;
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => setMethod(opt.key)}
                            className={`rounded-xl border-2 p-3.5 text-left transition ${
                              active ? "border-[#382d22] bg-[#faf7f2]" : "border-neutral-200 hover:border-neutral-300"
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-sm font-semibold">{opt.title}</span>
                              <span
                                className={`flex h-4 w-4 items-center justify-center rounded-full border-2 ${
                                  active ? "border-[#382d22]" : "border-neutral-300"
                                }`}
                              >
                                {active && <span className="h-2 w-2 rounded-full bg-[#382d22]" />}
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-neutral-500">{opt.desc}</p>
                          </button>
                        );
                      })}
                    </div>

                    {/* UNGGAH BUKTI */}
                    <p className="mt-5 text-sm font-medium">Unggah bukti pembayaran</p>
                    {!proof ? (
                      <div className="mt-2 rounded-xl border-2 border-dashed border-neutral-300 bg-neutral-50 p-5 text-center">
                        <p className="text-sm text-neutral-600">Foto struk / screenshot bukti transfer</p>
                        <p className="mt-0.5 text-xs text-neutral-400">Format gambar (JPG/PNG), otomatis dikompres</p>
                        <div className="mt-4 flex flex-col justify-center gap-2 sm:flex-row">
                          <label className="cursor-pointer rounded-lg bg-[#382d22] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#4c3e30]">
                            Ambil Foto
                            <input type="file" accept="image/*" capture="environment" onChange={(e) => void chooseProof(e)} className="hidden" />
                          </label>
                          <label className="cursor-pointer rounded-lg border border-neutral-300 bg-white px-4 py-2.5 text-sm font-semibold text-neutral-800 hover:bg-neutral-100">
                            Pilih dari Galeri
                            <input id="proof" type="file" accept="image/*" onChange={(e) => void chooseProof(e)} className="hidden" />
                          </label>
                        </div>
                        {compressing && <p className="mt-3 text-xs text-neutral-500">Memproses foto...</p>}
                      </div>
                    ) : (
                      <div className="mt-2 flex items-center gap-4 rounded-xl border border-neutral-200 p-3">
                        <img src={proof} alt="Preview bukti pembayaran" className="h-20 w-20 rounded-lg object-cover" />
                        <div className="flex-1">
                          <p className="text-sm font-semibold text-emerald-700">✓ Bukti siap dikirim</p>
                          <button type="button" onClick={() => setProof("")} className="mt-1 text-xs font-medium text-red-600 hover:underline">
                            Ganti foto
                          </button>
                        </div>
                      </div>
                    )}
                  </section>
                )}
              </div>

              {/* ================= KOLOM KANAN (STICKY) ================= */}
              <aside className="space-y-4 lg:sticky lg:top-24">
                <section className="rounded-2xl bg-white p-5">
                  <h3 className="font-semibold">Rincian Harga</h3>
                  <div className="mt-4 space-y-2.5 text-sm">
                    <div className="flex justify-between text-neutral-600">
                      <span>{item.room.roomType.name} × {nights} malam</span>
                      <span className="tabular-nums">{money(item.totalPrice)}</span>
                    </div>
                    <p className="text-xs text-neutral-400">{money(pricePerNight)} / malam</p>
                    <div className="flex justify-between border-t border-dashed border-neutral-200 pt-2.5 font-semibold">
                      <span>Total</span>
                      <span className="tabular-nums">{money(item.totalPrice)}</span>
                    </div>
                  </div>

                  <div className="mt-4 rounded-xl bg-[#faf7f2] p-3.5 text-sm">
                    <div className="flex justify-between">
                      <span className="text-neutral-600">DP dibayar online</span>
                      <span className="font-bold tabular-nums text-[#382d22]">{money(item.dpAmount)}</span>
                    </div>
                    <div className="mt-1.5 flex justify-between text-xs text-neutral-500">
                      <span>Status DP</span>
                      <span className="font-semibold">{dp?.status ?? "BELUM DICATAT"}</span>
                    </div>
                    <div className="mt-2.5 flex justify-between border-t border-[#ece4d8] pt-2.5">
                      <span className="text-neutral-600">Sisa bayar di hotel</span>
                      <span className="font-semibold tabular-nums">{money(remainingBill)}</span>
                    </div>
                  </div>

                  {canUpload && (
                    <button
                      type="button"
                      disabled={!proof || sending || compressing}
                      onClick={sendProof}
                      className="mt-4 w-full rounded-xl bg-[#382d22] py-3 text-sm font-bold text-white transition hover:bg-[#4c3e30] disabled:cursor-not-allowed disabled:bg-neutral-300"
                    >
                      {sending ? "Mengirim..." : proof ? `Kirim Bukti DP ${money(item.dpAmount)}` : "Unggah bukti dulu"}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => printBookingReceipt(item)}
                    className="mt-2.5 w-full rounded-xl border border-neutral-300 py-2.5 text-sm font-semibold text-neutral-800 transition hover:bg-neutral-50"
                  >
                    Cetak Bukti Reservasi
                  </button>
                </section>

                <section className="rounded-2xl bg-white p-5 text-sm">
                  <h3 className="font-semibold">Butuh bantuan?</h3>
                  <p className="mt-1 text-neutral-500">Hubungi resepsionis Hotel UNIDA Gontor dengan menyebutkan kode booking Anda.</p>
                  <Link href="/contact" className="mt-3 inline-block font-semibold text-[#8a6d4b] hover:underline">
                    Lihat kontak hotel →
                  </Link>
                </section>
              </aside>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
