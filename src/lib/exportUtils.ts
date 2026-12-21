import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AttendanceRecord,
  Employee,
  HARI_LIST,
  Holiday,
  PrintConfig,
  SchedulesSettings,
  SignatorySettings,
} from './types';
import { formatIndoDate, formatRupiah, shiftIndex, todayIso } from './attendanceUtils';

const mmFromCm = (cm: number) => Math.max(0, Math.min(50, (Number(cm) || 1.5) * 10));

function createPdfDoc(print: PrintConfig) {
  const orientation = print.orientasi === 'Lanskap' ? 'landscape' : 'portrait';
  const format: [number, number] | string =
    print.kertas === 'F4' ? [215, 330] : 'a4';
  return new jsPDF({ orientation, unit: 'mm', format });
}

function addSignatureBlock(
  doc: jsPDF,
  startY: number,
  signatory: SignatorySettings,
  schoolName: string,
  marginRight: number
) {
  if (!signatory.name) return;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  let y = startY + 8;
  if (y + 32 > pageHeight - 10) {
    doc.addPage();
    y = 20;
  }
  const x = pageWidth - marginRight - 65;
  const tgl = formatIndoDate(signatory.date || todayIso());
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`${signatory.place ? signatory.place + ', ' : ''}${tgl}`, x, y);
  doc.text(`Kepala ${schoolName || ''}`.trim(), x, y + 5);
  doc.setFont('helvetica', 'bold');
  doc.text(signatory.name, x, y + 23);
  const nameWidth = doc.getTextWidth(signatory.name);
  doc.setLineWidth(0.3);
  doc.line(x, y + 24, x + nameWidth, y + 24);
  doc.setFont('helvetica', 'normal');
  if (signatory.nip) {
    doc.text(`NIP. ${signatory.nip}`, x, y + 28.5);
  }
}

export function exportAoAToExcel(
  rows: (string | number)[][],
  filename: string,
  sheetName: string,
  colWidths?: number[]
) {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  if (colWidths) {
    ws['!cols'] = colWidths.map((wch) => ({ wch }));
  }
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function downloadEmployeeTemplate() {
  exportAoAToExcel(
    [
      ['NIP', 'Nama', 'No WhatsApp', 'Jabatan', 'Status Kepegawaian', 'Jenis PTK', 'Golongan', 'Shift'],
      ['198001012005011001', 'Contoh (hapus baris ini)', '081234567890', 'Guru Mapel', 'PNS', 'Guru', 'III.a', '1'],
    ],
    'Format_Data_Pegawai.xlsx',
    'Pegawai',
    [22, 28, 18, 20, 18, 16, 10, 8]
  );
}

export async function parseEmployeeExcel(file: File): Promise<Array<Record<string, unknown>>> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf);
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<(string | number)[]>(ws, { header: 1, raw: true });
  return rows
    .slice(1)
    .filter((r) => r.length && !String(r[1] || '').startsWith('Contoh'))
    .map((r) => {
      if (typeof r[0] === 'number' && !Number.isSafeInteger(r[0])) {
        throw new Error(
          'Ada NIP berformat angka panjang sehingga digitnya rusak. Ubah kolom NIP menjadi format Teks, ketik ulang NIP, lalu unggah kembali.'
        );
      }
      return {
        nip: r[0],
        name: r[1],
        phone: r[2],
        jabatan: r[3],
        status: r[4],
        jenisPtk: r[5],
        golongan: r[6],
        shift: r[7],
      };
    });
}

export function exportTablePdf(params: {
  title: string;
  subtitle: string;
  head: string[];
  body: (string | number)[][];
  filename: string;
  print: PrintConfig;
  signatory: SignatorySettings;
  schoolName: string;
  footnotes?: string[];
  fontSize?: number;
}) {
  const doc = createPdfDoc(params.print);
  const mTop = mmFromCm(params.print.atas);
  const mLeft = mmFromCm(params.print.kiri);
  const mRight = mmFromCm(params.print.kanan);
  const mBottom = mmFromCm(params.print.bawah);
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(params.title, pageWidth / 2, mTop + 4, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(params.subtitle, pageWidth / 2, mTop + 10, { align: 'center' });

  autoTable(doc, {
    startY: mTop + 15,
    head: [params.head],
    body: params.body,
    margin: { top: mTop, left: mLeft, right: mRight, bottom: mBottom },
    styles: {
      fontSize: params.fontSize ?? (params.head.length > 15 ? 5.5 : 8),
      cellPadding: params.head.length > 15 ? 1 : 2.2,
      lineColor: [210, 220, 218],
      lineWidth: 0.2,
      valign: 'middle',
    },
    headStyles: {
      fillColor: [15, 94, 86],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [246, 249, 248],
    },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? mTop + 30;
  if (params.footnotes && params.footnotes.length) {
    doc.setFontSize(7.5);
    doc.setTextColor(80, 95, 92);
    params.footnotes.forEach((f, idx) => {
      doc.text(f, mLeft, finalY + 5 + idx * 4);
    });
    doc.setTextColor(0, 0, 0);
  }
  addSignatureBlock(
    doc,
    finalY + (params.footnotes?.length || 0) * 4,
    params.signatory,
    params.schoolName,
    mRight
  );
  doc.save(params.filename.endsWith('.pdf') ? params.filename : `${params.filename}.pdf`);
}

export function exportEmployeesReport(
  employees: Employee[],
  format: 'xlsx' | 'pdf',
  print: PrintConfig,
  schoolName: string,
  signatory: SignatorySettings
) {
  const head = ['No', 'Nama', 'NIP', 'No. WhatsApp', 'Jabatan', 'Status', 'Jenis PTK', 'Golongan', 'Shift'];
  const body = employees.map((e, idx) => [
    idx + 1,
    e.name,
    e.nip,
    e.phone || '-',
    e.jabatan || '-',
    e.status || '-',
    e.jenisPtk || '-',
    e.golongan || '-',
    `Shift ${e.shift}`,
  ]);

  if (format === 'xlsx') {
    exportAoAToExcel([head, ...body], 'Data_Pegawai.xlsx', 'Pegawai', [6, 28, 22, 18, 20, 12, 16, 10, 10]);
  } else {
    exportTablePdf({
      title: `Daftar Pegawai ${schoolName}`.trim(),
      subtitle: `Per ${formatIndoDate(todayIso())}`,
      head,
      body,
      filename: 'Data_Pegawai.pdf',
      print,
      signatory,
      schoolName,
    });
  }
}

export function exportSchedulePdf(
  month: string,
  schedules: SchedulesSettings,
  holidays: Holiday[],
  print: PrintConfig,
  schoolName: string,
  signatory: SignatorySettings
) {
  const [y, m] = month.split('-').map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const liburMap = Object.fromEntries(holidays.map((h) => [h.date, h.description]));
  const shifts = [schedules.shift1, schedules.shift2, schedules.shift3];

  const head = ['Tgl', 'Hari', 'Shift 1', 'Shift 2', 'Shift 3', 'Keterangan'];
  const body: (string | number)[][] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const tgl = `${month}-${String(d).padStart(2, '0')}`;
    const dayIdx = new Date(y, m - 1, d).getDay();
    const cells = shifts.map((week) => {
      if (liburMap[tgl]) return 'Libur';
      const s = week[dayIdx];
      return s && s.masuk ? `${s.masuk} (${s.batas}) - ${s.pulang}` : 'Tidak presensi';
    });
    const ket =
      liburMap[tgl] || (cells.every((c) => c === 'Tidak presensi') ? 'Libur mingguan' : '-');
    body.push([d, HARI_LIST[dayIdx], ...cells, ket]);
  }

  exportTablePdf({
    title: `Jadwal Presensi Pegawai ${schoolName}`.trim(),
    subtitle: `Bulan ${formatIndoDate(month)}`,
    head,
    body,
    filename: `Jadwal_${month}.pdf`,
    print,
    signatory,
    schoolName,
    footnotes: ['Format jam: masuk (batas terlambat) - pulang'],
    fontSize: 7.5,
  });
}

export function exportDailyReport(
  records: AttendanceRecord[],
  fromDate: string,
  toDate: string,
  format: 'xlsx' | 'pdf',
  print: PrintConfig,
  schoolName: string,
  signatory: SignatorySettings
) {
  const head = ['Tanggal', 'NIP', 'Nama', 'Absen Masuk', 'Absen Pulang', 'Keterangan', 'Catatan'];
  const body = records.map((r) => [
    r.date,
    r.nip,
    r.name,
    r.masukTime || '-',
    r.pulangTime || '-',
    r.status,
    r.notes || '-',
  ]);

  if (format === 'xlsx') {
    exportAoAToExcel(
      [head, ...body],
      `Rekap_${fromDate}_sd_${toDate}.xlsx`,
      'Rekap Harian',
      [12, 22, 28, 14, 14, 14, 24]
    );
  } else {
    exportTablePdf({
      title: `Rekap Kehadiran Pegawai ${schoolName}`.trim(),
      subtitle: `Tanggal ${formatIndoDate(fromDate)}${fromDate === toDate ? '' : ' s.d. ' + formatIndoDate(toDate)}`,
      head,
      body,
      filename: `Rekap_${fromDate}_sd_${toDate}.pdf`,
      print,
      signatory,
      schoolName,
    });
  }
}

export function exportDailyWithPhotosPdf(
  records: AttendanceRecord[],
  photoMap: Record<string, { masuk?: string; pulang?: string }>,
  fromDate: string,
  toDate: string,
  schoolName: string,
  signatory: SignatorySettings
) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [215, 330] });
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(`Rekap Kehadiran & Foto ${schoolName}`.trim(), pageWidth / 2, 14, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    `Tanggal ${formatIndoDate(fromDate)}${fromDate === toDate ? '' : ' s.d. ' + formatIndoDate(toDate)}`,
    pageWidth / 2,
    19,
    { align: 'center' }
  );

  const head = ['No', 'Tanggal', 'Nama / NIP', 'Masuk', 'Foto Masuk', 'Pulang', 'Foto Pulang', 'Status'];
  const body = records.map((r, i) => [
    i + 1,
    r.date,
    `${r.name}\n${r.nip}`,
    r.masukTime || '-',
    '',
    r.pulangTime || '-',
    '',
    r.status,
  ]);

  autoTable(doc, {
    startY: 23,
    head: [head],
    body,
    margin: { top: 12, left: 10, right: 10, bottom: 12 },
    styles: { fontSize: 7.5, valign: 'middle', minCellHeight: 22 },
    columnStyles: {
      4: { cellWidth: 26 },
      6: { cellWidth: 26 },
    },
    headStyles: { fillColor: [15, 94, 86], textColor: 255 },
    didDrawCell: (data) => {
      if (data.section !== 'body') return;
      if (data.column.index === 4 || data.column.index === 6) {
        const rec = records[data.row.index];
        const url =
          data.column.index === 4
            ? photoMap[rec.id]?.masuk
            : photoMap[rec.id]?.pulang;
        if (url && url.startsWith('data:image/')) {
          try {
            doc.addImage(url, 'JPEG', data.cell.x + 2, data.cell.y + 1.5, 22, 19);
          } catch {
            // Skip invalid image
          }
        }
      }
    },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 40;
  addSignatureBlock(doc, finalY, signatory, schoolName, 10);
  doc.save(`Rekap_Foto_${fromDate}_sd_${toDate}.pdf`);
}

export function buildMonthlyMatrix(
  month: string,
  employees: Employee[],
  records: AttendanceRecord[],
  holidays: Holiday[],
  schedules: SchedulesSettings
) {
  const [y, m] = month.split('-').map(Number);
  const daysCount = new Date(y, m, 0).getDate();
  const days = Array.from({ length: daysCount }, (_, i) => String(i + 1).padStart(2, '0'));
  const liburMap = Object.fromEntries(holidays.map((h) => [h.date, h.description]));
  const shiftWeeks = [schedules.shift1, schedules.shift2, schedules.shift3];

  const byKey = new Map<string, AttendanceRecord>();
  records.forEach((r) => byKey.set(`${r.nip}|${r.date}`, r));

  const head = ['NIP', 'Nama', 'Jabatan', ...days, 'H', 'T', 'I', 'S', 'A'];
  const rows = employees.map((emp) => {
    let hadir = 0;
    let telat = 0;
    let izin = 0;
    let sakit = 0;
    let alpa = 0;
    const week = shiftWeeks[shiftIndex(emp.shift)];

    const dayCells = days.map((d) => {
      const tgl = `${month}-${d}`;
      const rec = byKey.get(`${emp.nip}|${tgl}`);
      if (rec) {
        if (rec.status === 'Izin') {
          izin++;
          return 'I';
        }
        if (rec.status === 'Sakit') {
          sakit++;
          return 'S';
        }
        if (rec.status === 'Alpa') {
          alpa++;
          return 'A';
        }
        hadir++;
        if (rec.status === 'Terlambat') telat++;
        const mStr = rec.masukTime && rec.masukTime !== '-' ? rec.masukTime.slice(0, 5) : '-';
        const pStr = rec.pulangTime && rec.pulangTime !== '-' ? rec.pulangTime.slice(0, 5) : '-';
        return `${mStr}${rec.status === 'Terlambat' ? ' (T)' : ''}\n${pStr}`;
      }
      const dayIdx = new Date(y, m - 1, Number(d)).getDay();
      if (liburMap[tgl] || !week[dayIdx]?.masuk) return 'L';
      return '-';
    });

    return [emp.nip, emp.name, emp.jabatan || '-', ...dayCells, hadir, telat, izin, sakit, alpa];
  });

  const holidayNotes = holidays
    .filter((h) => h.date.startsWith(month))
    .map((h) => `Libur ${h.date}: ${h.description}`);

  return { head, rows, days, holidayNotes };
}

export function exportMonthlyReport(
  month: string,
  head: string[],
  rows: (string | number)[][],
  holidayNotes: string[],
  format: 'xlsx' | 'pdf',
  print: PrintConfig,
  schoolName: string,
  signatory: SignatorySettings
) {
  if (format === 'xlsx') {
    exportAoAToExcel([head, ...rows], `Rekap_${month}.xlsx`, `Rekap ${month}`);
  } else {
    exportTablePdf({
      title: `Rekap Kehadiran Pegawai ${schoolName}`.trim(),
      subtitle: `Bulan ${formatIndoDate(month)}`,
      head,
      body: rows,
      filename: `Rekap_${month}.pdf`,
      print: { ...print, orientasi: 'Lanskap' },
      signatory,
      schoolName,
      footnotes: holidayNotes,
      fontSize: 5.5,
    });
  }
}

export interface ComputedTukinRow {
  nip: string;
  name: string;
  total: number;
  pctLate: number;
  pctAlpha: number;
  pctSick: number;
  nLate: number;
  potLate: number;
  nAlpha: number;
  potAlpha: number;
  nSick: number;
  potSick: number;
  nIzin: number;
  totalPot: number;
  netPay: number;
}

export function exportTukinReport(
  month: string,
  rows: ComputedTukinRow[],
  format: 'xlsx' | 'pdf',
  schoolName: string,
  signatory: SignatorySettings
) {
  const head = [
    'NIP', 'Nama', 'Total Tukin', 'Terlambat', 'Pot. Telat',
    'Alpa', 'Pot. Alpa', 'Sakit', 'Pot. Sakit', 'Izin', 'Total Potongan', 'Bersih Diterima',
  ];
  const body = rows.map((r) => [
    r.nip,
    r.name,
    formatRupiah(r.total),
    `${r.nLate} x ${r.pctLate}%`,
    formatRupiah(r.potLate),
    `${r.nAlpha} x ${r.pctAlpha}%`,
    formatRupiah(r.potAlpha),
    `${r.nSick} x ${r.pctSick}%`,
    formatRupiah(r.potSick),
    r.nIzin,
    formatRupiah(r.totalPot),
    formatRupiah(r.netPay),
  ]);

  if (format === 'xlsx') {
    exportAoAToExcel([head, ...body], `Tukin_${month}.xlsx`, `Tukin ${month}`);
  } else {
    exportTablePdf({
      title: `Rekap Tunjangan Kinerja ${schoolName}`.trim(),
      subtitle: `Bulan ${formatIndoDate(month)}`,
      head,
      body,
      filename: `Tukin_${month}.pdf`,
      print: { orientasi: 'Lanskap', kertas: 'A4', kiri: 1, kanan: 1, atas: 1.5, bawah: 1.5 },
      signatory,
      schoolName,
      fontSize: 7.2,
    });
  }
}
