"use client";

/* eslint-disable @next/next/no-img-element */

import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  DEFAULT_STAFF_LIST,
  calcCheckInChargePct,
  calcCheckOutChargePct,
  calcHotelBilling,
  getStaffColor,
} from "../../../../lib/staff";
import {
  DEFAULT_RATE_TYPE,
  RATE_TYPES,
  applyRateType,
  getRateInfo,
  normalizeRateType,
  type RateType,
} from "../../../../lib/rates";
import { prepareProofImageDataUrl } from "../../../../lib/client-image";

// =====================================================================
// TIPE DATA
// =====================================================================

type Payment = {
  id?: string;
  type: "DP" | "SETTLEMENT";
  amount?: number;
  status: string;
  method?: string | null;
  proofImage?: string | null;
  notes: string | null;
};

type Reservation = {
  id: string;
  bookingCode: string;
  checkIn: string;
  checkOut: string;
  guestCount?: number;
  totalPrice: number;
  dpAmount: number;
  status: string;
  staffName?: string | null;
  checkOutStaff?: string | null;
  checkInHour?: number | null;
  checkOutHour?: number | null;
  applyCharge?: boolean;
  rateType?: RateType;
  pic?: string | null;
  guestCategory?: string;
  cleanNote?: string | null;
  isExpired?: boolean;
  user: { name: string; email: string; phone?: string | null };
  room: {
    id?: string;
    roomNumber: string;
    status?: string;
    roomType: { name: string; basePrice?: number };
  };
  payments?: Payment[];
};

type RoomOption = {
  id: string;
  roomNumber: string;
  status: "VACANT" | "OCCUPIED" | "MAKE_UP_ROOM" | "CHECKED_OUT" | "OUT_OF_ORDER";
  roomType: { id: string; name: string; capacity: number; basePrice: number };
};

type Method = "CASH" | "TRANSFER" | "QRIS";
type WalkInPaymentMode =
  | "CHECK_IN_PAY_LATER"
  | "CHECK_IN_FULL"
  | "BOOKING_NO_DP"
  | "CONFIRMED_DP"
  | "PENDING_DP";
type Tab = "CALENDAR" | "BOOK" | "BOOKING";

// =====================================================================
// HELPER
// =====================================================================

const DAY_MS = 86_400_000;
const HOURS = Array.from({ length: 24 }, (_, i) => i);

function todayKey() {
  const p = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${g("year")}-${g("month")}-${g("day")}`;
}

function nowHour() {
  const h = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Jakarta",
      hour: "2-digit",
      hour12: false,
    }).format(new Date())
  );
  return Number.isInteger(h) && h >= 0 && h <= 23 ? h : 14;
}

const addDays = (d: string, n: number) =>
  new Date(new Date(`${d}T00:00:00Z`).getTime() + n * DAY_MS)
    .toISOString()
    .slice(0, 10);

function shiftMonth(m: string, delta: number) {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

const monthLabel = (m: string) =>
  new Intl.DateTimeFormat("id-ID", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${m}-01T00:00:00Z`));

function monthDays(m: string) {
  const [y, mo] = m.split("-").map(Number);
  const total = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return Array.from({ length: total }, (_, i) => {
    const date = `${m}-${String(i + 1).padStart(2, "0")}`;
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    return {
      day: i + 1,
      date,
      wd: "MSSRKJS"[dow],
      weekend: dow === 0 || dow === 6,
    };
  });
}

const nightsOf = (a: string, b: string) =>
  Math.max(
    1,
    Math.round(
      (new Date(`${b.slice(0, 10)}T00:00:00Z`).getTime() -
        new Date(`${a.slice(0, 10)}T00:00:00Z`).getTime()) /
        DAY_MS
    )
  );

const money = (v: number) =>
  "Rp " + new Intl.NumberFormat("id-ID").format(Math.round(v));

const shortDate = (v: string) =>
  new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(v));

const hourText = (h?: number | null) =>
  h === null || h === undefined ? "" : `${String(h).padStart(2, "0")}.00`;

const STATUS: Record<string, { label: string; cls: string; cell: string }> = {
  PENDING_DP: {
    label: "Menunggu DP",
    cls: "bg-amber-50 text-amber-800",
    cell: "bg-amber-100 text-amber-900",
  },
  WAITING_DP_VERIFICATION: {
    label: "Cek DP",
    cls: "bg-blue-50 text-blue-700",
    cell: "bg-blue-500 text-white",
  },
  CONFIRMED: {
    label: "Booking",
    cls: "bg-emerald-50 text-emerald-700",
    cell: "bg-emerald-500 text-white",
  },
  CHECKED_IN: {
    label: "Menginap",
    cls: "bg-[#382d22] text-white",
    cell: "bg-[#382d22] text-white",
  },
  CHECKED_OUT: {
    label: "Selesai",
    cls: "bg-stone-100 text-stone-600",
    cell: "bg-stone-200 text-stone-600",
  },
  CANCELLED: {
    label: "Batal",
    cls: "bg-stone-100 text-stone-500",
    cell: "bg-stone-100 text-stone-400",
  },
};

const statusOf = (r: Reservation) =>
  r.isExpired
    ? { label: "Kedaluwarsa", cls: "bg-red-50 text-red-700", cell: "" }
    : STATUS[r.status] ?? { label: r.status, cls: "bg-stone-100", cell: "" };

const METHOD_LABEL: Record<string, string> = {
  CASH: "Tunai",
  TRANSFER: "Transfer",
  QRIS: "QRIS",
};

const inputCls =
  "w-full rounded-lg border border-[#e2dbd0] bg-white px-3 py-2 text-sm outline-none transition focus:border-[#382d22] focus:ring-2 focus:ring-[#382d22]/10";

function billingOf(r: Reservation) {
  const dp = r.payments?.find((p) => p.type === "DP");
  const st = r.payments?.find((p) => p.type === "SETTLEMENT");
  const paidDp = dp?.status === "VERIFIED" ? r.dpAmount : 0;
  const settled = st?.status === "VERIFIED";
  return {
    paidDp,
    settled,
    remaining: settled ? 0 : Math.max(0, r.totalPrice - paidDp),
    method: st?.method || dp?.method,
  };
}

// =====================================================================
// KOMPONEN KECIL
// =====================================================================

function Staff({ name }: { name?: string | null }) {
  if (!name) return <span className="text-[#b3a99c]">—</span>;
  const c = getStaffColor(name);
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium ${c.text}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${c.dot}`} />
      {name}
    </span>
  );
}

function StaffPicker({
  list,
  value,
  onChange,
}: {
  list: string[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={inputCls}
    >
      {list.map((n) => (
        <option key={n} value={n}>
          {n}
        </option>
      ))}
    </select>
  );
}

function RatePicker({
  basePrice,
  value,
  onChange,
}: {
  basePrice?: number;
  value: RateType;
  onChange: (v: RateType) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
      {RATE_TYPES.map((rt) => {
        const active = value === rt.key;
        const price =
          basePrice && basePrice > 0
            ? money(applyRateType(basePrice, rt.key))
            : "—";
        return (
          <button
            key={rt.key}
            type="button"
            onClick={() => onChange(rt.key)}
            className={`rounded-lg border px-2.5 py-2 text-left transition ${
              active
                ? "border-[#382d22] bg-[#382d22] text-white"
                : "border-[#e2dbd0] bg-[#faf8f4] text-[#241d17] hover:bg-[#f1ece3]"
            }`}
          >
            <div className="text-xs font-semibold leading-tight">
              {rt.label}
            </div>
            <div
              className={`mt-0.5 text-[11px] tabular-nums ${
                active ? "text-[#e5dacb]" : "text-[#7a6f63]"
              }`}
            >
              {price}
            </div>
          </button>
        );
      })}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-[#7a6f63]">{label}</span>
      {children}
    </label>
  );
}

function HourSelect({
  value,
  onChange,
  pct,
  allowEmpty,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  pct: (h: number) => number;
  allowEmpty?: boolean;
}) {
  return (
    <select
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
      className={inputCls}
    >
      {allowEmpty && <option value="">—</option>}
      {HOURS.map((h) => (
        <option key={h} value={h}>
          {hourText(h)}
          {pct(h) > 0 ? `  · +${pct(h)}%` : ""}
        </option>
      ))}
    </select>
  );
}

function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: [T, string][];
}) {
  return (
    <div className="flex rounded-lg bg-[#f1ede6] p-0.5">
      {options.map(([k, l]) => (
        <button
          key={k}
          type="button"
          onClick={() => onChange(k)}
          className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition ${
            value === k ? "bg-white text-[#241d17] shadow-sm" : "text-[#7a6f63]"
          }`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

function PaymentInput({
  method,
  setMethod,
  proof,
  onFile,
}: {
  method: Method;
  setMethod: (m: Method) => void;
  proof: string;
  onFile: (e: React.ChangeEvent<HTMLInputElement>) => void;
}) {
  return (
    <div className="space-y-2">
      <Segmented
        value={method}
        onChange={setMethod}
        options={[
          ["CASH", "Tunai"],
          ["TRANSFER", "Transfer"],
          ["QRIS", "QRIS"],
        ]}
      />
      {method !== "CASH" && (
        <div className="flex items-center gap-2">
          <label className="flex-1 cursor-pointer rounded-lg border border-dashed border-[#cfc5b6] px-3 py-2 text-center text-xs font-medium text-[#5b4f43] hover:bg-[#faf8f4]">
            📷 Foto bukti
            <input type="file" accept="image/*" capture="environment" onChange={onFile} className="hidden" />
          </label>
          <label className="flex-1 cursor-pointer rounded-lg border border-dashed border-[#cfc5b6] px-3 py-2 text-center text-xs font-medium text-[#5b4f43] hover:bg-[#faf8f4]">
            🖼 Galeri
            <input type="file" accept="image/*" onChange={onFile} className="hidden" />
          </label>
          {proof && (
            <img src={proof} alt="Bukti" className="h-10 w-10 rounded-md border object-cover" />
          )}
        </div>
      )}
    </div>
  );
}

function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
  side,
  wide,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  side?: boolean;
  wide?: boolean;
}) {
  return (
    <div
      className={`fixed inset-0 z-50 flex bg-black/40 ${
        side ? "justify-end" : "items-end justify-center sm:items-center sm:p-4"
      }`}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`flex max-h-full w-full flex-col bg-white shadow-2xl ${
          side
            ? "h-full max-w-md"
            : wide
              ? "max-h-[92vh] max-w-3xl rounded-t-2xl sm:rounded-2xl"
              : "max-h-[92vh] max-w-lg rounded-t-2xl sm:rounded-2xl"
        }`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#efeae2] px-5 py-4">
          <div className="min-w-0">
            <div className="text-base font-semibold text-[#241d17]">{title}</div>
            {subtitle && <div className="mt-0.5 text-xs text-[#8a7f72]">{subtitle}</div>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-2 py-1 text-lg leading-none text-[#9a8f82] hover:bg-[#f4f1ec]"
          >
            ×
          </button>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="border-t border-[#efeae2] px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

const primaryBtn =
  "rounded-lg bg-[#382d22] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#4b3d2f] disabled:opacity-50";
const ghostBtn =
  "rounded-lg border border-[#e2dbd0] bg-white px-3 py-2 text-sm font-medium text-[#4b3e32] transition hover:bg-[#f6f3ee] disabled:opacity-50";

// =====================================================================
// HALAMAN
// =====================================================================

export default function AdminReservationsPage() {
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [rooms, setRooms] = useState<RoomOption[]>([]);
  const [staffList, setStaffList] = useState<string[]>([...DEFAULT_STAFF_LIST]);
  const [loading, setLoading] = useState(true);

  const [month, setMonth] = useState(() => todayKey().slice(0, 7));
  const [tab, setTab] = useState<Tab>("CALENDAR");
  const [search, setSearch] = useState("");
  const [toast, setToast] = useState<{ ok: boolean; msg: string } | null>(null);
  const [activeStaff, setActiveStaff] = useState("");

  // Detail
  const [selected, setSelected] = useState<Reservation | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [modalError, setModalError] = useState("");
  const [d, setD] = useState({
    inStaff: "",
    outStaff: "",
    inHour: 14 as number | null,
    outHour: 12 as number | null,
    charge: true,
    rateType: DEFAULT_RATE_TYPE as RateType,
    note: "",
    payNow: false,
    method: "CASH" as Method,
    proof: "",
    reason: "",
  });

  // Staf
  const [staffOpen, setStaffOpen] = useState(false);
  const [newStaff, setNewStaff] = useState("");

  // Edit
  const [editOpen, setEditOpen] = useState(false);
  const [editError, setEditError] = useState("");
  const [edit, setEdit] = useState({
    id: "",
    bookingCode: "",
    status: "",
    guestName: "",
    guestPhone: "",
    guestEmail: "",
    pic: "REGULER",
    guestCategory: "Tamu Luar",
    rateType: DEFAULT_RATE_TYPE as RateType,
    roomId: "",
    checkIn: "",
    checkOut: "",
    guestCount: 1,
    checkInHour: 14 as number | null,
    checkOutHour: null as number | null,
    applyCharge: true,
    staffName: "",
    checkOutStaff: "",
    notes: "",
  });

  // Walk-in
  const [newOpen, setNewOpen] = useState(false);
  const [newError, setNewError] = useState("");
  const [arrival, setArrival] = useState<"NOW" | "BOOKING">("NOW");
  const [payOpt, setPayOpt] = useState<"LATER" | "PAID">("LATER");
  const [showMore, setShowMore] = useState(false);
  const [w, setW] = useState({
    guestName: "",
    guestPhone: "",
    guestEmail: "",
    pic: "REGULER",
    guestCategory: "Tamu Luar",
    rateType: DEFAULT_RATE_TYPE as RateType,
    roomId: "",
    checkIn: todayKey(),
    checkOut: addDays(todayKey(), 1),
    guestCount: 1,
    checkInHour: 14 as number | null,
    applyCharge: true,
    staffName: "",
    method: "CASH" as Method,
    proof: "",
    notes: "",
  });

  // -------------------------------------------------------------------
  // API
  // -------------------------------------------------------------------

  async function api(url: string, init?: RequestInit) {
    const res = await fetch(url, { cache: "no-store", ...init });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || "Permintaan gagal.");
    return data;
  }

  const send = (method: "POST" | "PATCH", body: unknown) =>
    api("/api/admin/reservations", {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  async function refresh() {
    const [r, rm] = await Promise.all([
      api("/api/admin/reservations"),
      fetch("/api/admin/rooms", { cache: "no-store" })
        .then((x) => (x.ok ? x.json() : []))
        .catch(() => []),
    ]);
    setReservations(r.reservations);
    if (Array.isArray(r.staffList) && r.staffList.length) setStaffList(r.staffList);
    if (Array.isArray(rm)) setRooms(rm);
  }

  function notify(ok: boolean, msg: string) {
    setToast({ ok, msg });
    window.setTimeout(() => setToast(null), 4000);
  }

  useEffect(() => {
    // Dijalankan setelah render (bukan sinkron di dalam effect)
    const t = window.setTimeout(() => {
      try {
        setActiveStaff(localStorage.getItem("hug_active_staff") ?? "");
      } catch {}
      refresh()
        .catch((e) => notify(false, e.message))
        .finally(() => setLoading(false));
    }, 0);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function rememberStaff(n: string) {
    if (!n) return;
    setActiveStaff(n);
    try {
      localStorage.setItem("hug_active_staff", n);
    } catch {}
  }

  async function readProof(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return "";
    try {
      return await prepareProofImageDataUrl(f);
    } catch (err) {
      notify(false, err instanceof Error ? err.message : "Foto gagal diproses.");
      return "";
    }
  }

  // -------------------------------------------------------------------
  // STAF
  // -------------------------------------------------------------------

  async function saveStaff(list: string[]) {
    try {
      const data = await send("PATCH", { action: "UPDATE_STAFF_LIST", staffList: list });
      setStaffList(data.staffList);
    } catch (e) {
      notify(false, e instanceof Error ? e.message : "Gagal menyimpan staf.");
    }
  }

  // -------------------------------------------------------------------
  // DETAIL & AKSI
  // -------------------------------------------------------------------

  async function openDetail(id: string) {
    setDetailOpen(true);
    setSelected(null);
    setModalError("");
    try {
      const { reservation: r } = (await api(
        `/api/admin/reservations?id=${encodeURIComponent(id)}`
      )) as { reservation: Reservation };
      setSelected(r);
      setD({
        inStaff: r.staffName || activeStaff,
        outStaff: r.checkOutStaff || activeStaff,
        inHour: r.checkInHour ?? nowHour(),
        outHour: r.checkOutHour ?? nowHour(),
        charge: r.applyCharge !== false,
        rateType: normalizeRateType(r.rateType),
        note: r.cleanNote ?? "",
        payNow: false,
        method: "CASH",
        proof: "",
        reason: "",
      });
    } catch (e) {
      setModalError(e instanceof Error ? e.message : "Gagal memuat.");
    }
  }

  async function act(action: string, extra: Record<string, unknown> = {}) {
    if (!selected) return;
    setBusy(true);
    setModalError("");
    try {
      const data = await send("PATCH", {
        id: selected.id,
        action,
        notes: d.note,
        staffName: d.inStaff || undefined,
        checkOutStaff: d.outStaff || undefined,
        applyCharge: d.charge,
        rateType: d.rateType,
        ...extra,
      });
      notify(true, data.message);
      await refresh();
      if (action === "CHECK_OUT" && selected.room.status !== "VACANT") {
        // Tetap buka drawer agar resepsionis bisa langsung klik "Selesai Dibersihkan (Ubah ke Vacant)"
        await openDetail(selected.id);
      } else if (action === "CANCEL_RESERVATION") {
        setDetailOpen(false);
      } else {
        await openDetail(selected.id);
      }
    } catch (e) {
      setModalError(e instanceof Error ? e.message : "Gagal diproses.");
    } finally {
      setBusy(false);
    }
  }

  // -------------------------------------------------------------------
  // EDIT
  // -------------------------------------------------------------------

  function openEdit(r: Reservation) {
    setEditError("");
    setEdit({
      id: r.id,
      bookingCode: r.bookingCode,
      status: r.status,
      guestName: r.user.name,
      guestPhone: r.user.phone ?? "",
      guestEmail: r.user.email.endsWith("@tamu.unidagontor.local") ? "" : r.user.email,
      pic: r.pic || "REGULER",
      guestCategory: r.guestCategory || "Tamu Luar",
      rateType: normalizeRateType(r.rateType),
      roomId: r.room.id ?? rooms.find((x) => x.roomNumber === r.room.roomNumber)?.id ?? "",
      checkIn: r.checkIn.slice(0, 10),
      checkOut: r.checkOut.slice(0, 10),
      guestCount: r.guestCount ?? 1,
      checkInHour: r.checkInHour ?? null,
      checkOutHour: r.checkOutHour ?? null,
      applyCharge: r.applyCharge !== false,
      staffName: r.staffName || "",
      checkOutStaff: r.checkOutStaff || "",
      notes: r.cleanNote ?? "",
    });
    setEditOpen(true);
  }

  async function submitEdit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setEditError("");
    try {
      const { id, bookingCode: _b, status: _s, ...rest } = edit;
      void _b;
      void _s;
      const data = await send("PATCH", {
        id,
        action: "UPDATE_RESERVATION",
        ...rest,
        guestEmail: rest.guestEmail || undefined,
      });
      notify(true, data.message);
      setEditOpen(false);
      await refresh();
      if (detailOpen && selected?.id === id) await openDetail(id);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Gagal menyimpan.");
    } finally {
      setBusy(false);
    }
  }

  // -------------------------------------------------------------------
  // RESERVASI BARU
  // -------------------------------------------------------------------

  function openNew(pre?: { roomId?: string; checkIn?: string }) {
    const today = todayKey();
    const ci = pre?.checkIn || today;
    const isToday = ci === today;
    const targetRoomId =
      pre?.roomId ||
      rooms.find((r) => r.status === "VACANT")?.id ||
      rooms[0]?.id ||
      "";
    const targetRoom = rooms.find((r) => r.id === targetRoomId);
    // Jika tanggal hari ini tapi kamar masih OCCUPIED (tamu A belum keluar) atau CHECKED_OUT (perlu dibersihkan),
    // otomatis arahkan ke mode BOOKING supaya tamu B tetap bisa dibooking untuk masuk malam nanti.
    const canCheckInRightNow = isToday && (!targetRoom || targetRoom.status === "VACANT");
    setArrival(canCheckInRightNow ? "NOW" : "BOOKING");
    setPayOpt("LATER");
    setShowMore(false);
    setNewError("");
    setW({
      guestName: "",
      guestPhone: "",
      guestEmail: "",
      pic: "REGULER",
      guestCategory: "Tamu Luar",
      rateType: DEFAULT_RATE_TYPE,
      roomId: targetRoomId,
      checkIn: ci,
      checkOut: addDays(ci, 1),
      guestCount: 1,
      checkInHour: canCheckInRightNow ? nowHour() : 14,
      applyCharge: true,
      staffName: activeStaff || staffList[0] || "",
      method: "CASH",
      proof: "",
      notes: "",
    });
    setNewOpen(true);
  }

  const paymentMode: WalkInPaymentMode =
    arrival === "NOW"
      ? payOpt === "PAID"
        ? "CHECK_IN_FULL"
        : "CHECK_IN_PAY_LATER"
      : payOpt === "PAID"
        ? "CONFIRMED_DP"
        : "BOOKING_NO_DP";

  async function submitNew(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNewError("");
    try {
      if (payOpt === "PAID" && w.method !== "CASH" && !w.proof) {
        throw new Error("Lampirkan foto bukti transfer/QRIS.");
      }
      const { proof, ...rest } = w;
      const data = await send("POST", {
        ...rest,
        paymentMode,
        proofImage: payOpt === "PAID" ? proof || null : null,
      });
      rememberStaff(w.staffName);
      notify(true, data.message);
      setNewOpen(false);
      if (w.checkIn.slice(0, 7) !== month) setMonth(w.checkIn.slice(0, 7));
      await refresh();
    } catch (err) {
      setNewError(err instanceof Error ? err.message : "Gagal menyimpan.");
    } finally {
      setBusy(false);
    }
  }

  // -------------------------------------------------------------------
  // DATA TURUNAN
  // -------------------------------------------------------------------

  const today = todayKey();
  const days = useMemo(() => monthDays(month), [month]);

  const inMonth = useMemo(() => {
    const start = `${month}-01`;
    const next = `${shiftMonth(month, 1)}-01`;
    return reservations.filter(
      (r) => r.checkIn.slice(0, 10) < next && r.checkOut.slice(0, 10) > start
    );
  }, [reservations, month]);

  const q = search.trim().toLowerCase();
  const match = (r: Reservation) =>
    !q ||
    [
      r.user.name,
      r.user.phone,
      r.bookingCode,
      r.room.roomNumber,
      r.pic,
      r.staffName,
      r.checkOutStaff,
      r.cleanNote,
    ].some((v) => (v ?? "").toLowerCase().includes(q));

  const bookRows = useMemo(
    () =>
      inMonth
        .filter((r) => r.status === "CHECKED_IN" || r.status === "CHECKED_OUT")
        .filter(match)
        .sort((a, b) => a.checkIn.localeCompare(b.checkIn)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [inMonth, q]
  );

  const bookingRows = useMemo(
    () =>
      inMonth
        .filter((r) =>
          ["PENDING_DP", "WAITING_DP_VERIFICATION", "CONFIRMED"].includes(r.status)
        )
        .filter(match)
        .sort((a, b) => a.checkIn.localeCompare(b.checkIn)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [inMonth, q]
  );

  const waitingDp = reservations.filter((r) => r.status === "WAITING_DP_VERIFICATION").length;
  const inHouse = reservations.filter((r) => r.status === "CHECKED_IN").length;
  const arrivalsToday = reservations.filter(
    (r) => r.status === "CONFIRMED" && r.checkIn.slice(0, 10) === today
  ).length;
  const monthRevenue = bookRows.reduce((s, r) => s + r.totalPrice, 0);

  const grid = useMemo(() => {
    const map = new Map<string, Map<string, Reservation>>();
    for (const r of inMonth) {
      if (r.status === "CANCELLED") continue;
      const m = map.get(r.room.roomNumber) ?? new Map();
      const a = r.checkIn.slice(0, 10);
      const b = r.checkOut.slice(0, 10);
      for (const dd of days) {
        if (dd.date >= a && dd.date < b) m.set(dd.date, r);
      }
      map.set(r.room.roomNumber, m);
    }
    return map;
  }, [inMonth, days]);

  async function markRoomCleaned(roomId: string, roomNumber: string, targetStatus: "VACANT" | "MAKE_UP_ROOM" | "OCCUPIED" = "VACANT") {
    setBusy(true);
    setModalError("");
    try {
      await api(`/api/admin/rooms/${encodeURIComponent(roomId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: targetStatus,
          finishCleaning: targetStatus !== "MAKE_UP_ROOM",
          onlyStatus: true,
        }),
      });
      notify(
        true,
        targetStatus === "MAKE_UP_ROOM"
          ? `Kamar ${roomNumber} ditandai Make Up Room (tamu minta dibersihkan).`
          : targetStatus === "OCCUPIED"
            ? `Kamar ${roomNumber} selesai dibersihkan dan kembali Occupied.`
            : `Kamar ${roomNumber} selesai dibersihkan (Vacant) dan siap check-in.`
      );
      await refresh();
    } catch (e) {
      setModalError(e instanceof Error ? e.message : "Gagal mengubah status kamar.");
    } finally {
      setBusy(false);
    }
  }

  const wRoom = rooms.find((r) => r.id === w.roomId);
  const wBill = wRoom
    ? calcHotelBilling({
        rate: wRoom.roomType.basePrice,
        nights: nightsOf(w.checkIn, w.checkOut),
        rateType: w.rateType,
        checkInHour: w.checkInHour,
        applyCharge: w.applyCharge,
      })
    : null;

  const sel = selected;
  const selRate =
    sel?.room.roomType.basePrice ??
    rooms.find((r) => r.roomNumber === sel?.room.roomNumber)?.roomType.basePrice ??
    0;
  const selBill = sel
    ? calcHotelBilling({
        rate: selRate,
        nights: nightsOf(sel.checkIn, sel.checkOut),
        rateType: d.rateType,
        checkInHour: d.inHour,
        checkOutHour: sel.status === "CHECKED_IN" || sel.status === "CHECKED_OUT" ? d.outHour : null,
        applyCharge: d.charge,
      })
    : null;
  const selPay = sel ? billingOf(sel) : null;
  const selRemaining =
    sel && selBill && selPay
      ? selPay.settled
        ? 0
        : Math.max(0, selBill.totalPrice - selPay.paidDp)
      : 0;

  // -------------------------------------------------------------------
  // RENDER
  // -------------------------------------------------------------------

  return (
    <main className="min-h-screen bg-[#f7f5f1] px-4 pb-16 pt-24 text-[#241d17] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1400px] space-y-5">
        {/* HEADER */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Reservasi</h1>
            <p className="mt-0.5 text-sm text-[#8a7f72]">
              {inHouse} tamu menginap · {arrivalsToday} datang hari ini
              {waitingDp > 0 && (
                <button
                  type="button"
                  onClick={() => setTab("BOOKING")}
                  className="ml-2 rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700 hover:bg-blue-100"
                >
                  {waitingDp} DP perlu dicek →
                </button>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setStaffOpen(true)} className={ghostBtn}>
              Staf
            </button>
            <button type="button" onClick={() => openNew()} className={primaryBtn}>
              + Reservasi
            </button>
          </div>
        </header>

        {/* TOOLBAR */}
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#ebe5dc] bg-white p-2">
          <div className="flex rounded-lg bg-[#f1ede6] p-0.5">
            {(
              [
                ["CALENDAR", "Kalender"],
                ["BOOK", `Buku Tamu`],
                ["BOOKING", `Booking`],
              ] as [Tab, string][]
            ).map(([k, l]) => {
              const count = k === "BOOK" ? bookRows.length : k === "BOOKING" ? bookingRows.length : 0;
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTab(k)}
                  className={`flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-sm font-medium transition ${
                    tab === k ? "bg-white text-[#241d17] shadow-sm" : "text-[#7a6f63] hover:text-[#241d17]"
                  }`}
                >
                  {l}
                  {count > 0 && (
                    <span className="rounded-full bg-[#ebe5dc] px-1.5 text-[11px] text-[#5b4f43]">
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1">
            <button type="button" onClick={() => setMonth((m) => shiftMonth(m, -1))} className="rounded-md px-2 py-1.5 text-[#7a6f63] hover:bg-[#f4f1ec]">
              ‹
            </button>
            <label className="relative cursor-pointer rounded-md px-2 py-1.5 text-sm font-semibold capitalize hover:bg-[#f4f1ec]">
              {monthLabel(month)}
              <input
                type="month"
                value={month}
                onChange={(e) => e.target.value && setMonth(e.target.value)}
                className="absolute inset-0 cursor-pointer opacity-0"
              />
            </label>
            <button type="button" onClick={() => setMonth((m) => shiftMonth(m, 1))} className="rounded-md px-2 py-1.5 text-[#7a6f63] hover:bg-[#f4f1ec]">
              ›
            </button>
            {month !== today.slice(0, 7) && (
              <button type="button" onClick={() => setMonth(today.slice(0, 7))} className="ml-1 text-xs font-medium text-[#8a6d4b] hover:underline">
                Hari ini
              </button>
            )}
          </div>

          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari tamu, kamar, PIC, staf…"
            className="ml-auto min-w-[200px] flex-1 rounded-lg bg-[#f7f5f1] px-3 py-2 text-sm outline-none focus:bg-white focus:ring-2 focus:ring-[#382d22]/10 sm:max-w-xs"
          />
        </div>

        {loading ? (
          <div className="rounded-xl border border-[#ebe5dc] bg-white p-12 text-center text-sm text-[#8a7f72]">
            Memuat…
          </div>
        ) : tab === "CALENDAR" ? (
          /* ============ KALENDER ============ */
          <section className="overflow-hidden rounded-xl border border-[#ebe5dc] bg-white">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#efeae2]">
                    <th className="sticky left-0 z-10 w-24 border-r border-[#efeae2] bg-white px-3 py-2 text-left font-medium text-[#8a7f72]">
                      Kamar
                    </th>
                    {days.map((x) => (
                      <th
                        key={x.date}
                        className={`min-w-[34px] border-l border-[#efeae2] py-1 text-center font-normal ${
                          x.weekend ? "bg-[#faf7f2]" : ""
                        }`}
                      >
                        <div className="text-[10px] text-[#b3a99c]">{x.wd}</div>
                        <div
                          className={`mx-auto mt-0.5 flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${
                            x.date === today ? "bg-[#382d22] text-white" : "text-[#4b3e32]"
                          }`}
                        >
                          {x.day}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rooms.map((room) => {
                    const m = grid.get(room.roomNumber);
                    const cells: ReactNode[] = [];
                    for (let i = 0; i < days.length; i++) {
                      const d = days[i];
                      const r = m?.get(d.date);
                      if (!r) {
                        cells.push(
                          <td
                            key={d.date}
                            onClick={() => openNew({ roomId: room.id, checkIn: d.date })}
                            title={`Reservasi baru · ${shortDate(d.date)}`}
                            className={`group h-10 cursor-pointer border-b border-l border-[#f4f0ea] text-center hover:bg-emerald-50 ${
                              d.weekend ? "bg-[#fcfaf6]" : ""
                            }`}
                          >
                            <span className="text-emerald-600 opacity-0 group-hover:opacity-100">+</span>
                          </td>
                        );
                        continue;
                      }
                      let span = 1;
                      while (i + span < days.length && m?.get(days[i + span].date)?.id === r.id) span++;
                      const visible = !q || match(r);
                      const inNum = Number(r.checkIn.slice(8, 10));
                      const outNum = Number(r.checkOut.slice(8, 10));
                      cells.push(
                        <td
                          key={d.date}
                          colSpan={span}
                          className="h-10 border-b border-l border-[#f4f0ea] px-0.5"
                        >
                          <button
                            type="button"
                            onClick={() => openDetail(r.id)}
                            title={`${r.user.name} · Check-in ${shortDate(r.checkIn)} – Check-out ${shortDate(r.checkOut)} (${nightsOf(r.checkIn, r.checkOut)} malam)`}
                            className={`flex h-7 w-full items-center justify-between gap-1 truncate rounded-md px-2 text-left text-[11px] font-medium transition hover:brightness-110 ${
                              statusOf(r).cell
                            } ${visible ? "" : "opacity-25"}`}
                          >
                            <span className="flex min-w-0 items-center gap-1 truncate">
                              {r.staffName && (
                                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ring-1 ring-white/70 ${getStaffColor(r.staffName).dot}`} />
                              )}
                              <span className="truncate">{r.user.name}</span>
                            </span>
                            {span >= 2 && (
                              <span className="shrink-0 text-[9px] font-normal opacity-75 tabular-nums">
                                {inNum}–{outNum}
                              </span>
                            )}
                          </button>
                        </td>
                      );
                      i += span - 1;
                    }
                    return (
                      <tr key={room.id}>
                        <td className="sticky left-0 z-10 border-b border-r border-[#efeae2] bg-white px-3 py-1">
                          <div className="flex items-center gap-1.5 font-semibold">
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                room.status === "VACANT"
                                  ? "bg-emerald-500"
                                  : room.status === "OCCUPIED"
                                    ? "bg-[#382d22]"
                                    : room.status === "MAKE_UP_ROOM"
                                      ? "bg-sky-500"
                                      : room.status === "CHECKED_OUT"
                                        ? "bg-amber-500"
                                        : "bg-stone-400"
                              }`}
                            />
                            {room.roomNumber}
                          </div>
                          <div className="truncate text-[10px] text-[#a39889]">{room.roomType.name}</div>
                        </td>
                        {cells}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center gap-4 border-t border-[#efeae2] px-4 py-2.5 text-[11px] text-[#8a7f72]">
              {(["CHECKED_IN", "CONFIRMED", "WAITING_DP_VERIFICATION", "PENDING_DP", "CHECKED_OUT"] as const).map((s) => (
                <span key={s} className="inline-flex items-center gap-1.5">
                  <span className={`h-2.5 w-2.5 rounded-sm ${STATUS[s].cell}`} />
                  {STATUS[s].label}
                </span>
              ))}
              <span className="ml-auto">Klik sel kosong untuk menambah reservasi</span>
            </div>
          </section>
        ) : tab === "BOOK" ? (
          /* ============ BUKU TAMU ============ */
          <section className="overflow-hidden rounded-xl border border-[#ebe5dc] bg-white">
            <div className="flex items-center justify-between border-b border-[#efeae2] px-4 py-3 text-sm">
              <span className="text-[#8a7f72]">{bookRows.length} tamu</span>
              <span>
                <span className="text-[#8a7f72]">Total billing </span>
                <strong>{money(monthRevenue)}</strong>
              </span>
            </div>
            {bookRows.length === 0 ? (
              <p className="p-12 text-center text-sm text-[#8a7f72]">Belum ada tamu check-in bulan ini.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[920px] text-sm">
                  <thead>
                    <tr className="text-left text-xs text-[#8a7f72]">
                      <th className="w-10 px-4 py-2.5 font-medium">#</th>
                      <th className="px-3 py-2.5 font-medium">Tamu</th>
                      <th className="px-3 py-2.5 font-medium">Kamar</th>
                      <th className="px-3 py-2.5 font-medium">Check-in</th>
                      <th className="px-3 py-2.5 font-medium">Check-out</th>
                      <th className="px-3 py-2.5 text-right font-medium">Billing</th>
                      <th className="px-4 py-2.5 text-right font-medium">Bayar</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bookRows.map((r, i) => {
                      const b = billingOf(r);
                      const inPct = r.applyCharge === false ? 0 : calcCheckInChargePct(r.checkInHour);
                      const outPct = r.applyCharge === false ? 0 : calcCheckOutChargePct(r.checkOutHour);
                      return (
                        <tr
                          key={r.id}
                          onClick={() => openDetail(r.id)}
                          className="cursor-pointer border-t border-[#f4f0ea] transition hover:bg-[#faf8f4]"
                        >
                          <td className="px-4 py-3 text-[#a39889] tabular-nums">{i + 1}</td>
                          <td className="px-3 py-3">
                            <div className="font-medium">{r.user.name}</div>
                            <div className="text-xs text-[#8a7f72]">
                              {[
                                r.rateType && r.rateType !== "REGULER"
                                  ? getRateInfo(r.rateType).label
                                  : null,
                                r.pic && r.pic !== "REGULER" ? r.pic : null,
                                r.guestCategory === "Tamu Dalam" ? "Tamu Dalam" : null,
                                r.user.phone,
                              ]
                                .filter(Boolean)
                                .join(" · ") || "Reguler Rate"}
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <div className="font-semibold">{r.room.roomNumber}</div>
                            <div className="text-xs text-[#8a7f72]">{nightsOf(r.checkIn, r.checkOut)} malam</div>
                          </td>
                          <td className="px-3 py-3">
                            <div>
                              {shortDate(r.checkIn)}
                              <span className="ml-1 text-xs text-[#8a7f72]">{hourText(r.checkInHour)}</span>
                              {inPct > 0 && <span className="ml-1 text-[11px] font-medium text-amber-700">+{inPct}%</span>}
                            </div>
                            <Staff name={r.staffName} />
                          </td>
                          <td className="px-3 py-3">
                            {r.status === "CHECKED_IN" ? (
                              <>
                                <div className="text-[#8a7f72]">{shortDate(r.checkOut)}</div>
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                                  Menginap
                                </span>
                              </>
                            ) : (
                              <>
                                <div>
                                  {shortDate(r.checkOut)}
                                  <span className="ml-1 text-xs text-[#8a7f72]">{hourText(r.checkOutHour)}</span>
                                  {outPct > 0 && <span className="ml-1 text-[11px] font-medium text-amber-700">+{outPct}%</span>}
                                </div>
                                <Staff name={r.checkOutStaff} />
                              </>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right font-medium tabular-nums">{money(r.totalPrice)}</td>
                          <td className="px-4 py-3 text-right">
                            {b.settled ? (
                              <span className="text-xs font-medium text-emerald-700">
                                Lunas · {METHOD_LABEL[b.method ?? ""] ?? "-"}
                              </span>
                            ) : (
                              <span className="text-xs font-medium text-amber-700 tabular-nums">
                                Sisa {money(b.remaining)}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ) : (
          /* ============ BOOKING ============ */
          <section className="overflow-hidden rounded-xl border border-[#ebe5dc] bg-white">
            {bookingRows.length === 0 ? (
              <p className="p-12 text-center text-sm text-[#8a7f72]">Tidak ada booking bulan ini.</p>
            ) : (
              <ul className="divide-y divide-[#f4f0ea]">
                {bookingRows.map((r) => {
                  const s = statusOf(r);
                  const b = billingOf(r);
                  const isToday = r.checkIn.slice(0, 10) === today;
                  return (
                    <li
                      key={r.id}
                      onClick={() => openDetail(r.id)}
                      className="flex cursor-pointer flex-wrap items-center gap-4 px-4 py-3 transition hover:bg-[#faf8f4]"
                    >
                      <div className="w-14 text-center">
                        <div className="text-lg font-semibold leading-none">{new Date(r.checkIn).getUTCDate()}</div>
                        <div className="text-[11px] text-[#8a7f72]">{shortDate(r.checkIn).split(" ")[1]}</div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-medium">{r.user.name}</span>
                          {isToday && <span className="rounded bg-emerald-50 px-1.5 text-[11px] font-medium text-emerald-700">Hari ini</span>}
                        </div>
                        <div className="text-xs text-[#8a7f72]">
                          Kamar {r.room.roomNumber} · {nightsOf(r.checkIn, r.checkOut)} malam
                          {r.pic && r.pic !== "REGULER" ? ` · ${r.pic}` : ""}
                        </div>
                      </div>
                      <div className="text-right text-sm">
                        <div className="font-medium tabular-nums">{money(r.totalPrice)}</div>
                        <div className="text-xs text-[#8a7f72]">
                          {b.paidDp > 0 ? `DP ${money(b.paidDp)}` : r.dpAmount === 0 ? "Bayar di hotel" : `DP ${money(r.dpAmount)}`}
                        </div>
                      </div>
                      <span className={`w-24 rounded-full px-2.5 py-1 text-center text-xs font-medium ${s.cls}`}>{s.label}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
      </div>

      {/* TOAST */}
      {toast && (
        <div
          className={`fixed bottom-5 left-1/2 z-[60] -translate-x-1/2 rounded-lg px-4 py-2.5 text-sm font-medium text-white shadow-lg ${
            toast.ok ? "bg-[#241d17]" : "bg-red-600"
          }`}
        >
          {toast.msg}
        </div>
      )}

      {/* ============ DETAIL (DRAWER) ============ */}
      {detailOpen && (
        <Modal
          side
          onClose={() => !busy && setDetailOpen(false)}
          title={sel ? sel.user.name : "Memuat…"}
          subtitle={
            sel && (
              <span className="flex flex-wrap items-center gap-1.5">
                <span className={`rounded-full px-2 py-0.5 font-medium ${statusOf(sel).cls}`}>{statusOf(sel).label}</span>
                Kamar {sel.room.roomNumber} · {sel.room.roomType.name}
              </span>
            )
          }
          footer={
            sel && (
              <div className="flex items-center justify-between">
                {["PENDING_DP", "WAITING_DP_VERIFICATION", "CONFIRMED"].includes(sel.status) ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => confirm("Batalkan reservasi ini?") && act("CANCEL_RESERVATION", { notes: d.note || "Dibatalkan resepsionis" })}
                    className="text-sm text-red-600 hover:underline"
                  >
                    Batalkan
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex gap-2">
                  <button type="button" disabled={busy} onClick={() => act("UPDATE_NOTES", { checkInHour: d.inHour, checkOutHour: sel.status === "CHECKED_OUT" ? d.outHour : undefined })} className={ghostBtn}>
                    Simpan
                  </button>
                  <button type="button" onClick={() => openEdit(sel)} className={ghostBtn}>
                    Edit
                  </button>
                </div>
              </div>
            )
          }
        >
          {modalError && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{modalError}</p>}
          {!sel ? null : (
            <>
              {/* Ringkasan */}
              <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-[#efeae2] bg-[#efeae2] text-sm">
                <div className="bg-white p-3">
                  <div className="text-xs text-[#8a7f72]">Check-in</div>
                  <div className="font-medium">{shortDate(sel.checkIn)}</div>
                </div>
                <div className="bg-white p-3">
                  <div className="text-xs text-[#8a7f72]">Check-out</div>
                  <div className="font-medium">{shortDate(sel.checkOut)}</div>
                </div>
                <div className="bg-white p-3">
                  <div className="text-xs text-[#8a7f72]">Kontak</div>
                  <div className="truncate font-medium">{sel.user.phone || "—"}</div>
                </div>
                <div className="bg-white p-3">
                  <div className="text-xs text-[#8a7f72]">PIC</div>
                  <div className="truncate font-medium">
                    {sel.pic || "REGULER"} · {sel.guestCategory || "Tamu Luar"}
                  </div>
                </div>
              </div>

              {/* Billing */}
              {selBill && (
                <div className="space-y-2.5 rounded-xl bg-[#faf8f4] p-4 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#7a6f63]">Tipe Tarif</span>
                    <select
                      value={d.rateType}
                      onChange={(e) =>
                        setD({ ...d, rateType: normalizeRateType(e.target.value) })
                      }
                      className="rounded-md border border-[#ded6ca] bg-white px-2 py-1 text-xs font-semibold text-[#241d17]"
                    >
                      {RATE_TYPES.map((rt) => (
                        <option key={rt.key} value={rt.key}>
                          {rt.label} ({money(applyRateType(selRate, rt.key))}/mlm)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex justify-between text-[#6b6157]">
                    <span>
                      {selBill.nights} malam × {money(selBill.rate)}
                      {d.rateType !== "REGULER" ? ` (${getRateInfo(d.rateType).hint})` : ""}
                    </span>
                    <span className="tabular-nums">{money(selBill.baseTotal)}</span>
                  </div>
                  {selBill.checkInChargeAmount > 0 && (
                    <div className="mt-1 flex justify-between text-amber-700">
                      <span>Charge masuk {hourText(d.inHour)} (+{selBill.checkInChargePct}%)</span>
                      <span className="tabular-nums">{money(selBill.checkInChargeAmount)}</span>
                    </div>
                  )}
                  {selBill.checkOutChargeAmount > 0 && (
                    <div className="mt-1 flex justify-between text-amber-700">
                      <span>Charge keluar {hourText(d.outHour)} (+{selBill.checkOutChargePct}%)</span>
                      <span className="tabular-nums">{money(selBill.checkOutChargeAmount)}</span>
                    </div>
                  )}
                  {selPay && selPay.paidDp > 0 && (
                    <div className="mt-1 flex justify-between text-emerald-700">
                      <span>DP diterima</span>
                      <span className="tabular-nums">− {money(selPay.paidDp)}</span>
                    </div>
                  )}
                  <div className="mt-2 flex justify-between border-t border-[#ebe5dc] pt-2 font-semibold">
                    <span>{selRemaining === 0 ? "Lunas" : "Sisa tagihan"}</span>
                    <span className="tabular-nums">{money(selRemaining === 0 ? selBill.totalPrice : selRemaining)}</span>
                  </div>
                  <label className="mt-3 flex items-center gap-2 text-xs text-[#7a6f63]">
                    <input type="checkbox" checked={d.charge} onChange={(e) => setD({ ...d, charge: e.target.checked })} />
                    Terapkan charge jam masuk/keluar
                  </label>
                </div>
              )}

              {/* Bukti tersimpan */}
              {sel.payments?.some((p) => p.proofImage) && (
                <div className="flex gap-2">
                  {sel.payments
                    .filter((p) => p.proofImage)
                    .map((p) => (
                      <a key={p.type} href={p.proofImage!} target="_blank" rel="noreferrer" className="text-center">
                        <img src={p.proofImage!} alt={p.type} className="h-16 w-16 rounded-lg border object-cover" />
                        <span className="text-[10px] text-[#8a7f72]">{p.type === "DP" ? "DP" : "Pelunasan"}</span>
                      </a>
                    ))}
                </div>
              )}

              {/* AKSI: VERIFIKASI DP */}
              {sel.status === "WAITING_DP_VERIFICATION" && (
                <div className="space-y-2">
                  <button type="button" disabled={busy} onClick={() => act("VERIFY_DP")} className={`${primaryBtn} w-full`}>
                    Setujui DP {money(sel.dpAmount)}
                  </button>
                  <div className="flex gap-2">
                    <input value={d.reason} onChange={(e) => setD({ ...d, reason: e.target.value })} placeholder="Alasan tolak…" className={inputCls} />
                    <button type="button" disabled={busy} onClick={() => act("REJECT_DP", { notes: d.reason })} className="rounded-lg border border-red-200 px-3 text-sm text-red-600 hover:bg-red-50">
                      Tolak
                    </button>
                  </div>
                </div>
              )}

              {/* AKSI: CHECK-IN */}
              {sel.status === "CONFIRMED" && (() => {
                const liveRoom = rooms.find((r) => r.roomNumber === sel.room.roomNumber);
                const liveStatus = liveRoom?.status ?? sel.room.status ?? "VACANT";
                const roomId = liveRoom?.id ?? sel.room.id ?? "";
                const prevStay = reservations.find(
                  (r) =>
                    r.id !== sel.id &&
                    r.room.roomNumber === sel.room.roomNumber &&
                    r.status === "CHECKED_IN"
                );
                const isOccupiedOrMakeUp = liveStatus === "OCCUPIED" || liveStatus === "MAKE_UP_ROOM";
                return (
                  <div className="space-y-3 rounded-xl border border-[#efeae2] p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold">Check-in</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          liveStatus === "VACANT"
                            ? "bg-emerald-50 text-emerald-700"
                            : liveStatus === "MAKE_UP_ROOM"
                              ? "bg-sky-50 text-sky-800"
                              : "bg-amber-100 text-amber-900"
                        }`}
                      >
                        Kamar: {liveStatus === "VACANT" ? "Vacant (Siap)" : liveStatus === "CHECKED_OUT" ? "Checked Out (Perlu Dibersihkan)" : liveStatus === "MAKE_UP_ROOM" ? "Make Up Room" : "Occupied"}
                      </span>
                    </div>

                    {isOccupiedOrMakeUp && (
                      <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                        <p className="font-medium">
                          Kamar {sel.room.roomNumber} saat ini masih ditempati{prevStay ? ` oleh ${prevStay.user.name}` : " tamu sebelumnya"}.
                        </p>
                        <p className="text-amber-800">
                          Alur pergantian kamar: <strong>1. Check-out tamu sebelumnya</strong> → <strong>2. Bersihkan kamar (Vacant)</strong> → <strong>3. Check-in {sel.user.name}</strong>.
                        </p>
                        {prevStay && (
                          <button
                            type="button"
                            onClick={() => openDetail(prevStay.id)}
                            className="rounded-md bg-amber-800 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-900"
                          >
                            Buka reservasi {prevStay.user.name} untuk Check-Out →
                          </button>
                        )}
                      </div>
                    )}

                    {liveStatus === "CHECKED_OUT" && (
                      <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                        <p className="font-medium">
                          Tamu sebelumnya sudah keluar. Kamar {sel.room.roomNumber} berstatus Checked Out (sedang/perlu dibersihkan).
                        </p>
                        {roomId && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => markRoomCleaned(roomId, sel.room.roomNumber)}
                            className="rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                          >
                            ✓ Tandai Selesai Dibersihkan (Ubah ke Vacant)
                          </button>
                        )}
                      </div>
                    )}

                    <Field label="Jam masuk">
                      <HourSelect value={d.inHour} onChange={(v) => setD({ ...d, inHour: v })} pct={calcCheckInChargePct} />
                    </Field>
                    <Field label="Staf">
                      <StaffPicker list={staffList} value={d.inStaff} onChange={(v) => { setD({ ...d, inStaff: v }); rememberStaff(v); }} />
                    </Field>
                    {selRemaining > 0 && (
                      <Segmented
                        value={d.payNow ? "NOW" : "LATER"}
                        onChange={(v) => setD({ ...d, payNow: v === "NOW" })}
                        options={[["LATER", "Bayar saat check-out"], ["NOW", "Lunasi sekarang"]]}
                      />
                    )}
                    {d.payNow && selRemaining > 0 && (
                      <PaymentInput method={d.method} setMethod={(m) => setD({ ...d, method: m })} proof={d.proof} onFile={async (e) => { const p = await readProof(e); if (p) setD((x) => ({ ...x, proof: p })); }} />
                    )}
                    <button
                      type="button"
                      disabled={busy || liveStatus !== "VACANT"}
                      onClick={() =>
                        act("CHECK_IN", {
                          checkInHour: d.inHour,
                          payNow: d.payNow && selRemaining > 0,
                          method: d.payNow && selRemaining > 0 ? d.method : undefined,
                          proofImage: d.proof || null,
                        })
                      }
                      className={`${primaryBtn} w-full`}
                    >
                      {liveStatus === "VACANT"
                        ? `Check-in kamar ${sel.room.roomNumber} (Ubah ke Occupied)`
                        : `Menunggu kamar ${sel.room.roomNumber} siap (Vacant)`}
                    </button>
                  </div>
                );
              })()}

              {/* AKSI: CHECK-OUT */}
              {sel.status === "CHECKED_IN" && (
                <div className="space-y-3 rounded-xl border border-[#efeae2] p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold">Check-out</span>
                    <span className="text-xs text-[#8a7f72]">
                      Masuk {hourText(sel.checkInHour)} · <Staff name={sel.staffName} />
                    </span>
                  </div>

                  <Field label="Jam keluar">
                      <HourSelect value={d.outHour} onChange={(v) => setD({ ...d, outHour: v })} pct={calcCheckOutChargePct} />
                    </Field>
                    <Field label="Staf">
                      <StaffPicker list={staffList} value={d.outStaff} onChange={(v) => { setD({ ...d, outStaff: v }); rememberStaff(v); }} />
                    </Field>
                    {selRemaining > 0 && (
                      <PaymentInput method={d.method} setMethod={(m) => setD({ ...d, method: m })} proof={d.proof} onFile={async (e) => { const p = await readProof(e); if (p) setD((x) => ({ ...x, proof: p })); }} />
                    )}
                    <div className="flex gap-2">
                      {selRemaining > 0 && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => act("RECORD_SETTLEMENT", { method: d.method, proofImage: d.proof || null, checkInHour: d.inHour, checkOutHour: d.outHour })}
                          className={ghostBtn}
                        >
                          Lunas saja
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          act("CHECK_OUT", {
                            method: selRemaining > 0 ? d.method : undefined,
                            proofImage: d.proof || null,
                            checkInHour: d.inHour,
                            checkOutHour: d.outHour,
                          })
                        }
                        className={`${primaryBtn} flex-1`}
                      >
                        {selRemaining > 0 ? `Terima ${money(selRemaining)} & check-out` : "Check-out"}
                      </button>
                    </div>
                  </div>
                )}

              {/* Selesai: info staf & status kebersihan kamar */}
              {sel.status === "CHECKED_OUT" && (() => {
                const liveRoom = rooms.find((r) => r.roomNumber === sel.room.roomNumber);
                const liveStatus = liveRoom?.status ?? sel.room.status ?? "VACANT";
                const roomId = liveRoom?.id ?? sel.room.id ?? "";
                const nextArrival = reservations.find(
                  (r) =>
                    r.id !== sel.id &&
                    r.room.roomNumber === sel.room.roomNumber &&
                    r.status === "CONFIRMED" &&
                    r.checkIn.slice(0, 10) === sel.checkOut.slice(0, 10)
                );
                return (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3 text-sm">
                      <div>
                        <div className="text-xs text-[#8a7f72]">Masuk {hourText(sel.checkInHour)}</div>
                        <Staff name={sel.staffName} />
                      </div>
                      <div>
                        <div className="text-xs text-[#8a7f72]">Keluar {hourText(sel.checkOutHour)}</div>
                        <Staff name={sel.checkOutStaff} />
                      </div>
                    </div>
                    {liveStatus === "CHECKED_OUT" && roomId && (
                      <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                        <p>
                          Kamar {sel.room.roomNumber} saat ini berstatus <strong>Checked Out (perlu dibersihkan)</strong>.
                          {nextArrival && (
                            <> Tamu berikutnya (<strong>{nextArrival.user.name}</strong>) terjadwal masuk hari ini.</>
                          )}
                        </p>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => markRoomCleaned(roomId, sel.room.roomNumber)}
                          className="rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                        >
                          ✓ Selesai Dibersihkan (Ubah ke Vacant)
                        </button>
                      </div>
                    )}
                    {liveStatus === "VACANT" && nextArrival && (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                        <span>
                          Kamar sudah <strong>Vacant (Bersih)</strong>. Tamu berikutnya: <strong>{nextArrival.user.name}</strong>.
                        </span>
                        <button
                          type="button"
                          onClick={() => openDetail(nextArrival.id)}
                          className="shrink-0 rounded-md bg-emerald-700 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-800"
                        >
                          Proses Check-In →
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

              <Field label="Catatan">
                <input value={d.note} onChange={(e) => setD({ ...d, note: e.target.value })} placeholder="Opsional" className={inputCls} />
              </Field>
              <p className="text-[11px] text-[#b3a99c]">{sel.bookingCode}</p>
            </>
          )}
        </Modal>
      )}

      {/* ============ RESERVASI BARU ============ */}
      {newOpen && (
        <Modal
          title="Reservasi baru"
          onClose={() => !busy && setNewOpen(false)}
          footer={
            <div className="flex items-center justify-between gap-3">
              <div className="text-sm">
                <div className="text-xs text-[#8a7f72]">Total</div>
                <div className="font-semibold tabular-nums">{wBill ? money(wBill.totalPrice) : "—"}</div>
              </div>
              <button type="submit" form="new-res" disabled={busy} className={primaryBtn}>
                {busy ? "Menyimpan…" : arrival === "NOW" ? "Simpan & check-in" : "Simpan booking"}
              </button>
            </div>
          }
        >
          <form id="new-res" onSubmit={submitNew} className="space-y-4">
            {newError && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{newError}</p>}

            <Segmented
              value={arrival}
              onChange={(v) => {
                setArrival(v);
                if (v === "NOW") setW((x) => ({ ...x, checkIn: today, checkOut: x.checkOut <= today ? addDays(today, 1) : x.checkOut }));
              }}
              options={[["NOW", "Langsung check-in"], ["BOOKING", "Booking (masuk nanti)"]]}
            />

            {arrival === "NOW" && wRoom && wRoom.status !== "VACANT" && (
              <div className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <p>
                  Kamar {wRoom.roomNumber} saat ini berstatus{" "}
                  <strong>{wRoom.status === "OCCUPIED" ? "Occupied (masih ada tamu)" : "Checked Out (perlu dibersihkan)"}</strong>.
                  Untuk tamu yang baru akan masuk malam nanti setelah kamar siap, pilih mode <strong>Booking (masuk nanti)</strong> terlebih dahulu.
                </p>
                <button
                  type="button"
                  onClick={() => setArrival("BOOKING")}
                  className="rounded-md bg-amber-800 px-2.5 py-1 font-semibold text-white hover:bg-amber-900"
                >
                  Ubah ke Booking (masuk nanti)
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <Field label="Nama tamu">
                <input required value={w.guestName} onChange={(e) => setW({ ...w, guestName: e.target.value })} className={inputCls} />
              </Field>
              <Field label="No. HP">
                <input value={w.guestPhone} onChange={(e) => setW({ ...w, guestPhone: e.target.value })} className={inputCls} />
              </Field>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <Field label="Kamar">
                <select value={w.roomId} onChange={(e) => setW({ ...w, roomId: e.target.value })} className={inputCls}>
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id} disabled={r.status === "OUT_OF_ORDER"}>
                      {r.roomNumber} · {r.roomType.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Check-in">
                <input
                  type="date"
                  value={w.checkIn}
                  disabled={arrival === "NOW"}
                  onChange={(e) => setW({ ...w, checkIn: e.target.value, checkOut: w.checkOut <= e.target.value ? addDays(e.target.value, 1) : w.checkOut })}
                  className={`${inputCls} disabled:bg-[#f7f5f1]`}
                />
              </Field>
              <Field label="Check-out">
                <input type="date" min={addDays(w.checkIn, 1)} value={w.checkOut} onChange={(e) => setW({ ...w, checkOut: e.target.value })} className={inputCls} />
              </Field>
            </div>

            <Field label="Tipe Tarif (Rate)">
              <RatePicker
                basePrice={wRoom?.roomType.basePrice}
                value={w.rateType}
                onChange={(v) => setW({ ...w, rateType: v })}
              />
            </Field>

            <Field label="Staf">
              <StaffPicker list={staffList} value={w.staffName} onChange={(v) => setW({ ...w, staffName: v })} />
            </Field>

            <Field label="Pembayaran">
              <Segmented
                value={payOpt}
                onChange={setPayOpt}
                options={
                  arrival === "NOW"
                    ? [["LATER", "Bayar saat check-out"], ["PAID", "Lunas sekarang"]]
                    : [["LATER", "Tanpa DP"], ["PAID", "Sudah DP"]]
                }
              />
            </Field>
            {payOpt === "PAID" && (
              <PaymentInput method={w.method} setMethod={(m) => setW({ ...w, method: m })} proof={w.proof} onFile={async (e) => { const p = await readProof(e); if (p) setW((x) => ({ ...x, proof: p })); }} />
            )}

            <button type="button" onClick={() => setShowMore((s) => !s)} className="text-xs font-medium text-[#8a6d4b] hover:underline">
              {showMore ? "− Sembunyikan detail" : "+ Jam masuk, PIC, catatan"}
            </button>

            {showMore && (
              <div className="space-y-3 rounded-xl bg-[#faf8f4] p-3">
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Jam masuk">
                    <HourSelect value={w.checkInHour} onChange={(v) => setW({ ...w, checkInHour: v })} pct={calcCheckInChargePct} />
                  </Field>
                  <Field label="Jumlah tamu">
                    <input type="number" min={1} value={w.guestCount} onChange={(e) => setW({ ...w, guestCount: Number(e.target.value) })} className={inputCls} />
                  </Field>
                  <Field label="PIC">
                    <input value={w.pic} onChange={(e) => setW({ ...w, pic: e.target.value })} className={inputCls} />
                  </Field>
                  <Field label="Kategori">
                    <select value={w.guestCategory} onChange={(e) => setW({ ...w, guestCategory: e.target.value })} className={inputCls}>
                      <option>Tamu Luar</option>
                      <option>Tamu Dalam</option>
                    </select>
                  </Field>
                </div>
                <Field label="Catatan">
                  <input value={w.notes} onChange={(e) => setW({ ...w, notes: e.target.value })} className={inputCls} />
                </Field>
                <label className="flex items-center gap-2 text-xs text-[#7a6f63]">
                  <input type="checkbox" checked={w.applyCharge} onChange={(e) => setW({ ...w, applyCharge: e.target.checked })} />
                  Terapkan charge jam masuk
                </label>
              </div>
            )}

            {wBill && wBill.checkInChargeAmount > 0 && (
              <p className="text-xs text-amber-700">
                Termasuk charge masuk {hourText(w.checkInHour)} (+{wBill.checkInChargePct}% = {money(wBill.checkInChargeAmount)})
              </p>
            )}
          </form>
        </Modal>
      )}

      {/* ============ EDIT ============ */}
      {editOpen && (
        <Modal
          title="Edit reservasi"
          subtitle={edit.bookingCode}
          onClose={() => !busy && setEditOpen(false)}
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditOpen(false)} className={ghostBtn}>
                Batal
              </button>
              <button type="submit" form="edit-res" disabled={busy} className={primaryBtn}>
                Simpan
              </button>
            </div>
          }
        >
          <form id="edit-res" onSubmit={submitEdit} className="space-y-3">
            {editError && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{editError}</p>}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Nama tamu">
                <input required value={edit.guestName} onChange={(e) => setEdit({ ...edit, guestName: e.target.value })} className={inputCls} />
              </Field>
              <Field label="No. HP">
                <input value={edit.guestPhone} onChange={(e) => setEdit({ ...edit, guestPhone: e.target.value })} className={inputCls} />
              </Field>
              <Field label="PIC">
                <input value={edit.pic} onChange={(e) => setEdit({ ...edit, pic: e.target.value })} className={inputCls} />
              </Field>
              <Field label="Kategori">
                <select value={edit.guestCategory} onChange={(e) => setEdit({ ...edit, guestCategory: e.target.value })} className={inputCls}>
                  <option>Tamu Luar</option>
                  <option>Tamu Dalam</option>
                </select>
              </Field>
            </div>

            <Field label="Tipe Tarif (Rate)">
              <RatePicker
                basePrice={rooms.find((r) => r.id === edit.roomId)?.roomType.basePrice}
                value={edit.rateType}
                onChange={(v) => setEdit({ ...edit, rateType: v })}
              />
            </Field>

            {edit.status !== "CHECKED_OUT" && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Kamar">
                  <select value={edit.roomId} onChange={(e) => setEdit({ ...edit, roomId: e.target.value })} className={inputCls}>
                    {rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.roomNumber} · {r.roomType.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Jumlah tamu">
                  <input type="number" min={1} value={edit.guestCount} onChange={(e) => setEdit({ ...edit, guestCount: Number(e.target.value) })} className={inputCls} />
                </Field>
                <Field label="Check-in">
                  <input type="date" value={edit.checkIn} onChange={(e) => setEdit({ ...edit, checkIn: e.target.value })} className={inputCls} />
                </Field>
                <Field label="Check-out">
                  <input type="date" value={edit.checkOut} onChange={(e) => setEdit({ ...edit, checkOut: e.target.value })} className={inputCls} />
                </Field>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <Field label="Jam masuk">
                <HourSelect allowEmpty value={edit.checkInHour} onChange={(v) => setEdit({ ...edit, checkInHour: v })} pct={calcCheckInChargePct} />
              </Field>
              <Field label="Jam keluar">
                <HourSelect allowEmpty value={edit.checkOutHour} onChange={(v) => setEdit({ ...edit, checkOutHour: v })} pct={calcCheckOutChargePct} />
              </Field>
              <Field label="Staf check-in">
                <select value={edit.staffName} onChange={(e) => setEdit({ ...edit, staffName: e.target.value })} className={inputCls}>
                  <option value="">—</option>
                  {staffList.map((s) => <option key={s}>{s}</option>)}
                </select>
              </Field>
              <Field label="Staf check-out">
                <select value={edit.checkOutStaff} onChange={(e) => setEdit({ ...edit, checkOutStaff: e.target.value })} className={inputCls}>
                  <option value="">—</option>
                  {staffList.map((s) => <option key={s}>{s}</option>)}
                </select>
              </Field>
            </div>
            <label className="flex items-center gap-2 text-xs text-[#7a6f63]">
              <input type="checkbox" checked={edit.applyCharge} onChange={(e) => setEdit({ ...edit, applyCharge: e.target.checked })} />
              Terapkan charge jam masuk/keluar
            </label>
            <Field label="Catatan">
              <input value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} className={inputCls} />
            </Field>
          </form>
        </Modal>
      )}

      {/* ============ STAF ============ */}
      {staffOpen && (
        <Modal title="Staf resepsionis" subtitle="Setiap staf punya warna sendiri" onClose={() => setStaffOpen(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const n = newStaff.trim();
              if (!n || staffList.some((s) => s.toLowerCase() === n.toLowerCase())) return;
              setNewStaff("");
              saveStaff([...staffList, n]);
            }}
            className="flex gap-2"
          >
            <input value={newStaff} onChange={(e) => setNewStaff(e.target.value)} placeholder="Nama staf baru" className={inputCls} />
            <button type="submit" className={primaryBtn}>
              Tambah
            </button>
          </form>
          <ul className="divide-y divide-[#f4f0ea]">
            {staffList.map((n) => (
              <li key={n} className="flex items-center justify-between py-2.5">
                <span className="flex items-center gap-2">
                  <Staff name={n} />
                  {activeStaff === n && <span className="text-[11px] text-[#a39889]">· shift aktif</span>}
                </span>
                <span className="flex gap-3 text-xs">
                  {activeStaff !== n && (
                    <button type="button" onClick={() => rememberStaff(n)} className="text-[#7a6f63] hover:underline">
                      Jadikan shift
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={staffList.length <= 1}
                    onClick={() => confirm(`Hapus ${n}?`) && saveStaff(staffList.filter((s) => s !== n))}
                    className="text-red-600 hover:underline disabled:opacity-30"
                  >
                    Hapus
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </Modal>
      )}

    </main>
  );
}
