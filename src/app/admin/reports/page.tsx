"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import {
  DEFAULT_STAFF_LIST,
  calcCheckInChargePct,
  calcCheckOutChargePct,
  getStaffColor,
} from "../../../../lib/staff";
import {
  buildDefaultInvoiceNumber,
  buildRoomLineItemsFromReservation,
  downloadInvoiceFile,
  formatInvoiceCurrency,
  formatInvoiceDateDisplay,
  renderYptdInvoiceHtml,
  terbilangIndonesia,
  type InvoiceLineItem,
} from "../../../../lib/invoice-yptd";

type DateRange = {
  start: string;
  end: string;
};

type ReportReservation = {
  id: string;
  bookingCode: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  guestCount: number;
  totalPrice: number;
  dpAmount: number;
  status: string;
  dpStatus: string;
  verifiedAmount: number;
  pic?: string;
  guestCategory?: string;
  rateType?: string;
  rateLabel?: string;
  staffName?: string;
  checkOutStaff?: string;
  checkInHour?: number | null;
  checkOutHour?: number | null;
  applyCharge?: boolean;
  cleanNote?: string;
  user: {
    name: string;
    email: string;
    phone?: string | null;
  };
  room: {
    roomNumber: string;
    roomType: {
      name: string;
      basePrice?: number;
    };
  };
};

type ReportPayment = {
  id: string;
  type: string;
  amount: number;
  method: string | null;
  verifiedAt: string | null;
  reservation: {
    bookingCode: string;
    user: {
      name: string;
    };
    room: {
      roomNumber: string;
    };
  };
};

type Report = {
  period: DateRange;
  summary: {
    reservations: number;
    verifiedTransactions: number;
    income: number;
    dpIncome: number;
    settlementIncome: number;
  };
  reservationStatuses: Array<{
    status: string;
    count: number;
  }>;
  paymentMethods: Array<{
    method: string;
    amount: number;
  }>;
  reservations: ReportReservation[];
  payments: ReportPayment[];
  displayedReservations: number;
  totalReservations: number;
  displayedPayments: number;
  totalPayments: number;
};

type SavedInvoice = {
  id: string;
  seqNumber: number;
  invoiceNumber: string;
  invoiceDate: string;
  recipientTo: string;
  recipientOf: string;
  staffSigner: string;
  totalAmount: number;
  reservationIds: string[];
  roomNumbers: string[];
  items: InvoiceLineItem[];
  createdAt: string;
  updatedAt: string;
};

type ReportTab = "INVOICES" | "RESERVATIONS" | "PAYMENTS";

const rupiah = (amount: number) =>
  "Rp " + new Intl.NumberFormat("id-ID").format(Math.round(amount));

function todayWIB() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(new Date());
  const value = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

function monthRangeOf(ym: string): DateRange {
  const [y, m] = ym.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    start: `${ym}-01`,
    end: `${ym}-${String(lastDay).padStart(2, "0")}`,
  };
}

function shiftMonth(ym: string, delta: number) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function monthLabel(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  return new Intl.DateTimeFormat("id-ID", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

function formatStay(date: string) {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(date));
}

function formatVerified(date: string | null) {
  if (!date) return "–";
  return (
    new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(date)) + " WIB"
  );
}

const statusNames: Record<string, { label: string; cls: string }> = {
  PENDING_DP: { label: "Menunggu DP", cls: "bg-amber-50 text-amber-800" },
  WAITING_DP_VERIFICATION: { label: "Cek DP", cls: "bg-blue-50 text-blue-700" },
  CONFIRMED: { label: "Booking", cls: "bg-emerald-50 text-emerald-700" },
  CHECKED_IN: { label: "Menginap", cls: "bg-[#382d22] text-white" },
  CHECKED_OUT: { label: "Selesai", cls: "bg-stone-100 text-stone-700" },
  CANCELLED: { label: "Batal", cls: "bg-stone-100 text-stone-500" },
  EXPIRED_DP: { label: "Kedaluwarsa", cls: "bg-red-50 text-red-700" },
};

const paymentNames: Record<string, string> = {
  CASH: "Tunai",
  TRANSFER: "Transfer bank",
  QRIS: "QRIS",
  DP: "DP",
  SETTLEMENT: "Pelunasan",
  UNPAID: "Belum dibayar",
  PENDING: "Menunggu verifikasi",
  VERIFIED: "Terverifikasi",
  REJECTED: "Ditolak",
};

function paymentLabel(status: string | null) {
  if (!status) return "–";
  return paymentNames[status] ?? status.replaceAll("_", " ");
}

function exportLink(period: DateRange, format: string) {
  const query = new URLSearchParams({
    ...period,
    format,
  });
  return `/api/admin/reports?${query.toString()}`;
}

function StaffBadge({ name }: { name?: string }) {
  if (!name || name === "-") return <span className="text-[#b3a99c]">—</span>;
  const c = getStaffColor(name);
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium ${c.text}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${c.dot}`} />
      {name}
    </span>
  );
}

function ReportsContent() {
  const searchParams = useSearchParams();
  const currentMonth = todayWIB().slice(0, 7);
  const [month, setMonth] = useState(currentMonth);
  const [customMode, setCustomMode] = useState(false);
  const [form, setForm] = useState<DateRange>(() => monthRangeOf(currentMonth));
  const [range, setRange] = useState<DateRange>(() => monthRangeOf(currentMonth));
  const [tab, setTab] = useState<ReportTab>(() => {
    const paramTab = searchParams.get("tab")?.toUpperCase();
    return paramTab === "RESERVATIONS" || paramTab === "PAYMENTS"
      ? paramTab
      : "INVOICES";
  });
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // State Arsip & Pembuat Invoice YPTD
  const [invoices, setInvoices] = useState<SavedInvoice[]>([]);
  const [nextSeq, setNextSeq] = useState(420);
  const [invModalOpen, setInvModalOpen] = useState(false);
  const [editingInvId, setEditingInvId] = useState<string | null>(null);
  const [invBusy, setInvBusy] = useState(false);
  const [invSearch, setInvSearch] = useState("");

  const [invNum, setInvNum] = useState("");
  const [invDate, setInvDate] = useState(todayWIB());
  const [invTo, setInvTo] = useState("");
  const [invOf, setInvOf] = useState("UNIDA Gontor");
  const [invStaff, setInvStaff] = useState<string>(DEFAULT_STAFF_LIST[0]);
  const [invSelectedResIds, setInvSelectedResIds] = useState<string[]>([]);
  const [invItems, setInvItems] = useState<InvoiceLineItem[]>([]);

  const loadInvoices = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/invoices", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.invoices)) setInvoices(data.invoices);
      if (data.nextSeq) setNextSeq(Number(data.nextSeq));
    } catch {}
  }, []);

  useEffect(() => {
    // Dijalankan setelah render (bukan sinkron di dalam effect)
    const t = window.setTimeout(() => void loadInvoices(), 0);
    return () => window.clearTimeout(t);
  }, [loadInvoices]);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({
      start: range.start,
      end: range.end,
    });

    async function load() {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(`/api/admin/reports?${query.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.message ?? "Laporan gagal dimuat.");
        }
        if (!controller.signal.aborted) {
          setReport(data as Report);
        }
      } catch (cause) {
        if (!controller.signal.aborted) {
          setReport(null);
          setError(cause instanceof Error ? cause.message : "Laporan gagal dimuat.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void load();
    return () => controller.abort();
  }, [range.start, range.end]);

  function selectMonth(nextMonth: string) {
    setMonth(nextMonth);
    setCustomMode(false);
    const nextRange = monthRangeOf(nextMonth);
    setForm(nextRange);
    setRange(nextRange);
  }

  function applyCustomPeriod(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form.start || !form.end || form.start > form.end) {
      setError("Tanggal awal tidak boleh melebihi tanggal akhir.");
      return;
    }
    setError("");
    setRange({ ...form });
  }

  // -------------------------------------------------------------------
  // HANDLER INVOICE YPTD
  // -------------------------------------------------------------------

  function openNewInvoice(initialRes?: ReportReservation) {
    const dStr = todayWIB();
    setEditingInvId(null);
    setInvDate(dStr);
    setInvNum(buildDefaultInvoiceNumber(nextSeq, dStr));

    if (initialRes) {
      setInvTo(
        initialRes.pic && initialRes.pic !== "REGULER"
          ? initialRes.pic
          : initialRes.user.name
      );
      setInvOf(
        initialRes.guestCategory === "Tamu Dalam" ||
          (initialRes.pic && initialRes.pic !== "REGULER")
          ? "UNIDA Gontor"
          : "-"
      );
      setInvStaff(
        initialRes.checkOutStaff ||
          initialRes.staffName ||
          DEFAULT_STAFF_LIST[0]
      );
      setInvSelectedResIds([initialRes.id]);
      const fallbackUnit =
        initialRes.nights > 0
          ? Math.round(initialRes.totalPrice / initialRes.nights)
          : initialRes.totalPrice;
      setInvItems([
        {
          id: `room-${initialRes.id}`,
          description: `${initialRes.room.roomType.name} (${initialRes.room.roomNumber}) - ${initialRes.rateLabel || "Reguler Rate"}`,
          unit: "Night",
          qty: Math.max(1, initialRes.nights),
          unitPrice: fallbackUnit,
          sourceReservationId: initialRes.id,
        },
      ]);
    } else {
      setInvTo("");
      setInvOf("UNIDA Gontor");
      setInvStaff(DEFAULT_STAFF_LIST[0]);
      setInvSelectedResIds([]);
      setInvItems([
        {
          id: `manual-${Date.now()}`,
          description: "",
          unit: "Night",
          qty: 1,
          unitPrice: 0,
        },
      ]);
    }
    setInvModalOpen(true);
  }

  function openEditInvoice(inv: SavedInvoice) {
    setEditingInvId(inv.id);
    setInvNum(inv.invoiceNumber);
    setInvDate(inv.invoiceDate);
    setInvTo(inv.recipientTo);
    setInvOf(inv.recipientOf);
    setInvStaff(inv.staffSigner);
    setInvSelectedResIds(inv.reservationIds ?? []);
    setInvItems(inv.items);
    setInvModalOpen(true);
  }

  function toggleResInInvoice(r: ReportReservation) {
    const exists = invSelectedResIds.includes(r.id);
    if (exists) {
      setInvSelectedResIds((prev) => prev.filter((id) => id !== r.id));
      setInvItems((prev) => prev.filter((it) => it.sourceReservationId !== r.id));
    } else {
      const unitPrice =
        r.nights > 0 ? Math.round(r.totalPrice / r.nights) : r.totalPrice;
      const newItem: InvoiceLineItem = {
        id: `room-${r.id}`,
        description: `${r.room.roomType.name} (${r.room.roomNumber}) - ${r.rateLabel || "Reguler Rate"}`,
        unit: "Night",
        qty: Math.max(1, r.nights),
        unitPrice,
        sourceReservationId: r.id,
      };
      setInvSelectedResIds((prev) => [...prev, r.id]);
      setInvItems((prev) => [
        ...prev.filter((it) => it.description.trim() || it.unitPrice > 0),
        newItem,
      ]);
    }
  }

  function addManualRow() {
    setInvItems((prev) => [
      ...prev,
      {
        id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        description: "",
        unit: "day",
        qty: 1,
        unitPrice: 0,
      },
    ]);
  }

  function updateRow(
    id: string,
    patch: Partial<Pick<InvoiceLineItem, "description" | "unit" | "qty" | "unitPrice">>
  ) {
    setInvItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, ...patch } : it))
    );
  }

  function removeRow(id: string) {
    setInvItems((prev) => prev.filter((it) => it.id !== id));
  }

  async function saveAndExecuteInvoice(action: "SAVE_ONLY" | "PRINT" | "DOWNLOAD") {
    const validItems = invItems.filter(
      (it) => it.description.trim() || it.unitPrice > 0
    );
    if (validItems.length === 0) return;

    setInvBusy(true);
    try {
      const docData = {
        invoiceNumber: invNum.trim() || buildDefaultInvoiceNumber(nextSeq, invDate),
        invoiceDate: invDate,
        recipientTo: invTo.trim() || "-",
        recipientOf: invOf.trim() || "-",
        staffSigner: invStaff.trim() || "Angga",
        items: validItems,
      };

      const selectedRooms = (report?.reservations ?? [])
        .filter((r) => invSelectedResIds.includes(r.id))
        .map((r) => r.room.roomNumber);

      const res = await fetch("/api/admin/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingInvId,
          ...docData,
          reservationIds: invSelectedResIds,
          roomNumbers: selectedRooms,
        }),
      });

      if (res.ok) {
        await loadInvoices();
      }

      if (action === "DOWNLOAD") {
        downloadInvoiceFile(docData);
      } else if (action === "PRINT") {
        const baseUrl =
          typeof window !== "undefined" ? window.location.origin : "";
        const html = renderYptdInvoiceHtml(docData, {
          autoPrint: true,
          baseUrl,
        });
        const w = window.open("", "_blank", "width=880,height=920");
        if (w) {
          w.document.open();
          w.document.write(html);
          w.document.close();
        }
      }

      setInvModalOpen(false);
      setTab("INVOICES");
    } finally {
      setInvBusy(false);
    }
  }

  function printSavedInvoice(inv: SavedInvoice) {
    const baseUrl = typeof window !== "undefined" ? window.location.origin : "";
    const html = renderYptdInvoiceHtml(
      {
        invoiceNumber: inv.invoiceNumber,
        invoiceDate: inv.invoiceDate,
        recipientTo: inv.recipientTo,
        recipientOf: inv.recipientOf,
        staffSigner: inv.staffSigner,
        items: inv.items,
      },
      { autoPrint: true, baseUrl }
    );
    const w = window.open("", "_blank", "width=880,height=920");
    if (w) {
      w.document.open();
      w.document.write(html);
      w.document.close();
    }
  }

  function downloadSavedInvoice(inv: SavedInvoice) {
    downloadInvoiceFile({
      invoiceNumber: inv.invoiceNumber,
      invoiceDate: inv.invoiceDate,
      recipientTo: inv.recipientTo,
      recipientOf: inv.recipientOf,
      staffSigner: inv.staffSigner,
      items: inv.items,
    });
  }

  async function deleteSavedInvoice(inv: SavedInvoice) {
    if (!window.confirm(`Hapus arsip invoice ${inv.invoiceNumber}?`)) return;
    await fetch(`/api/admin/invoices?id=${encodeURIComponent(inv.id)}`, {
      method: "DELETE",
    });
    await loadInvoices();
  }

  const period = report?.period ?? range;
  const filteredInvoices = invoices.filter((inv) => {
    const q = invSearch.trim().toLowerCase();
    if (!q) return true;
    return [
      inv.invoiceNumber,
      inv.recipientTo,
      inv.recipientOf,
      inv.staffSigner,
      ...inv.items.map((x) => x.description),
    ].some((v) => (v ?? "").toLowerCase().includes(q));
  });

  // Ensure buildRoomLineItemsFromReservation is referenced
  void buildRoomLineItemsFromReservation;

  const softInput =
    "w-full rounded-lg bg-[#f6f3ee] px-3 py-2 text-sm text-[#241d17] outline-none transition placeholder:text-[#a89e91] focus:bg-white focus:ring-1 focus:ring-[#382d22]/25";

  return (
    <main className="min-h-screen bg-[#f7f5f1] px-4 pb-16 pt-24 text-[#241d17] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1400px] space-y-5">
        {/* HEADER */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Laporan & Invoice</h1>
            <p className="mt-0.5 text-sm text-[#8a7f72]">
              Arsip invoice resmi YPTD, rekap buku tamu bulanan, dan laporan keuangan
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openNewInvoice()}
              className="rounded-lg bg-[#382d22] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#4b3d2f]"
            >
              + Buat Invoice YPTD
            </button>
            <a
              href={exportLink(period, "xlsx")}
              className="rounded-lg border border-[#e2dbd0] bg-white px-3.5 py-2 text-xs font-semibold text-[#241d17] hover:bg-[#f6f3ee]"
            >
              Unduh Excel (.xlsx)
            </a>
          </div>
        </header>

        {/* TOOLBAR: SUB-TABS + FILTER BULAN */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#ebe5dc] bg-white p-2">
          <div className="flex rounded-lg bg-[#f1ede6] p-0.5">
            {(
              [
                ["INVOICES", "Arsip Invoice YPTD", invoices.length],
                ["RESERVATIONS", "Buku Tamu & Reservasi", report?.totalReservations ?? 0],
                ["PAYMENTS", "Transaksi Pembayaran", report?.totalPayments ?? 0],
              ] as [ReportTab, string, number][]
            ).map(([k, l, cnt]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition ${
                  tab === k
                    ? "bg-white text-[#241d17] shadow-sm"
                    : "text-[#7a6f63] hover:text-[#241d17]"
                }`}
              >
                {l}
                <span className="rounded-full bg-[#ebe5dc] px-1.5 text-[11px] text-[#5b4f43]">
                  {cnt}
                </span>
              </button>
            ))}
          </div>

          {tab === "INVOICES" ? (
            <input
              type="search"
              value={invSearch}
              onChange={(e) => setInvSearch(e.target.value)}
              placeholder="Cari nomor invoice, Prodi/Fakultas, kamar…"
              className="ml-auto min-w-[220px] flex-1 rounded-lg bg-[#f7f5f1] px-3 py-1.5 text-sm outline-none focus:bg-white focus:ring-2 focus:ring-[#382d22]/10 sm:max-w-xs"
            />
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-lg bg-[#f7f5f1] px-1 py-0.5">
                <button
                  type="button"
                  onClick={() => selectMonth(shiftMonth(month, -1))}
                  className="rounded-md px-2 py-1 text-[#7a6f63] hover:bg-white"
                >
                  ‹
                </button>
                <label className="relative cursor-pointer rounded-md px-2.5 py-1 text-xs font-semibold capitalize hover:bg-white">
                  {monthLabel(month)}
                  <input
                    type="month"
                    value={month}
                    onChange={(e) => e.target.value && selectMonth(e.target.value)}
                    className="absolute inset-0 cursor-pointer opacity-0"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => selectMonth(shiftMonth(month, 1))}
                  className="rounded-md px-2 py-1 text-[#7a6f63] hover:bg-white"
                >
                  ›
                </button>
              </div>

              <button
                type="button"
                onClick={() => setCustomMode((v) => !v)}
                className="text-xs font-medium text-[#7a6f63] hover:text-[#241d17]"
              >
                {customMode ? "Tutup tanggal" : "Rentang tanggal…"}
              </button>
            </div>
          )}
        </div>

        {customMode && tab !== "INVOICES" && (
          <form
            onSubmit={applyCustomPeriod}
            className="flex flex-wrap items-end gap-3 rounded-xl border border-[#ebe5dc] bg-white p-4"
          >
            <label className="text-xs font-medium text-[#7a6f63]">
              Dari tanggal
              <input
                type="date"
                required
                value={form.start}
                onChange={(e) => setForm({ ...form, start: e.target.value })}
                className="mt-1 block rounded-lg border border-[#e2dbd0] px-3 py-2 text-sm text-[#241d17]"
              />
            </label>
            <label className="text-xs font-medium text-[#7a6f63]">
              Sampai tanggal
              <input
                type="date"
                required
                value={form.end}
                onChange={(e) => setForm({ ...form, end: e.target.value })}
                className="mt-1 block rounded-lg border border-[#e2dbd0] px-3 py-2 text-sm text-[#241d17]"
              />
            </label>
            <button
              type="submit"
              disabled={loading}
              className="rounded-lg bg-[#382d22] px-4 py-2 text-sm font-semibold text-white hover:bg-[#4b3d2f]"
            >
              Terapkan
            </button>
          </form>
        )}

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {error}
          </div>
        )}

        {/* =============================================================
            TAB 1: ARSIP INVOICE YPTD (TERSIMPAN DI DATABASE)
            ============================================================= */}
        {tab === "INVOICES" ? (
          <section className="overflow-hidden rounded-xl border border-[#ebe5dc] bg-white">
            <div className="flex items-center justify-between border-b border-[#efeae2] px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-[#241d17]">
                  Daftar Invoice Tersimpan ({filteredInvoices.length})
                </h2>
                <p className="text-xs text-[#8a7f72]">
                  Seluruh invoice otomatis tersimpan di database dan dapat diunduh atau dicetak ulang kapan saja
                </p>
              </div>
              <button
                type="button"
                onClick={() => openNewInvoice()}
                className="rounded-lg bg-[#f4f1ec] px-3 py-1.5 text-xs font-semibold text-[#382d22] hover:bg-[#ebe5dc]"
              >
                + Invoice Baru
              </button>
            </div>

            {filteredInvoices.length === 0 ? (
              <div className="p-14 text-center">
                <p className="text-sm font-medium text-[#4b3e32]">
                  Belum ada arsip invoice yang disimpan
                </p>
                <p className="mt-1 text-xs text-[#8a7f72]">
                  Klik tombol <strong>+ Buat Invoice YPTD</strong> di kanan atas atau buat langsung dari halaman Reservasi.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#f2eee7]">
                {filteredInvoices.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 transition hover:bg-[#faf8f4]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-[#f4f1ec] px-2.5 py-0.5 font-mono text-xs font-semibold text-[#382d22]">
                          {inv.invoiceNumber}
                        </span>
                        <span className="font-semibold text-[#241d17]">
                          To: {inv.recipientTo}
                        </span>
                        {inv.recipientOf && inv.recipientOf !== "-" && (
                          <span className="text-xs text-[#8a7f72]">
                            ({inv.recipientOf})
                          </span>
                        )}
                        <span className="text-xs text-[#a39889]">
                          · {formatInvoiceDateDisplay(inv.invoiceDate)}
                        </span>
                      </div>

                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {inv.items.map((it, idx) => (
                          <span
                            key={it.id || idx}
                            className="rounded-md bg-[#faf7f2] px-2 py-0.5 text-xs text-[#5b4f43] ring-1 ring-[#ebe5dc]"
                          >
                            {it.description} ({it.qty} {it.unit})
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-4">
                      <div className="text-right">
                        <div className="text-sm font-semibold tabular-nums text-[#241d17]">
                          {rupiah(inv.totalAmount)}
                        </div>
                        <div className="text-[11px] text-[#8a7f72]">
                          Staf: {inv.staffSigner}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => downloadSavedInvoice(inv)}
                          className="rounded-lg border border-[#e2dbd0] bg-white px-3 py-1.5 text-xs font-medium text-[#4b3e32] hover:bg-[#f6f3ee]"
                        >
                          Unduh
                        </button>
                        <button
                          type="button"
                          onClick={() => printSavedInvoice(inv)}
                          className="rounded-lg bg-[#382d22] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#4b3d2f]"
                        >
                          Cetak PDF
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditInvoice(inv)}
                          className="rounded-lg border border-[#e2dbd0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#6b6157] hover:bg-[#f6f3ee]"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteSavedInvoice(inv)}
                          className="rounded-lg px-2 py-1.5 text-xs text-[#a39889] hover:bg-red-50 hover:text-red-600"
                          title="Hapus"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : loading ? (
          <div className="rounded-xl border border-[#ebe5dc] bg-white p-12 text-center text-sm text-[#8a7f72]">
            Memuat laporan…
          </div>
        ) : !report ? null : (
          /* =============================================================
             TAB 2 & 3: BUKU TAMU & TRANSAKSI PEMBAYARAN
             ============================================================= */
          <>
            <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-xl bg-[#382d22] p-4 text-white">
                <p className="text-xs text-[#d6cabb]">Total Pemasukan Terverifikasi</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{rupiah(report.summary.income)}</p>
                <p className="mt-1.5 text-xs text-[#d6cabb]">{report.summary.verifiedTransactions} transaksi masuk</p>
              </div>
              <div className="rounded-xl border border-[#ebe5dc] bg-white p-4">
                <p className="text-xs text-[#8a7f72]">Penerimaan Pelunasan</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{rupiah(report.summary.settlementIncome)}</p>
                <p className="mt-1.5 text-xs text-[#8a7f72]">Pembayaran kamar lunas</p>
              </div>
              <div className="rounded-xl border border-[#ebe5dc] bg-white p-4">
                <p className="text-xs text-[#8a7f72]">Penerimaan DP</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{rupiah(report.summary.dpIncome)}</p>
                <p className="mt-1.5 text-xs text-[#8a7f72]">Uang muka terverifikasi</p>
              </div>
              <div className="rounded-xl border border-[#ebe5dc] bg-white p-4">
                <p className="text-xs text-[#8a7f72]">Total Reservasi</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{report.summary.reservations}</p>
                <p className="mt-1.5 text-xs text-[#8a7f72]">Berdasarkan jadwal check-in</p>
              </div>
            </section>

            <section className="overflow-hidden rounded-xl border border-[#ebe5dc] bg-white">
              {tab === "RESERVATIONS" ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1050px] text-left text-sm">
                    <thead className="border-b border-[#efeae2] bg-[#faf8f4] text-xs text-[#8a7f72]">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Tamu & PIC</th>
                        <th className="px-3 py-2.5 font-medium">Kamar & Rate</th>
                        <th className="px-3 py-2.5 font-medium">Check-in</th>
                        <th className="px-3 py-2.5 font-medium">Check-out</th>
                        <th className="px-3 py-2.5 font-medium">Status</th>
                        <th className="px-3 py-2.5 text-right font-medium">Total Tagihan</th>
                        <th className="px-4 py-2.5 text-right font-medium">Aksi Invoice</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f4f0ea]">
                      {report.reservations.map((item) => {
                        const st = statusNames[item.status] ?? { label: item.status, cls: "bg-stone-100" };
                        const inPct = item.applyCharge === false ? 0 : calcCheckInChargePct(item.checkInHour);
                        const outPct = item.applyCharge === false ? 0 : calcCheckOutChargePct(item.checkOutHour);
                        return (
                          <tr key={item.id} className="hover:bg-[#faf8f4]">
                            <td className="px-4 py-3">
                              <div className="font-medium">{item.user.name}</div>
                              <div className="text-xs text-[#8a7f72]">
                                {[
                                  item.bookingCode,
                                  item.pic && item.pic !== "REGULER" ? `PIC: ${item.pic}` : null,
                                  item.guestCategory === "Tamu Dalam" ? "Tamu Dalam" : null,
                                  item.user.phone,
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </div>
                            </td>
                            <td className="px-3 py-3">
                              <div className="font-semibold">
                                Kamar {item.room.roomNumber}{" "}
                                <span className="font-normal text-[#8a7f72]">({item.nights} mlm)</span>
                              </div>
                              <div className="text-xs text-[#8a7f72]">
                                {item.room.roomType.name} · <strong>{item.rateLabel || "Reguler Rate"}</strong>
                              </div>
                            </td>
                            <td className="px-3 py-3">
                              <div>
                                {formatStay(item.checkIn)}
                                {item.checkInHour !== null && item.checkInHour !== undefined && (
                                  <span className="ml-1 text-xs text-[#8a7f72]">
                                    {String(item.checkInHour).padStart(2, "0")}:00
                                  </span>
                                )}
                                {inPct > 0 && (
                                  <span className="ml-1 text-[11px] font-medium text-amber-700">+{inPct}%</span>
                                )}
                              </div>
                              <StaffBadge name={item.staffName} />
                            </td>
                            <td className="px-3 py-3">
                              <div>
                                {formatStay(item.checkOut)}
                                {item.checkOutHour !== null && item.checkOutHour !== undefined && (
                                  <span className="ml-1 text-xs text-[#8a7f72]">
                                    {String(item.checkOutHour).padStart(2, "0")}:00
                                  </span>
                                )}
                                {outPct > 0 && (
                                  <span className="ml-1 text-[11px] font-medium text-amber-700">+{outPct}%</span>
                                )}
                              </div>
                              <StaffBadge name={item.checkOutStaff} />
                            </td>
                            <td className="px-3 py-3">
                              <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${st.cls}`}>
                                {st.label}
                              </span>
                            </td>
                            <td className="px-3 py-3 text-right font-medium tabular-nums">
                              {rupiah(item.totalPrice)}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => openNewInvoice(item)}
                                className="rounded-lg border border-[#e2dbd0] bg-white px-2.5 py-1 text-xs font-medium text-[#382d22] hover:bg-[#f4f1ec]"
                              >
                                Buat Invoice
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                      {report.reservations.length === 0 && (
                        <tr>
                          <td colSpan={7} className="p-10 text-center text-sm text-[#8a7f72]">
                            Tidak ada reservasi pada periode ini.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[820px] text-left text-sm">
                    <thead className="border-b border-[#efeae2] bg-[#faf8f4] text-xs text-[#8a7f72]">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Waktu Verifikasi</th>
                        <th className="px-3 py-2.5 font-medium">Kode Booking</th>
                        <th className="px-3 py-2.5 font-medium">Nama Tamu</th>
                        <th className="px-3 py-2.5 font-medium">Kamar</th>
                        <th className="px-3 py-2.5 font-medium">Jenis</th>
                        <th className="px-3 py-2.5 font-medium">Metode</th>
                        <th className="px-4 py-2.5 text-right font-medium">Nominal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f4f0ea]">
                      {report.payments.map((item) => (
                        <tr key={item.id} className="hover:bg-[#faf8f4]">
                          <td className="whitespace-nowrap px-4 py-3 text-xs text-[#6b6157]">
                            {formatVerified(item.verifiedAt)}
                          </td>
                          <td className="px-3 py-3 font-medium">{item.reservation.bookingCode}</td>
                          <td className="px-3 py-3">{item.reservation.user.name}</td>
                          <td className="px-3 py-3 font-semibold">{item.reservation.room.roomNumber}</td>
                          <td className="px-3 py-3">{paymentLabel(item.type)}</td>
                          <td className="px-3 py-3">{paymentLabel(item.method)}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-semibold text-emerald-700 tabular-nums">
                            {rupiah(item.amount)}
                          </td>
                        </tr>
                      ))}
                      {report.payments.length === 0 && (
                        <tr>
                          <td colSpan={7} className="p-10 text-center text-sm text-[#8a7f72]">
                            Belum ada transaksi terverifikasi pada periode ini.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {/* =================================================================
          MODAL PEMBUAT / EDIT INVOICE YPTD (STYLE CLAUDE: CLEAN & SIMPLE)
          ================================================================= */}
      {invModalOpen && (() => {
        const invTotal = invItems.reduce(
          (sum, it) => sum + (Number(it.qty) || 0) * (Number(it.unitPrice) || 0),
          0
        );
        const candidates = report?.reservations ?? [];

        return (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
            onClick={() => !invBusy && setInvModalOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[92vh] w-full max-w-3xl flex-col rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl"
            >
              <div className="flex items-start justify-between border-b border-[#efeae2] px-6 py-4">
                <div>
                  <h2 className="text-base font-semibold text-[#241d17]">
                    {editingInvId ? "Edit Invoice YPTD" : "Buat Invoice YPTD"}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#8a7f72]">
                    Gabungkan beberapa kamar atau tambah item manual · Otomatis tersimpan ke database
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInvModalOpen(false)}
                  className="rounded-md px-2 py-1 text-lg leading-none text-[#9a8f82] hover:bg-[#f4f1ec]"
                >
                  ×
                </button>
              </div>

              <div className="flex-1 space-y-4 overflow-y-auto px-6 py-4">
                {/* 1. Tujuan & Nomor */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-[#7a6f63]">
                      To (Kepada / Prodi / Fakultas)
                    </span>
                    <input
                      value={invTo}
                      onChange={(e) => setInvTo(e.target.value)}
                      placeholder="Prodi HES / Fakultas Saintek / FK"
                      className={softInput}
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-[#7a6f63]">
                      Of (Instansi)
                    </span>
                    <input
                      value={invOf}
                      onChange={(e) => setInvOf(e.target.value)}
                      placeholder="UNIDA Gontor"
                      className={softInput}
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-[#7a6f63]">
                      Nomor Invoice
                    </span>
                    <input
                      value={invNum}
                      onChange={(e) => setInvNum(e.target.value)}
                      placeholder="420/INV/XI/YPTD-26"
                      className={softInput}
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="mb-1 block text-xs font-medium text-[#7a6f63]">
                        Tanggal
                      </span>
                      <input
                        type="date"
                        value={invDate}
                        onChange={(e) => setInvDate(e.target.value)}
                        className={softInput}
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-xs font-medium text-[#7a6f63]">
                        Penandatangan
                      </span>
                      <select
                        value={invStaff}
                        onChange={(e) => setInvStaff(e.target.value)}
                        className={softInput}
                      >
                        {DEFAULT_STAFF_LIST.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>

                {/* 2. Pilih Kamar dari Reservasi */}
                {candidates.length > 0 && (
                  <div className="rounded-xl bg-[#faf8f4] p-3.5">
                    <div className="mb-2 text-xs font-medium text-[#6b6157]">
                      Pilih kamar dari bulan aktif untuk digabung ({invSelectedResIds.length} dipilih)
                    </div>
                    <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                      {candidates.map((r) => {
                        const checked = invSelectedResIds.includes(r.id);
                        return (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => toggleResInInvoice(r)}
                            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition ${
                              checked
                                ? "bg-[#382d22] text-white"
                                : "bg-white text-[#4b3e32] ring-1 ring-[#e6dfd5] hover:bg-[#f2ede4]"
                            }`}
                          >
                            <span>{checked ? "✓" : "+"}</span>
                            <span>{r.room.roomNumber}</span>
                            <span className={checked ? "text-[#d8ccb9]" : "text-[#8a7f72]"}>
                              {r.user.name}
                              {r.pic && r.pic !== "REGULER" ? ` · ${r.pic}` : ""}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 3. Baris Item */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#6b6157]">Rincian Item</span>
                    <button
                      type="button"
                      onClick={addManualRow}
                      className="text-xs font-medium text-[#8a6d4b] hover:underline"
                    >
                      + Tambah item manual (Hall / Extra Bed)
                    </button>
                  </div>

                  <div className="divide-y divide-[#efeae2] rounded-xl border border-[#ebe5dc] bg-white">
                    {invItems.map((it, idx) => (
                      <div
                        key={it.id}
                        className="grid grid-cols-12 items-center gap-2 px-3 py-2.5 text-xs"
                      >
                        <span className="col-span-1 text-center font-medium text-[#9a8f82]">
                          {idx + 1}.
                        </span>
                        <input
                          value={it.description}
                          onChange={(e) =>
                            updateRow(it.id, { description: e.target.value })
                          }
                          placeholder="Deskripsi kamar / private hall…"
                          className="col-span-5 rounded-md bg-[#faf8f4] px-2.5 py-1.5 text-xs text-[#241d17] outline-none focus:bg-white focus:ring-1 focus:ring-[#382d22]/25"
                        />
                        <input
                          value={it.unit}
                          onChange={(e) => updateRow(it.id, { unit: e.target.value })}
                          placeholder="Night"
                          className="col-span-2 rounded-md bg-[#faf8f4] px-2 py-1.5 text-center text-xs outline-none focus:bg-white focus:ring-1 focus:ring-[#382d22]/25"
                        />
                        <input
                          type="number"
                          min={1}
                          value={it.qty}
                          onChange={(e) =>
                            updateRow(it.id, { qty: Number(e.target.value) })
                          }
                          className="col-span-1 rounded-md bg-[#faf8f4] px-1.5 py-1.5 text-center text-xs outline-none focus:bg-white focus:ring-1 focus:ring-[#382d22]/25"
                        />
                        <input
                          type="number"
                          min={0}
                          value={it.unitPrice}
                          onChange={(e) =>
                            updateRow(it.id, { unitPrice: Number(e.target.value) })
                          }
                          className="col-span-2 rounded-md bg-[#faf8f4] px-2 py-1.5 text-right text-xs tabular-nums outline-none focus:bg-white focus:ring-1 focus:ring-[#382d22]/25"
                        />
                        <div className="col-span-1 text-right">
                          <button
                            type="button"
                            onClick={() => removeRow(it.id)}
                            className="rounded px-1.5 py-0.5 text-sm text-[#a39889] hover:bg-red-50 hover:text-red-600"
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#efeae2] px-6 py-3.5">
                <div>
                  <div className="text-sm font-semibold text-[#241d17] tabular-nums">
                    Total Rp {formatInvoiceCurrency(invTotal)}
                  </div>
                  <div className="text-xs italic text-[#8a7f72]">
                    {terbilangIndonesia(invTotal)} Rupiah
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={invBusy}
                    onClick={() => void saveAndExecuteInvoice("SAVE_ONLY")}
                    className="rounded-lg border border-[#e2dbd0] bg-white px-3 py-2 text-xs font-medium text-[#4b3e32] hover:bg-[#f6f3ee]"
                  >
                    Simpan Saja
                  </button>
                  <button
                    type="button"
                    disabled={invBusy}
                    onClick={() => void saveAndExecuteInvoice("DOWNLOAD")}
                    className="rounded-lg border border-[#e2dbd0] bg-white px-3 py-2 text-xs font-medium text-[#4b3e32] hover:bg-[#f6f3ee]"
                  >
                    Simpan & Unduh
                  </button>
                  <button
                    type="button"
                    disabled={invBusy}
                    onClick={() => void saveAndExecuteInvoice("PRINT")}
                    className="rounded-lg bg-[#382d22] px-4 py-2 text-xs font-semibold text-white hover:bg-[#4b3d2f]"
                  >
                    {invBusy ? "Menyimpan…" : "Simpan & Cetak PDF"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </main>
  );
}

export default function AdminReportsPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-[#f7f5f1] px-4 pt-24 text-center text-sm text-[#8a7f72]">
          Memuat halaman laporan…
        </main>
      }
    >
      <ReportsContent />
    </Suspense>
  );
}
