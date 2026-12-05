import { NextRequest, NextResponse } from "next/server";
import { auth } from "../../../../../auth";
import { prisma } from "../../../../../lib/prisma";
import {
  buildDefaultInvoiceNumber,
  type InvoiceLineItem,
} from "../../../../../lib/invoice-yptd";

export const dynamic = "force-dynamic";

const INVOICES_SETTING_KEY = "HOTEL_SAVED_INVOICES";

export type SavedInvoiceRecord = {
  id: string;
  seqNumber: number;
  invoiceNumber: string;
  invoiceDate: string; // YYYY-MM-DD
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

async function requireAdmin() {
  const session = await auth();
  if (!session?.user?.id || session.user.role !== "ADMIN") {
    return null;
  }
  return session.user.id;
}

async function readAllInvoices(): Promise<SavedInvoiceRecord[]> {
  const row = await prisma.systemSetting.findUnique({
    where: { key: INVOICES_SETTING_KEY },
  });
  if (!row?.value) return [];
  try {
    const parsed = JSON.parse(row.value);
    return Array.isArray(parsed) ? (parsed as SavedInvoiceRecord[]) : [];
  } catch {
    return [];
  }
}

async function writeAllInvoices(list: SavedInvoiceRecord[]) {
  await prisma.systemSetting.upsert({
    where: { key: INVOICES_SETTING_KEY },
    update: {
      value: JSON.stringify(list),
      description: "Arsip seluruh invoice resmi YPTD Hotel UNIDA Gontor",
    },
    create: {
      key: INVOICES_SETTING_KEY,
      value: JSON.stringify(list),
      description: "Arsip seluruh invoice resmi YPTD Hotel UNIDA Gontor",
    },
  });
}

export async function GET() {
  const userId = await requireAdmin();
  if (!userId) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  const invoices = await readAllInvoices();
  const maxSeq = invoices.reduce(
    (max, inv) => Math.max(max, Number(inv.seqNumber) || 0),
    419
  );
  const nextSeq = maxSeq + 1;

  return NextResponse.json(
    {
      invoices,
      nextSeq,
      nextInvoiceNumber: buildDefaultInvoiceNumber(nextSeq),
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

export async function POST(req: NextRequest) {
  const userId = await requireAdmin();
  if (!userId) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const invoices = await readAllInvoices();

    const maxSeq = invoices.reduce(
      (max, inv) => Math.max(max, Number(inv.seqNumber) || 0),
      419
    );

    const rawInvoiceNumber = String(body.invoiceNumber ?? "").trim();
    const seqMatch = rawInvoiceNumber.match(/^(\d+)/);
    const seqNumber = seqMatch ? Number(seqMatch[1]) : maxSeq + 1;
    const invoiceDate = String(body.invoiceDate ?? "").slice(0, 10) || new Date().toISOString().slice(0, 10);
    const invoiceNumber =
      rawInvoiceNumber || buildDefaultInvoiceNumber(seqNumber, invoiceDate);

    const items: InvoiceLineItem[] = Array.isArray(body.items)
      ? body.items
          .map((it: InvoiceLineItem, idx: number) => ({
            id: String(it.id || `item-${idx + 1}`),
            description: String(it.description ?? "").trim(),
            unit: String(it.unit ?? "Night").trim() || "Night",
            qty: Math.max(1, Number(it.qty) || 1),
            unitPrice: Math.max(0, Number(it.unitPrice) || 0),
            sourceReservationId: it.sourceReservationId
              ? String(it.sourceReservationId)
              : undefined,
          }))
          .filter((it: InvoiceLineItem) => it.description || it.unitPrice > 0)
      : [];

    if (items.length === 0) {
      return NextResponse.json(
        { message: "Minimal harus ada 1 baris item pada invoice." },
        { status: 400 }
      );
    }

    const totalAmount = items.reduce(
      (sum, it) => sum + (Number(it.qty) || 0) * (Number(it.unitPrice) || 0),
      0
    );

    const nowIso = new Date().toISOString();
    const editingId = body.id ? String(body.id) : null;

    const record: SavedInvoiceRecord = {
      id: editingId || `inv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      seqNumber,
      invoiceNumber,
      invoiceDate,
      recipientTo: String(body.recipientTo ?? "-").trim() || "-",
      recipientOf: String(body.recipientOf ?? "UNIDA Gontor").trim() || "-",
      staffSigner: String(body.staffSigner ?? "Angga").trim() || "Angga",
      totalAmount,
      reservationIds: Array.isArray(body.reservationIds)
        ? body.reservationIds.map(String)
        : [],
      roomNumbers: Array.isArray(body.roomNumbers)
        ? body.roomNumbers.map(String)
        : [],
      items,
      createdAt:
        editingId
          ? invoices.find((x) => x.id === editingId)?.createdAt ?? nowIso
          : nowIso,
      updatedAt: nowIso,
    };

    const nextList = editingId
      ? invoices.map((x) => (x.id === editingId ? record : x))
      : [record, ...invoices];

    await writeAllInvoices(nextList);

    return NextResponse.json({
      message: "Invoice berhasil disimpan ke database.",
      invoice: record,
      invoices: nextList,
    });
  } catch (err) {
    console.error("SAVE INVOICE ERROR:", err);
    return NextResponse.json(
      { message: "Gagal menyimpan invoice ke database." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const userId = await requireAdmin();
  if (!userId) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ message: "ID invoice wajib diisi." }, { status: 400 });
  }

  const invoices = await readAllInvoices();
  const nextList = invoices.filter((x) => x.id !== id);
  await writeAllInvoices(nextList);

  return NextResponse.json({
    message: "Invoice berhasil dihapus.",
    invoices: nextList,
  });
}
