import ExcelJS from "exceljs";

export type ExcelReservationRow = {
  createdAt: string;
  bookingCode: string;
  guest: string;
  phone: string;
  email: string;
  pic: string;
  guestCategory: string;
  rateType: string;
  roomType: string;
  roomNumber: string;
  checkIn: string;
  checkInHour: string;
  staffIn: string;
  checkOut: string;
  checkOutHour: string;
  staffOut: string;
  nights: number;
  guestCount: number;
  status: string;
  totalPrice: number;
  dpAmount: number;
  dpStatus: string;
  verifiedAmount: number;
  notes: string;
};

export type ExcelPaymentRow = {
  verifiedAt: string;
  bookingCode: string;
  guest: string;
  roomNumber: string;
  type: string;
  method: string;
  amount: number;
};

const STATUS_LABEL: Record<string, string> = {
  PENDING_DP: "Menunggu DP",
  WAITING_DP_VERIFICATION: "Verifikasi DP",
  CONFIRMED: "Dikonfirmasi",
  CHECKED_IN: "Sedang menginap",
  CHECKED_OUT: "Selesai",
  CANCELLED: "Dibatalkan",
  EXPIRED_DP: "Kedaluwarsa DP",
};

const PAYMENT_STATUS_LABEL: Record<string, string> = {
  UNPAID: "Belum dibayar",
  PENDING: "Menunggu verifikasi",
  VERIFIED: "Terverifikasi",
  REJECTED: "Ditolak",
};

const PAYMENT_TYPE_LABEL: Record<string, string> = {
  DP: "DP",
  SETTLEMENT: "Pelunasan",
};

const METHOD_LABEL: Record<string, string> = {
  CASH: "Tunai",
  TRANSFER: "Transfer bank",
  QRIS: "QRIS",
};

const RUPIAH = '"Rp"#,##0';
const HEADER_FILL = "FF392F25";
const HEADER_FONT = "FFFFFFFF";

/**
 * Mencegah teks dari pengguna dieksekusi sebagai formula
 * ketika file dibuka di Excel.
 */
function safeText(value: string): string {
  return /^[\s\u0000-\u001f]*[=+\-@]/.test(value)
    ? `'${value}`
    : value;
}

function styleHeader(sheet: ExcelJS.Worksheet) {
  const header = sheet.getRow(1);

  header.font = { bold: true, color: { argb: HEADER_FONT } };
  header.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: HEADER_FILL },
  };
  header.alignment = { vertical: "middle" };
  header.height = 22;

  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: sheet.columnCount },
  };
}

export async function buildReportWorkbook(input: {
  start: string;
  end: string;
  reservations: ExcelReservationRow[];
  payments: ExcelPaymentRow[];
}): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Hotel UNIDA Gontor";
  workbook.created = new Date();

  // ==================================
  // SHEET 1: RINGKASAN
  // ==================================

  const summary = workbook.addWorksheet("Ringkasan");
  summary.columns = [
    { key: "label", width: 36 },
    { key: "value", width: 22 },
  ];

  const income = input.payments.reduce(
    (sum, payment) => sum + payment.amount,
    0
  );
  const dpIncome = input.payments
    .filter((payment) => payment.type === "DP")
    .reduce((sum, payment) => sum + payment.amount, 0);

  summary.addRow(["Laporan Hotel UNIDA Gontor"]).font = {
    bold: true,
    size: 14,
  };
  summary.addRow([
    "Periode",
    `${input.start} s.d. ${input.end}`,
  ]);
  summary.addRow([]);
  summary.addRow([
    "Jumlah reservasi (berdasarkan check-in)",
    input.reservations.length,
  ]);
  summary.addRow([
    "Transaksi terverifikasi",
    input.payments.length,
  ]);

  const moneyRows = [
    ["Total penerimaan terverifikasi", income],
    ["Penerimaan DP", dpIncome],
    ["Penerimaan pelunasan", income - dpIncome],
  ] as const;

  for (const [label, value] of moneyRows) {
    summary.addRow([label, value]).getCell(2).numFmt = RUPIAH;
  }

  summary.addRow([]);
  summary.addRow(["Jumlah reservasi per status"]).font = {
    bold: true,
  };

  const statusCount = new Map<string, number>();
  for (const row of input.reservations) {
    statusCount.set(
      row.status,
      (statusCount.get(row.status) ?? 0) + 1
    );
  }
  for (const [status, count] of statusCount) {
    summary.addRow([STATUS_LABEL[status] ?? status, count]);
  }

  summary.addRow([]);
  summary.addRow([
    "Catatan: reservasi mengikuti tanggal check-in; penerimaan mengikuti waktu verifikasi pembayaran (WIB).",
  ]).font = { italic: true, color: { argb: "FF7A7064" } };

  // ==================================
  // SHEET 2: RESERVASI
  // ==================================

  const reservations = workbook.addWorksheet("Reservasi");
  reservations.columns = [
    { header: "Tanggal Input", key: "createdAt", width: 18 },
    { header: "Kode Booking", key: "bookingCode", width: 16 },
    { header: "Nama Tamu", key: "guest", width: 24 },
    { header: "No. HP", key: "phone", width: 16 },
    { header: "PIC", key: "pic", width: 16 },
    { header: "Kategori", key: "guestCategory", width: 14 },
    { header: "Tipe Rate", key: "rateType", width: 16 },
    { header: "No. Kamar", key: "roomNumber", width: 10 },
    { header: "Tipe Kamar", key: "roomType", width: 16 },
    { header: "Check-in", key: "checkIn", width: 12 },
    { header: "Jam In", key: "checkInHour", width: 10 },
    { header: "Staf In", key: "staffIn", width: 14 },
    { header: "Check-out", key: "checkOut", width: 12 },
    { header: "Jam Out", key: "checkOutHour", width: 10 },
    { header: "Staf Out", key: "staffOut", width: 14 },
    { header: "Malam", key: "nights", width: 8 },
    { header: "Jml Tamu", key: "guestCount", width: 10 },
    { header: "Status Reservasi", key: "status", width: 18 },
    { header: "Total Tagihan", key: "totalPrice", width: 16 },
    { header: "DP", key: "dpAmount", width: 14 },
    { header: "Status DP", key: "dpStatus", width: 18 },
    { header: "Sudah Dibayar", key: "verifiedAmount", width: 16 },
    { header: "Catatan", key: "notes", width: 26 },
  ];

  for (const row of input.reservations) {
    reservations.addRow({
      ...row,
      guest: safeText(row.guest),
      phone: safeText(row.phone),
      pic: safeText(row.pic),
      notes: safeText(row.notes),
      status: STATUS_LABEL[row.status] ?? row.status,
      dpStatus:
        PAYMENT_STATUS_LABEL[row.dpStatus] ?? row.dpStatus,
    });
  }

  for (const key of ["totalPrice", "dpAmount", "verifiedAmount"]) {
    reservations.getColumn(key).numFmt = RUPIAH;
  }
  styleHeader(reservations);

  // ==================================
  // SHEET 3: PEMBAYARAN
  // ==================================

  const payments = workbook.addWorksheet("Pembayaran");
  payments.columns = [
    { header: "Waktu Verifikasi", key: "verifiedAt", width: 20 },
    { header: "Kode Booking", key: "bookingCode", width: 16 },
    { header: "Nama Tamu", key: "guest", width: 24 },
    { header: "No. Kamar", key: "roomNumber", width: 10 },
    { header: "Jenis", key: "type", width: 12 },
    { header: "Metode", key: "method", width: 16 },
    { header: "Nominal", key: "amount", width: 16 },
  ];

  for (const row of input.payments) {
    payments.addRow({
      ...row,
      guest: safeText(row.guest),
      type: PAYMENT_TYPE_LABEL[row.type] ?? row.type,
      method: METHOD_LABEL[row.method] ?? row.method,
    });
  }

  payments.getColumn("amount").numFmt = RUPIAH;
  styleHeader(payments);

  if (input.payments.length > 0) {
    const total = payments.addRow({
      method: "TOTAL",
      amount: income,
    });
    total.font = { bold: true };
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
