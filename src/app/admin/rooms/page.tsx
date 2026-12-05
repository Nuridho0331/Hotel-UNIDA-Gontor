"use client";

/* eslint-disable @next/next/no-img-element */

import {
  FormEvent,
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useSession } from "next-auth/react";
import { RATE_TYPES, applyRateType } from "../../../../lib/rates";

// =====================================================================
// TIPE DATA
// =====================================================================

type RoomStatus =
  | "VACANT"
  | "OCCUPIED"
  | "MAKE_UP_ROOM"
  | "CHECKED_OUT"
  | "OUT_OF_ORDER";

type StatusFilter = "ALL" | RoomStatus;
type MainTab = "ROOMS" | "TYPES" | "AMENITIES";

type Amenity = {
  id: string;
  name: string;
  _count?: {
    roomTypes: number;
  };
};

type RoomType = {
  id: string;
  name: string;
  description: string;
  capacity: number;
  basePrice: number;
  image: string | null;
  _count?: {
    rooms: number;
  };
  amenities?: Array<{
    amenity: {
      id: string;
      name: string;
    };
  }>;
};

type ActiveStay = {
  id: string;
  bookingCode: string;
  checkIn: string;
  checkOut: string;
  user: {
    name: string;
  };
};

type Room = {
  id: string;
  roomNumber: string;
  floor: string | null;
  status: RoomStatus;
  roomType: {
    id: string;
    name: string;
    capacity: number;
    basePrice: number;
  };
  reservations?: ActiveStay[];
};

// =====================================================================
// HELPER & KOMPONEN KECIL (SENADA DENGAN HALAMAN RESERVASI)
// =====================================================================

const money = (value: number) =>
  "Rp " + new Intl.NumberFormat("id-ID").format(Math.round(value));

const inputCls =
  "w-full rounded-lg border border-[#e2dbd0] bg-white px-3 py-2 text-sm outline-none transition focus:border-[#382d22] focus:ring-2 focus:ring-[#382d22]/10";
const primaryBtn =
  "rounded-lg bg-[#382d22] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#4b3d2f] disabled:opacity-50";
const ghostBtn =
  "rounded-lg border border-[#e2dbd0] bg-white px-3 py-1.5 text-xs font-medium text-[#4b3e32] transition hover:bg-[#f6f3ee] disabled:opacity-50";

const STATUS_META: Record<
  RoomStatus,
  { label: string; dot: string; badge: string }
> = {
  VACANT: {
    label: "Vacant",
    dot: "bg-emerald-500",
    badge: "bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-200",
  },
  OCCUPIED: {
    label: "Occupied",
    dot: "bg-[#382d22]",
    badge: "bg-[#382d22] text-white",
  },
  MAKE_UP_ROOM: {
    label: "Make Up Room",
    dot: "bg-sky-500",
    badge: "bg-sky-50 text-sky-800 ring-1 ring-inset ring-sky-200",
  },
  CHECKED_OUT: {
    label: "Checked Out",
    dot: "bg-amber-500",
    badge: "bg-amber-50 text-amber-900 ring-1 ring-inset ring-amber-300",
  },
  OUT_OF_ORDER: {
    label: "Out of Order",
    dot: "bg-red-500",
    badge: "bg-red-50 text-red-700 ring-1 ring-inset ring-red-200",
  },
};

function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-lg flex-col rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#efeae2] px-5 py-4">
          <div>
            <div className="text-base font-semibold text-[#241d17]">{title}</div>
            {subtitle && (
              <div className="mt-0.5 text-xs text-[#8a7f72]">{subtitle}</div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-2 py-1 text-lg leading-none text-[#9a8f82] hover:bg-[#f4f1ec]"
          >
            ×
          </button>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {children}
        </div>
        {footer && (
          <div className="border-t border-[#efeae2] px-5 py-3">{footer}</div>
        )}
      </div>
    </div>
  );
}

// =====================================================================
// HALAMAN UTAMA MANAJEMEN KAMAR TERPADU
// =====================================================================

export default function RoomsPage() {
  const { data: session } = useSession();
  const role = session?.user?.role;
  const isKaryawan = role === "KARYAWAN";
  const isAdmin = role === "ADMIN";

  const [tab, setTab] = useState<MainTab>("ROOMS");
  const [rooms, setRooms] = useState<Room[]>([]);
  const [roomTypes, setRoomTypes] = useState<RoomType[]>([]);
  const [amenities, setAmenities] = useState<Amenity[]>([]);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ ok: boolean; msg: string } | null>(null);
  const [quickBusyId, setQuickBusyId] = useState<string | null>(null);

  // Modal Unit Kamar
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [roomForm, setRoomForm] = useState({
    roomNumber: "",
    floor: "",
    roomTypeId: "",
    status: "VACANT" as RoomStatus,
  });
  const [roomBusy, setRoomBusy] = useState(false);
  const [roomModalError, setRoomModalError] = useState("");

  // Modal Tipe Kamar
  const [typeModalOpen, setTypeModalOpen] = useState(false);
  const [editingTypeId, setEditingTypeId] = useState<string | null>(null);
  const [typeForm, setTypeForm] = useState({
    name: "",
    description: "",
    capacity: "2",
    basePrice: "",
    image: "",
    amenityIds: [] as string[],
  });
  const [typeBusy, setTypeBusy] = useState(false);
  const [typeModalError, setTypeModalError] = useState("");

  // Form Fasilitas
  const [amenityName, setAmenityName] = useState("");
  const [editingAmenityId, setEditingAmenityId] = useState<string | null>(null);
  const [amenityBusy, setAmenityBusy] = useState(false);

  function notify(ok: boolean, msg: string) {
    setToast({ ok, msg });
    window.setTimeout(() => setToast(null), 4000);
  }

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const [rmRes, rtRes, amRes] = await Promise.all([
        fetch("/api/admin/rooms", { cache: "no-store" }),
        fetch("/api/admin/room-types", { cache: "no-store" }).catch(() => null),
        fetch("/api/admin/amenities", { cache: "no-store" }).catch(() => null),
      ]);

      if (rmRes.ok) {
        const rmData = await rmRes.json();
        if (Array.isArray(rmData)) setRooms(rmData);
      }
      if (rtRes?.ok) {
        const rtData = await rtRes.json();
        if (Array.isArray(rtData)) setRoomTypes(rtData);
      }
      if (amRes?.ok) {
        const amData = await amRes.json();
        if (Array.isArray(amData)) setAmenities(amData);
      }
    } catch {
      notify(false, "Gagal memuat data kamar.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Dijalankan setelah render (bukan sinkron di dalam effect)
    const t = window.setTimeout(() => void loadData(), 0);
    return () => window.clearTimeout(t);
  }, [loadData]);

  // -------------------------------------------------------------------
  // STATISTIK & FILTER UNIT KAMAR
  // -------------------------------------------------------------------

  const counts = useMemo(() => {
    const count = (s: RoomStatus) => rooms.filter((r) => r.status === s).length;
    return {
      all: rooms.length,
      vacant: count("VACANT"),
      occupied: count("OCCUPIED"),
      makeUpRoom: count("MAKE_UP_ROOM"),
      checkedOut: count("CHECKED_OUT"),
      outOfOrder: count("OUT_OF_ORDER"),
    };
  }, [rooms]);

  const filteredRooms = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rooms.filter((r) => {
      if (statusFilter !== "ALL" && r.status !== statusFilter) return false;
      if (!q) return true;
      const guestName = r.reservations?.[0]?.user.name ?? "";
      return [r.roomNumber, r.roomType.name, r.floor, guestName].some((v) =>
        (v ?? "").toLowerCase().includes(q)
      );
    });
  }, [rooms, statusFilter, search]);

  // -------------------------------------------------------------------
  // AKSI UNIT KAMAR
  // -------------------------------------------------------------------

  function openNewRoom() {
    setEditingRoomId(null);
    setRoomModalError("");
    setRoomForm({
      roomNumber: "",
      floor: "",
      roomTypeId: roomTypes[0]?.id ?? "",
      status: "VACANT",
    });
    setRoomModalOpen(true);
  }

  function openEditRoom(room: Room) {
    setEditingRoomId(room.id);
    setRoomModalError("");
    setRoomForm({
      roomNumber: room.roomNumber,
      floor: room.floor ?? "",
      roomTypeId: room.roomType.id,
      status: room.status,
    });
    setRoomModalOpen(true);
  }

  async function submitRoom(e: FormEvent) {
    e.preventDefault();
    setRoomBusy(true);
    setRoomModalError("");
    try {
      const url = editingRoomId
        ? `/api/admin/rooms/${editingRoomId}`
        : "/api/admin/rooms";
      const res = await fetch(url, {
        method: editingRoomId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(roomForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Gagal menyimpan kamar.");
      notify(true, data.message || "Data kamar berhasil disimpan.");
      setRoomModalOpen(false);
      await loadData();
    } catch (err) {
      setRoomModalError(
        err instanceof Error ? err.message : "Gagal menyimpan kamar."
      );
    } finally {
      setRoomBusy(false);
    }
  }

  async function quickUpdateStatus(
    room: Room,
    nextStatus: RoomStatus,
    finishCleaning = false
  ) {
    setQuickBusyId(room.id);
    try {
      const res = await fetch(`/api/admin/rooms/${room.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          finishCleaning,
          onlyStatus: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Gagal mengubah status.");
      notify(true, data.message || `Status kamar ${room.roomNumber} diperbarui.`);
      await loadData();
    } catch (err) {
      notify(
        false,
        err instanceof Error ? err.message : "Gagal mengubah status kamar."
      );
    } finally {
      setQuickBusyId(null);
    }
  }

  async function deleteRoom(room: Room) {
    if (!window.confirm(`Hapus unit kamar ${room.roomNumber}?`)) return;
    try {
      const res = await fetch(`/api/admin/rooms/${room.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Gagal menghapus kamar.");
      notify(true, "Unit kamar berhasil dihapus.");
      await loadData();
    } catch (err) {
      notify(
        false,
        err instanceof Error ? err.message : "Gagal menghapus unit kamar."
      );
    }
  }

  // -------------------------------------------------------------------
  // AKSI TIPE KAMAR & HARGA + FASILITAS
  // -------------------------------------------------------------------

  function openNewType() {
    setEditingTypeId(null);
    setTypeModalError("");
    setTypeForm({
      name: "",
      description: "",
      capacity: "2",
      basePrice: "",
      image: "",
      amenityIds: [],
    });
    setTypeModalOpen(true);
  }

  function openEditType(rt: RoomType) {
    setEditingTypeId(rt.id);
    setTypeModalError("");
    setTypeForm({
      name: rt.name,
      description: rt.description,
      capacity: String(rt.capacity),
      basePrice: String(rt.basePrice),
      image: rt.image ?? "",
      amenityIds: rt.amenities?.map((a) => a.amenity.id) ?? [],
    });
    setTypeModalOpen(true);
  }

  function toggleTypeAmenity(id: string) {
    setTypeForm((cur) => ({
      ...cur,
      amenityIds: cur.amenityIds.includes(id)
        ? cur.amenityIds.filter((x) => x !== id)
        : [...cur.amenityIds, id],
    }));
  }

  async function submitType(e: FormEvent) {
    e.preventDefault();
    setTypeBusy(true);
    setTypeModalError("");
    try {
      const url = editingTypeId
        ? `/api/admin/room-types/${editingTypeId}`
        : "/api/admin/room-types";
      const res = await fetch(url, {
        method: editingTypeId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: typeForm.name,
          description: typeForm.description,
          capacity: Number(typeForm.capacity),
          basePrice: Number(typeForm.basePrice),
          image: typeForm.image,
          amenityIds: typeForm.amenityIds,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Gagal menyimpan tipe kamar.");
      notify(true, data.message || "Tipe kamar berhasil disimpan.");
      setTypeModalOpen(false);
      await loadData();
    } catch (err) {
      setTypeModalError(
        err instanceof Error ? err.message : "Gagal menyimpan tipe kamar."
      );
    } finally {
      setTypeBusy(false);
    }
  }

  async function deleteType(rt: RoomType) {
    if (!window.confirm(`Hapus tipe kamar "${rt.name}"?`)) return;
    try {
      const res = await fetch(`/api/admin/room-types/${rt.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Gagal menghapus tipe kamar.");
      notify(true, "Tipe kamar berhasil dihapus.");
      await loadData();
    } catch (err) {
      notify(
        false,
        err instanceof Error ? err.message : "Gagal menghapus tipe kamar."
      );
    }
  }

  // -------------------------------------------------------------------
  // AKSI MASTER FASILITAS
  // -------------------------------------------------------------------

  async function submitAmenity(e: FormEvent) {
    e.preventDefault();
    if (!amenityName.trim()) return;
    setAmenityBusy(true);
    try {
      const url = editingAmenityId
        ? `/api/admin/amenities/${editingAmenityId}`
        : "/api/admin/amenities";
      const res = await fetch(url, {
        method: editingAmenityId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: amenityName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Gagal menyimpan fasilitas.");
      notify(
        true,
        editingAmenityId
          ? "Fasilitas berhasil diperbarui."
          : "Fasilitas baru ditambahkan."
      );
      setAmenityName("");
      setEditingAmenityId(null);
      await loadData();
    } catch (err) {
      notify(
        false,
        err instanceof Error ? err.message : "Gagal menyimpan fasilitas."
      );
    } finally {
      setAmenityBusy(false);
    }
  }

  async function deleteAmenity(am: Amenity) {
    if (!window.confirm(`Hapus fasilitas "${am.name}"?`)) return;
    try {
      const res = await fetch(`/api/admin/amenities/${am.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Gagal menghapus fasilitas.");
      notify(true, "Fasilitas berhasil dihapus.");
      if (editingAmenityId === am.id) {
        setEditingAmenityId(null);
        setAmenityName("");
      }
      await loadData();
    } catch (err) {
      notify(
        false,
        err instanceof Error ? err.message : "Gagal menghapus fasilitas."
      );
    }
  }

  // -------------------------------------------------------------------
  // RENDER
  // -------------------------------------------------------------------

  return (
    <main className="min-h-screen bg-[#f7f5f1] px-4 pb-16 pt-24 text-[#241d17] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1400px] space-y-5">
        {/* HEADER */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              {isKaryawan ? "Status Kamar" : "Kamar"}
            </h1>
            <p className="mt-0.5 text-sm text-[#8a7f72]">
              {counts.vacant} siap huni · {counts.occupied} terisi
              {counts.makeUpRoom > 0 ? ` · ${counts.makeUpRoom} make up room` : ""}
              {counts.checkedOut > 0 ? ` · ${counts.checkedOut} perlu dibersihkan` : ""}
            </p>
          </div>

          {isAdmin && (
            <div className="flex items-center gap-2">
              {tab === "ROOMS" && (
                <button type="button" onClick={openNewRoom} className={primaryBtn}>
                  + Tambah Kamar
                </button>
              )}
              {tab === "TYPES" && (
                <button type="button" onClick={openNewType} className={primaryBtn}>
                  + Tambah Tipe Kamar
                </button>
              )}
            </div>
          )}
        </header>

        {/* TOOLBAR: SUB-TABS (UNTUK ADMIN) + PENCARIAN */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#ebe5dc] bg-white p-2">
          {isAdmin ? (
            <div className="flex rounded-lg bg-[#f1ede6] p-0.5">
              {(
                [
                  ["ROOMS", "Unit & Status Kamar", rooms.length],
                  ["TYPES", "Tipe Kamar & Harga", roomTypes.length],
                  ["AMENITIES", "Fasilitas", amenities.length],
                ] as [MainTab, string, number][]
              ).map(([k, l, cnt]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTab(k)}
                  className={`flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-sm font-medium transition ${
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
          ) : (
            <div className="px-2 text-xs font-medium text-[#7a6f63]">
              Pilih kamar yang selesai dibersihkan untuk mengubah statusnya
            </div>
          )}

          {tab === "ROOMS" && (
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nomor kamar, tipe, tamu…"
              className="ml-auto min-w-[200px] flex-1 rounded-lg bg-[#f7f5f1] px-3 py-2 text-sm outline-none focus:bg-white focus:ring-2 focus:ring-[#382d22]/10 sm:max-w-xs"
            />
          )}
        </div>

        {loading ? (
          <div className="rounded-xl border border-[#ebe5dc] bg-white p-12 text-center text-sm text-[#8a7f72]">
            Memuat data…
          </div>
        ) : tab === "ROOMS" ? (
          /* =============================================================
             TAB 1: UNIT & STATUS KAMAR (FULL WIDTH, CLEAN)
             ============================================================= */
          <>
            {/* 5 KARTU FILTER STATUS */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {(
                [
                  ["VACANT", "Vacant Room", counts.vacant, "border-emerald-500 bg-emerald-50/60"],
                  ["OCCUPIED", "Occupied", counts.occupied, "border-[#382d22] bg-stone-100"],
                  ["MAKE_UP_ROOM", "Make Up Room", counts.makeUpRoom, "border-sky-500 bg-sky-50/70"],
                  ["CHECKED_OUT", "Checked Out", counts.checkedOut, "border-amber-500 bg-amber-50/70"],
                  ["OUT_OF_ORDER", "Out of Order", counts.outOfOrder, "border-red-400 bg-red-50/70"],
                ] as [RoomStatus, string, number, string][]
              ).map(([st, label, count, activeCls]) => {
                const active = statusFilter === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(active ? "ALL" : st)}
                    className={`rounded-xl border p-4 text-left transition ${
                      active
                        ? `${activeCls} ring-1 ring-[#382d22]/20`
                        : "border-[#ebe5dc] bg-white hover:bg-[#faf8f4]"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-2 text-xs font-medium text-[#7a6f63]">
                        <span className={`h-2 w-2 rounded-full ${STATUS_META[st].dot}`} />
                        {label}
                      </span>
                      {active && (
                        <span className="text-[10px] font-semibold text-[#7a6f63]">
                          Reset ×
                        </span>
                      )}
                    </div>
                    <p className="mt-1.5 text-2xl font-semibold tabular-nums">{count}</p>
                  </button>
                );
              })}
            </div>

            {/* TABEL UNIT KAMAR LEBAR PENUH */}
            <section className="overflow-hidden rounded-xl border border-[#ebe5dc] bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#efeae2] px-4 py-3">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ["ALL", `Semua (${counts.all})`],
                      ["VACANT", `Vacant (${counts.vacant})`],
                      ["OCCUPIED", `Occupied (${counts.occupied})`],
                      ["MAKE_UP_ROOM", `Make Up Room (${counts.makeUpRoom})`],
                      ["CHECKED_OUT", `Checked Out (${counts.checkedOut})`],
                      ["OUT_OF_ORDER", `Out of Order (${counts.outOfOrder})`],
                    ] as [StatusFilter, string][]
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setStatusFilter(key)}
                      className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                        statusFilter === key
                          ? "bg-[#382d22] text-white"
                          : "bg-[#f4f1ec] text-[#6b6157] hover:bg-[#ebe5dc]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <span className="text-xs text-[#8a7f72]">
                  Menampilkan {filteredRooms.length} kamar
                </span>
              </div>

              {filteredRooms.length === 0 ? (
                <p className="p-12 text-center text-sm text-[#8a7f72]">
                  Tidak ada unit kamar pada filter ini.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-sm">
                    <thead className="border-b border-[#efeae2] bg-[#faf8f4] text-xs text-[#8a7f72]">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Kamar</th>
                        <th className="px-3 py-2.5 font-medium">Tipe</th>
                        <th className="px-3 py-2.5 font-medium">Lantai</th>
                        <th className="px-3 py-2.5 font-medium">Status & Tamu</th>
                        <th className="px-4 py-2.5 text-right font-medium">Aksi Cepat</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f4f0ea]">
                      {filteredRooms.map((room) => {
                        const isQuickBusy = quickBusyId === room.id;
                        const activeStay = room.reservations?.[0] ?? null;
                        const meta = STATUS_META[room.status] ?? STATUS_META.OUT_OF_ORDER;

                        return (
                          <tr key={room.id} className="hover:bg-[#faf8f4]">
                            <td className="px-4 py-3 font-semibold text-[#241d17]">
                              {room.roomNumber}
                            </td>
                            <td className="px-3 py-3 font-medium">
                              {room.roomType.name}
                            </td>
                            <td className="px-3 py-3 text-[#7a6f63]">
                              {room.floor || "—"}
                            </td>
                            <td className="px-3 py-3">
                              <span
                                className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${meta.badge}`}
                              >
                                {meta.label}
                              </span>
                              {activeStay && (
                                <div className="mt-1 text-xs font-medium text-[#5b4f43]">
                                  {activeStay.user.name}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex flex-wrap items-center justify-end gap-1.5">
                                {room.status === "CHECKED_OUT" && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={isQuickBusy}
                                      onClick={() =>
                                        void quickUpdateStatus(
                                          room,
                                          activeStay ? "OCCUPIED" : "VACANT",
                                          true
                                        )
                                      }
                                      className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                                    >
                                      {activeStay ? "Set Occupied" : "✓ Set Vacant"}
                                    </button>
                                    {!activeStay && (
                                      <button
                                        type="button"
                                        disabled={isQuickBusy}
                                        onClick={() =>
                                          void quickUpdateStatus(room, "OUT_OF_ORDER")
                                        }
                                        className={ghostBtn}
                                      >
                                        Out of Order
                                      </button>
                                    )}
                                  </>
                                )}

                                {room.status === "VACANT" && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={isQuickBusy}
                                      onClick={() =>
                                        void quickUpdateStatus(room, "CHECKED_OUT")
                                      }
                                      className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                                    >
                                      Checked Out
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isQuickBusy}
                                      onClick={() =>
                                        void quickUpdateStatus(room, "OUT_OF_ORDER")
                                      }
                                      className={ghostBtn}
                                    >
                                      Out of Order
                                    </button>
                                  </>
                                )}

                                {room.status === "OCCUPIED" && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={isQuickBusy}
                                      onClick={() =>
                                        void quickUpdateStatus(room, "MAKE_UP_ROOM")
                                      }
                                      className="rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1.5 text-xs font-medium text-sky-900 hover:bg-sky-100 disabled:opacity-50"
                                    >
                                      Make Up Room
                                    </button>
                                    {!activeStay && (
                                      <button
                                        type="button"
                                        disabled={isQuickBusy}
                                        onClick={() =>
                                          void quickUpdateStatus(room, "CHECKED_OUT")
                                        }
                                        className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                                      >
                                        Checked Out
                                      </button>
                                    )}
                                  </>
                                )}

                                {room.status === "MAKE_UP_ROOM" && (
                                  <button
                                    type="button"
                                    disabled={isQuickBusy}
                                    onClick={() =>
                                      void quickUpdateStatus(room, "OCCUPIED", true)
                                    }
                                    className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                                  >
                                    ✓ Selesai Dibersihkan (Occupied)
                                  </button>
                                )}

                                {room.status === "OUT_OF_ORDER" && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={isQuickBusy}
                                      onClick={() => void quickUpdateStatus(room, "VACANT")}
                                      className="rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                                    >
                                      Set Vacant
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isQuickBusy}
                                      onClick={() =>
                                        void quickUpdateStatus(room, "CHECKED_OUT")
                                      }
                                      className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                                    >
                                      Checked Out
                                    </button>
                                  </>
                                )}

                                {isAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => void deleteRoom(room)}
                                    className="rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
                                  >
                                    Hapus
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        ) : tab === "TYPES" && isAdmin ? (
          /* =============================================================
             TAB 2: TIPE KAMAR, HARGA 5 RATE, & CHECKLIST FASILITAS
             ============================================================= */
          <section className="grid gap-4 md:grid-cols-2">
            {roomTypes.length === 0 ? (
              <div className="col-span-full rounded-xl border border-[#ebe5dc] bg-white p-12 text-center text-sm text-[#8a7f72]">
                Belum ada tipe kamar. Klik <strong>+ Tambah Tipe Kamar</strong> di kanan atas.
              </div>
            ) : (
              roomTypes.map((rt) => {
                const assignedAmenities =
                  rt.amenities?.map((a) => a.amenity) ?? [];
                return (
                  <div
                    key={rt.id}
                    className="flex flex-col justify-between rounded-xl border border-[#ebe5dc] bg-white p-5"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          {rt.image && (
                            <img
                              src={rt.image}
                              alt={rt.name}
                              className="h-14 w-16 rounded-lg border border-[#ebe5dc] object-cover"
                            />
                          )}
                          <div>
                            <h2 className="text-lg font-semibold text-[#241d17]">
                              {rt.name}
                            </h2>
                            <p className="text-xs text-[#8a7f72]">
                              Kapasitas {rt.capacity} tamu · {rt._count?.rooms ?? 0} unit kamar
                            </p>
                          </div>
                        </div>

                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditType(rt)}
                            className={ghostBtn}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteType(rt)}
                            className="rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
                          >
                            Hapus
                          </button>
                        </div>
                      </div>

                      <p className="mt-3 text-xs leading-relaxed text-[#6b6157]">
                        {rt.description}
                      </p>

                      {/* 5 Rate Preview */}
                      <div className="mt-4 rounded-xl bg-[#faf8f4] p-3">
                        <div className="flex items-baseline justify-between border-b border-[#ebe5dc] pb-2">
                          <span className="text-xs font-medium text-[#7a6f63]">
                            Reguler Rate (Harga Dasar)
                          </span>
                          <span className="text-base font-bold text-[#241d17] tabular-nums">
                            {money(rt.basePrice)}
                            <span className="text-xs font-normal text-[#8a7f72]">/mlm</span>
                          </span>
                        </div>
                        <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                          {RATE_TYPES.filter((r) => r.key !== "REGULER").map((r) => (
                            <div
                              key={r.key}
                              className="flex items-center justify-between rounded-md bg-white px-2.5 py-1.5 border border-[#efeae2]"
                            >
                              <span className="text-[#7a6f63]">
                                {r.label.replace(" Rate", "")}{" "}
                                <span className="text-[10px]">({r.hint})</span>
                              </span>
                              <strong className="tabular-nums text-[#241d17]">
                                {money(applyRateType(rt.basePrice, r.key))}
                              </strong>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Fasilitas pada tipe kamar ini */}
                      <div className="mt-3">
                        <span className="text-[11px] font-medium text-[#8a7f72]">
                          Fasilitas ({assignedAmenities.length}):
                        </span>
                        {assignedAmenities.length === 0 ? (
                          <p className="mt-1 text-xs text-[#b3a99c]">
                            Belum ada fasilitas dipilih. Klik Edit untuk mencentang fasilitas.
                          </p>
                        ) : (
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {assignedAmenities.map((am) => (
                              <span
                                key={am.id}
                                className="rounded-full bg-[#f1ede6] px-2.5 py-0.5 text-xs font-medium text-[#4b3e32]"
                              >
                                {am.name}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </section>
        ) : (
          /* =============================================================
             TAB 3: MASTER FASILITAS
             ============================================================= */
          <div className="grid gap-5 lg:grid-cols-[360px_1fr]">
            <section className="h-fit rounded-xl border border-[#ebe5dc] bg-white p-5">
              <h2 className="text-base font-semibold">
                {editingAmenityId ? "Edit Fasilitas" : "Tambah Fasilitas"}
              </h2>
              <p className="mt-0.5 text-xs text-[#8a7f72]">
                Fasilitas yang ditambahkan di sini dapat dicentang pada setiap Tipe Kamar.
              </p>
              <form onSubmit={submitAmenity} className="mt-4 space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#7a6f63]">
                    Nama Fasilitas
                  </label>
                  <input
                    required
                    value={amenityName}
                    onChange={(e) => setAmenityName(e.target.value)}
                    placeholder="Contoh: Smart TV, Wi-Fi, Air Panas…"
                    className={inputCls}
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={amenityBusy}
                    className={`${primaryBtn} flex-1`}
                  >
                    {amenityBusy
                      ? "Menyimpan…"
                      : editingAmenityId
                        ? "Simpan Perubahan"
                        : "+ Tambah Fasilitas"}
                  </button>
                  {editingAmenityId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingAmenityId(null);
                        setAmenityName("");
                      }}
                      className={ghostBtn}
                    >
                      Batal
                    </button>
                  )}
                </div>
              </form>
            </section>

            <section className="overflow-hidden rounded-xl border border-[#ebe5dc] bg-white">
              <div className="border-b border-[#efeae2] px-4 py-3 text-sm font-semibold">
                Daftar Master Fasilitas ({amenities.length})
              </div>
              {amenities.length === 0 ? (
                <p className="p-10 text-center text-sm text-[#8a7f72]">
                  Belum ada fasilitas.
                </p>
              ) : (
                <ul className="divide-y divide-[#f4f0ea]">
                  {amenities.map((am) => (
                    <li
                      key={am.id}
                      className="flex items-center justify-between px-4 py-3 hover:bg-[#faf8f4]"
                    >
                      <div>
                        <div className="font-medium text-sm">{am.name}</div>
                        <div className="text-xs text-[#8a7f72]">
                          Digunakan di {am._count?.roomTypes ?? 0} tipe kamar
                        </div>
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingAmenityId(am.id);
                            setAmenityName(am.name);
                          }}
                          className={ghostBtn}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteAmenity(am)}
                          className="rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
                        >
                          Hapus
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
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

      {/* MODAL TAMBAH / EDIT UNIT KAMAR */}
      {roomModalOpen && (
        <Modal
          title={editingRoomId ? "Edit Unit Kamar" : "Tambah Unit Kamar"}
          onClose={() => !roomBusy && setRoomModalOpen(false)}
          footer={
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRoomModalOpen(false)}
                className={ghostBtn}
              >
                Batal
              </button>
              <button
                type="submit"
                form="room-form"
                disabled={roomBusy}
                className={primaryBtn}
              >
                {roomBusy ? "Menyimpan…" : "Simpan"}
              </button>
            </div>
          }
        >
          <form id="room-form" onSubmit={submitRoom} className="space-y-3">
            {roomModalError && (
              <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
                {roomModalError}
              </p>
            )}
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[#7a6f63]">
                  Nomor Kamar
                </span>
                <input
                  required
                  value={roomForm.roomNumber}
                  onChange={(e) =>
                    setRoomForm({ ...roomForm, roomNumber: e.target.value })
                  }
                  placeholder="Contoh: 101"
                  className={inputCls}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[#7a6f63]">
                  Lantai
                </span>
                <input
                  value={roomForm.floor}
                  onChange={(e) =>
                    setRoomForm({ ...roomForm, floor: e.target.value })
                  }
                  placeholder="Contoh: 1"
                  className={inputCls}
                />
              </label>
            </div>

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-[#7a6f63]">
                Tipe Kamar
              </span>
              <select
                required
                value={roomForm.roomTypeId}
                onChange={(e) =>
                  setRoomForm({ ...roomForm, roomTypeId: e.target.value })
                }
                className={inputCls}
              >
                <option value="">Pilih tipe kamar</option>
                {roomTypes.map((rt) => (
                  <option key={rt.id} value={rt.id}>
                    {rt.name} ({money(rt.basePrice)}/mlm)
                  </option>
                ))}
              </select>
            </label>

            {editingRoomId && (
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[#7a6f63]">
                  Status Kamar
                </span>
                <select
                  value={roomForm.status}
                  onChange={(e) =>
                    setRoomForm({
                      ...roomForm,
                      status: e.target.value as RoomStatus,
                    })
                  }
                  className={inputCls}
                >
                  <option value="VACANT">Vacant</option>
                  <option value="OCCUPIED">Occupied</option>
                  <option value="MAKE_UP_ROOM">Make Up Room</option>
                  <option value="CHECKED_OUT">Checked Out</option>
                  <option value="OUT_OF_ORDER">Out of Order</option>
                </select>
              </label>
            )}
          </form>
        </Modal>
      )}

      {/* MODAL TAMBAH / EDIT TIPE KAMAR & FASILITAS */}
      {typeModalOpen && (
        <Modal
          title={editingTypeId ? "Edit Tipe Kamar" : "Tambah Tipe Kamar"}
          subtitle="Atur harga dasar (otomatis menghitung 5 Rate) dan pilih fasilitas"
          onClose={() => !typeBusy && setTypeModalOpen(false)}
          footer={
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTypeModalOpen(false)}
                className={ghostBtn}
              >
                Batal
              </button>
              <button
                type="submit"
                form="type-form"
                disabled={typeBusy}
                className={primaryBtn}
              >
                {typeBusy ? "Menyimpan…" : "Simpan Tipe Kamar"}
              </button>
            </div>
          }
        >
          <form id="type-form" onSubmit={submitType} className="space-y-3">
            {typeModalError && (
              <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
                {typeModalError}
              </p>
            )}
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[#7a6f63]">
                  Nama Tipe Kamar
                </span>
                <input
                  required
                  value={typeForm.name}
                  onChange={(e) =>
                    setTypeForm({ ...typeForm, name: e.target.value })
                  }
                  placeholder="Contoh: VVIP / Deluxe"
                  className={inputCls}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[#7a6f63]">
                  Kapasitas Tamu
                </span>
                <input
                  required
                  type="number"
                  min={1}
                  value={typeForm.capacity}
                  onChange={(e) =>
                    setTypeForm({ ...typeForm, capacity: e.target.value })
                  }
                  className={inputCls}
                />
              </label>
            </div>

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-[#7a6f63]">
                Harga Reguler per Malam (Rp)
              </span>
              <input
                required
                type="number"
                min={1}
                value={typeForm.basePrice}
                onChange={(e) =>
                  setTypeForm({ ...typeForm, basePrice: e.target.value })
                }
                placeholder="Contoh: 550000"
                className={inputCls}
              />
            </label>

            {Number(typeForm.basePrice) > 0 && (
              <div className="rounded-xl bg-[#faf8f4] p-3 text-xs">
                <div className="mb-1.5 font-medium text-[#7a6f63]">
                  Otomatisasi 5 Tarif Kamar:
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {RATE_TYPES.map((rt) => (
                    <div
                      key={rt.key}
                      className="flex justify-between rounded bg-white px-2 py-1 border border-[#efeae2]"
                    >
                      <span>{rt.label}</span>
                      <strong className="tabular-nums">
                        {money(applyRateType(Number(typeForm.basePrice), rt.key))}
                      </strong>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-[#7a6f63]">
                Deskripsi
              </span>
              <textarea
                required
                rows={2}
                value={typeForm.description}
                onChange={(e) =>
                  setTypeForm({ ...typeForm, description: e.target.value })
                }
                placeholder="Deskripsi singkat fasilitas & keunggulan kamar…"
                className={inputCls}
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-[#7a6f63]">
                Path / URL Foto Kamar (Opsional)
              </span>
              <input
                value={typeForm.image}
                onChange={(e) =>
                  setTypeForm({ ...typeForm, image: e.target.value })
                }
                placeholder="Contoh: /vvip.jpg"
                className={inputCls}
              />
            </label>

            <div>
              <span className="mb-1.5 block text-xs font-medium text-[#7a6f63]">
                Fasilitas Kamar (Klik untuk memilih)
              </span>
              {amenities.length === 0 ? (
                <p className="text-xs text-[#8a7f72]">
                  Belum ada master fasilitas. Tambahkan di tab Fasilitas.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {amenities.map((am) => {
                    const checked = typeForm.amenityIds.includes(am.id);
                    return (
                      <button
                        key={am.id}
                        type="button"
                        onClick={() => toggleTypeAmenity(am.id)}
                        className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                          checked
                            ? "bg-[#382d22] text-white"
                            : "bg-[#f4f1ec] text-[#6b6157] hover:bg-[#ebe5dc]"
                        }`}
                      >
                        {checked ? "✓ " : "+ "}
                        {am.name}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </form>
        </Modal>
      )}
    </main>
  );
}
