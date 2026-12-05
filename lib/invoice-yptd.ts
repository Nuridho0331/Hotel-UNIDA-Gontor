import { applyRateType, getRateInfo, normalizeRateType } from "./rates";

export type InvoiceLineItem = {
  id: string;
  description: string;
  unit: string;
  qty: number;
  unitPrice: number;
  sourceReservationId?: string;
};

export type InvoiceDocumentData = {
  invoiceNumber: string;
  invoiceDate: string; // YYYY-MM-DD
  recipientTo: string;
  recipientOf: string;
  staffSigner: string;
  items: InvoiceLineItem[];
};

const ROMAN_MONTHS = [
  "I",
  "II",
  "III",
  "IV",
  "V",
  "VI",
  "VII",
  "VIII",
  "IX",
  "X",
  "XI",
  "XII",
];

export function buildDefaultInvoiceNumber(
  seqNumber: number,
  dateStr?: string
): string {
  const d = dateStr ? new Date(`${dateStr}T00:00:00`) : new Date();
  const monthIdx = Number.isNaN(d.getMonth()) ? new Date().getMonth() : d.getMonth();
  const year2 = String(
    Number.isNaN(d.getFullYear()) ? new Date().getFullYear() : d.getFullYear()
  ).slice(-2);
  const roman = ROMAN_MONTHS[monthIdx] ?? "I";
  const seq = String(Math.max(1, seqNumber)).padStart(3, "0");
  return `${seq}/INV/${roman}/YPTD-${year2}`;
}

export function formatInvoiceDateDisplay(dateStr: string): string {
  if (!dateStr) return "";
  const d = new Date(`${dateStr.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  const months = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  const day = String(d.getDate()).padStart(2, "0");
  const month = months[d.getMonth()] ?? "";
  const year = d.getFullYear();
  return `${day} ${month} ${year}`;
}

export function formatInvoiceCurrency(n: number): string {
  const safe = Number.isFinite(n) ? n : 0;
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

const SATUAN = [
  "",
  "Satu",
  "Dua",
  "Tiga",
  "Empat",
  "Lima",
  "Enam",
  "Tujuh",
  "Delapan",
  "Sembilan",
  "Sepuluh",
  "Sebelas",
];

function terbilangCore(n: number): string {
  const x = Math.floor(Math.abs(n));
  if (x < 12) return SATUAN[x];
  if (x < 20) return `${terbilangCore(x - 10)} Belas`.trim();
  if (x < 100) {
    const puluhan = Math.floor(x / 10);
    const sisa = x % 10;
    return `${terbilangCore(puluhan)} Puluh ${terbilangCore(sisa)}`.trim();
  }
  if (x < 200) return `Seratus ${terbilangCore(x - 100)}`.trim();
  if (x < 1000) {
    const ratusan = Math.floor(x / 100);
    const sisa = x % 100;
    return `${terbilangCore(ratusan)} Ratus ${terbilangCore(sisa)}`.trim();
  }
  if (x < 2000) return `Seribu ${terbilangCore(x - 1000)}`.trim();
  if (x < 1_000_000) {
    const ribuan = Math.floor(x / 1000);
    const sisa = x % 1000;
    return `${terbilangCore(ribuan)} Ribu ${terbilangCore(sisa)}`.trim();
  }
  if (x < 1_000_000_000) {
    const jutaan = Math.floor(x / 1_000_000);
    const sisa = x % 1_000_000;
    return `${terbilangCore(jutaan)} Juta ${terbilangCore(sisa)}`.trim();
  }
  if (x < 1_000_000_000_000) {
    const milyaran = Math.floor(x / 1_000_000_000);
    const sisa = x % 1_000_000_000;
    return `${terbilangCore(milyaran)} Milyar ${terbilangCore(sisa)}`.trim();
  }
  return String(x);
}

export function terbilangIndonesia(amount: number): string {
  const rounded = Math.round(amount);
  if (rounded <= 0) return "Nol";
  return terbilangCore(rounded).replace(/\s+/g, " ").trim();
}

export function buildRoomLineItemsFromReservation(res: {
  id: string;
  checkIn: string;
  checkOut: string;
  rateType?: string | null;
  checkInCharge?: number;
  checkOutCharge?: number;
  room: {
    roomNumber: string;
    roomType: {
      name: string;
      basePrice?: number;
    };
  };
}, fallbackBasePrice = 0): InvoiceLineItem[] {
  const a = new Date(`${res.checkIn.slice(0, 10)}T00:00:00Z`).getTime();
  const b = new Date(`${res.checkOut.slice(0, 10)}T00:00:00Z`).getTime();
  const nights = Math.max(1, Math.round((b - a) / 86_400_000));

  const rt = normalizeRateType(res.rateType);
  const rtInfo = getRateInfo(rt);
  const basePrice = res.room.roomType.basePrice ?? fallbackBasePrice;
  const nightlyPrice = applyRateType(basePrice, rt);

  const items: InvoiceLineItem[] = [
    {
      id: `room-${res.id}`,
      description: `${res.room.roomType.name} (${res.room.roomNumber}) - ${rtInfo.label}`,
      unit: "Night",
      qty: nights,
      unitPrice: nightlyPrice,
      sourceReservationId: res.id,
    },
  ];

  if (res.checkInCharge && res.checkInCharge > 0) {
    items.push({
      id: `ci-charge-${res.id}`,
      description: `Early Check-In Charge (${res.room.roomNumber})`,
      unit: "Charge",
      qty: 1,
      unitPrice: res.checkInCharge,
      sourceReservationId: res.id,
    });
  }

  if (res.checkOutCharge && res.checkOutCharge > 0) {
    items.push({
      id: `co-charge-${res.id}`,
      description: `Late Check-Out Charge (${res.room.roomNumber})`,
      unit: "Charge",
      qty: 1,
      unitPrice: res.checkOutCharge,
      sourceReservationId: res.id,
    });
  }

  return items;
}

function escapeHtml(str: string): string {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function renderYptdInvoiceHtml(
  doc: InvoiceDocumentData,
  options?: { autoPrint?: boolean; baseUrl?: string }
): string {
  const autoPrint = options?.autoPrint ?? true;
  const baseUrl = options?.baseUrl ?? "";
  const totalAmount = doc.items.reduce(
    (sum, item) => sum + (Number(item.qty) || 0) * (Number(item.unitPrice) || 0),
    0
  );
  const terbilangText = terbilangIndonesia(totalAmount);
  const rowCount = Math.max(22, doc.items.length);

  const rowsHtml = Array.from({ length: rowCount }, (_, idx) => {
    const item = doc.items[idx];
    const num = idx + 1;
    if (!item || (!item.description.trim() && !item.unitPrice)) {
      return `
        <tr>
          <td class="c-num">${num}</td>
          <td class="c-desc">&nbsp;</td>
          <td class="c-unit">&nbsp;</td>
          <td class="c-qty">&nbsp;</td>
          <td class="c-price">&nbsp;</td>
          <td class="c-total">&nbsp;</td>
        </tr>`;
    }
    const lineTotal = (Number(item.qty) || 0) * (Number(item.unitPrice) || 0);
    return `
      <tr>
        <td class="c-num">${num}</td>
        <td class="c-desc">${escapeHtml(item.description)}</td>
        <td class="c-unit">${escapeHtml(item.unit)}</td>
        <td class="c-qty">${Number(item.qty) || 0}</td>
        <td class="c-price">${formatInvoiceCurrency(item.unitPrice)}</td>
        <td class="c-total">${formatInvoiceCurrency(lineTotal)}</td>
      </tr>`;
  }).join("");

  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>Invoice ${escapeHtml(doc.invoiceNumber)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 14mm 16mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      font-family: Tahoma, Arial, Helvetica, sans-serif;
      color: #000;
      margin: 0;
      padding: 20px;
      background: #fff;
    }
    .page {
      max-width: 740px;
      margin: 0 auto;
    }
    /* HEADER KOP SURAT */
    .kop {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 92px;
      padding-bottom: 10px;
    }
    .kop-logo {
      position: absolute;
      left: 36px;
      top: 0;
      text-align: center;
    }
    .kop-logo img {
      width: 68px;
      height: 68px;
      object-fit: contain;
      display: block;
      margin: 0 auto;
    }
    .kop-logo span {
      display: block;
      margin-top: 2px;
      font-size: 11px;
      font-weight: 700;
      color: #c59b27;
      letter-spacing: 0.5px;
    }
    .kop-text {
      text-align: center;
      padding: 0 90px;
    }
    .kop-text h1 {
      margin: 0;
      font-size: 15px;
      font-weight: 700;
      letter-spacing: 0.3px;
    }
    .kop-text h2 {
      margin: 2px 0 0;
      font-size: 14px;
      font-weight: 700;
    }
    .kop-text p {
      margin: 2px 0 0;
      font-size: 10.5px;
      font-weight: 700;
      line-height: 1.35;
    }
    .gold-rule {
      height: 3.5px;
      background: #b38714;
      margin: 4px 0 18px;
    }
    /* TITLE */
    .inv-title {
      text-align: center;
      font-size: 20px;
      font-weight: 700;
      letter-spacing: 5px;
      margin: 0 0 20px;
    }
    /* META INFO */
    .meta {
      display: flex;
      justify-content: space-between;
      font-size: 13px;
      margin-bottom: 24px;
    }
    .meta-col {
      width: 48%;
    }
    .meta-row {
      display: flex;
      margin-bottom: 6px;
    }
    .meta-lbl {
      width: 72px;
    }
    .meta-colon {
      width: 14px;
    }
    .meta-val {
      flex: 1;
    }
    /* TABLE */
    table.inv-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12.5px;
    }
    table.inv-table thead th {
      background: #f5c76b;
      border: 1px solid #000;
      padding: 5px 6px;
      font-weight: 700;
      text-align: center;
    }
    table.inv-table tbody td {
      border-left: 1px solid #000;
      border-right: 1px solid #000;
      padding: 2.5px 7px;
      height: 20px;
      vertical-align: middle;
    }
    table.inv-table tbody tr td.c-num {
      border-top: 1px solid #000;
      border-bottom: 1px solid #000;
      text-align: center;
      width: 44px;
    }
    table.inv-table tbody tr:first-child td {
      border-top: 1px solid #000;
    }
    table.inv-table tbody tr:last-child td {
      border-bottom: 1px solid #000;
    }
    .c-desc {
      text-align: left;
    }
    .c-unit {
      width: 86px;
      text-align: center;
    }
    .c-qty {
      width: 58px;
      text-align: center;
    }
    .c-price {
      width: 108px;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .c-total {
      width: 124px;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    /* FOOTER TABLE */
    .bottom-bar {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
    }
    .terbilang-box {
      padding-top: 4px;
      padding-left: 6px;
      max-width: 60%;
    }
    .terbilang-box .rp-label {
      font-family: "Times New Roman", Times, serif;
      font-size: 11px;
      font-weight: 700;
    }
    .terbilang-box .rp-words {
      margin-top: 3px;
      font-family: "Times New Roman", Times, serif;
      font-size: 11.5px;
      font-weight: 700;
      font-style: italic;
    }
    .total-box {
      width: 232px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: #f5c76b;
      border-left: 1px solid #000;
      border-right: 1px solid #000;
      border-bottom: 1px solid #000;
      padding: 4px 7px;
      font-size: 13px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    /* SIGNATURE */
    .sign-area {
      margin-top: 46px;
      display: flex;
      justify-content: flex-end;
      padding-right: 54px;
    }
    .sign-box {
      text-align: center;
      min-width: 150px;
      font-size: 13px;
    }
    .sign-name {
      margin-top: 48px;
    }
    @media print {
      body {
        padding: 0;
      }
      .no-print {
        display: none !important;
      }
    }
  </style>
</head>
<body>
  <div class="page">
    <div class="no-print" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:18px;padding:10px 14px;background:#f7f5f1;border:1px solid #e6dfd5;border-radius:10px;font-size:12px;">
      <span><strong>Invoice ${escapeHtml(doc.invoiceNumber)}</strong> · Ukuran Kertas: A4 Portrait</span>
      <button onclick="window.print()" style="background:#241d17;color:#fff;border:none;border-radius:7px;padding:7px 14px;font-weight:600;cursor:pointer;">
        Cetak / Simpan sebagai PDF
      </button>
    </div>
    <div class="kop">
      <div class="kop-logo">
        <img src="${baseUrl}/logoemas.png" alt="YPTD" />
        <span>YPTD</span>
      </div>
      <div class="kop-text">
        <h1>HOTEL UNIDA GONTOR</h1>
        <h2>UNIVERSITAS DARUSSALAM GONTOR</h2>
        <p>
          Jl. Raya Siman Km. 5 Siman, Ponorogo, Jawa Timur, 63471, Indonesia<br />
          +62-813-33375636
        </p>
      </div>
    </div>

    <div class="gold-rule"></div>

    <div class="inv-title">I N V O I C E</div>

    <div class="meta">
      <div class="meta-col">
        <div class="meta-row">
          <span class="meta-lbl">To</span>
          <span class="meta-colon">:</span>
          <span class="meta-val">${escapeHtml(doc.recipientTo)}</span>
        </div>
        <div class="meta-row">
          <span class="meta-lbl">Of</span>
          <span class="meta-colon">:</span>
          <span class="meta-val">${escapeHtml(doc.recipientOf)}</span>
        </div>
      </div>
      <div class="meta-col">
        <div class="meta-row">
          <span class="meta-lbl">Num.</span>
          <span class="meta-colon">:</span>
          <span class="meta-val">${escapeHtml(doc.invoiceNumber)}</span>
        </div>
        <div class="meta-row">
          <span class="meta-lbl">Inv. Date</span>
          <span class="meta-colon">:</span>
          <span class="meta-val">${escapeHtml(formatInvoiceDateDisplay(doc.invoiceDate))}</span>
        </div>
      </div>
    </div>

    <table class="inv-table">
      <thead>
        <tr>
          <th style="width:44px">NUM</th>
          <th>DESCRIPTION</th>
          <th style="width:86px">UNIT</th>
          <th style="width:58px">QTY</th>
          <th style="width:108px">UNIT PRICE</th>
          <th style="width:124px">TOTAL</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <div class="bottom-bar">
      <div class="terbilang-box">
        <div class="rp-label">Rupiah</div>
        <div class="rp-words">${escapeHtml(terbilangText)}</div>
      </div>
      <div class="total-box">
        <span>Total</span>
        <span>${formatInvoiceCurrency(totalAmount)}</span>
      </div>
    </div>

    <div class="sign-area">
      <div class="sign-box">
        <div>Thank You</div>
        <div class="sign-name">${escapeHtml(doc.staffSigner || "Admin")}</div>
      </div>
    </div>
  </div>
  ${
    autoPrint
      ? `<script>
    window.onload = () => {
      setTimeout(() => {
        window.print();
      }, 250);
    };
  </script>`
      : ""
  }
</body>
</html>`;
}

export function downloadInvoiceFile(doc: InvoiceDocumentData) {
  const baseUrl = typeof window !== "undefined" ? window.location.origin : "";
  const html = renderYptdInvoiceHtml(doc, { autoPrint: false, baseUrl });
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const safeName = doc.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, "_");
  const a = document.createElement("a");
  a.href = url;
  a.download = `Invoice_${safeName}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
