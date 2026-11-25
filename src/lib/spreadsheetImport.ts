import * as XLSX from 'xlsx';
import type { FridayOfficerItem, SundaySyuruqItem } from '../types/mosque';

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  januari: 1,
  january: 1,
  feb: 2,
  februari: 2,
  february: 2,
  mar: 3,
  maret: 3,
  march: 3,
  apr: 4,
  april: 4,
  mei: 5,
  may: 5,
  jun: 6,
  juni: 6,
  june: 6,
  jul: 7,
  juli: 7,
  july: 7,
  agu: 8,
  agustus: 8,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  okt: 10,
  oktober: 10,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  des: 12,
  desember: 12,
  dec: 12,
  december: 12,
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isValidYmd(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(year, month - 1, day);
  return (
    dt.getFullYear() === year &&
    dt.getMonth() === month - 1 &&
    dt.getDate() === day
  );
}

function formatYmdParts(year: number, month: number, day: number): string {
  if (!isValidYmd(year, month, day)) return '';
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function normalizeExcelDateToYmd(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return formatYmdParts(value.getFullYear(), value.getMonth() + 1, value.getDate());
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return formatYmdParts(parsed.y, parsed.m, parsed.d);
    }
    return '';
  }

  let raw = String(value).trim();
  if (!raw) return '';

  // Strip optional Indonesian weekday prefix e.g. "Jum'at, 27 Nov 2026"
  raw = raw.replace(
    /^(senin|selasa|rabu|kamis|jumat|jum'at|jum’at|sabtu|minggu|ahad)\s*,?\s*/i,
    ''
  );

  // Numeric Excel serial passed as string
  if (/^\d{4,6}(\.\d+)?$/.test(raw)) {
    const num = Number(raw);
    if (num > 20000 && num < 100000) {
      const parsed = XLSX.SSF.parse_date_code(num);
      if (parsed && parsed.y && parsed.m && parsed.d) {
        return formatYmdParts(parsed.y, parsed.m, parsed.d);
      }
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY (format utama DD/MM/YYYY)
  const dmyMatch = raw.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    let year = Number(dmyMatch[3]);
    if (year < 100) year += 2000;
    return formatYmdParts(year, month, day);
  }

  // Fallback YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoMatch) {
    return formatYmdParts(
      Number(isoMatch[1]),
      Number(isoMatch[2]),
      Number(isoMatch[3])
    );
  }

  // DD Month YYYY (e.g. "27 Nov 2026", "27 November 2026")
  const textMonthMatch = raw.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (textMonthMatch) {
    const day = Number(textMonthMatch[1]);
    const monthKey = textMonthMatch[2].toLowerCase();
    const year = Number(textMonthMatch[3]);
    const month = MONTH_MAP[monthKey];
    if (month) {
      return formatYmdParts(year, month, day);
    }
  }

  return '';
}

function normalizeHeader(cell: unknown): string {
  return String(cell ?? '')
    .trim()
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/\s+/g, ' ');
}

function cleanText(cell: unknown): string {
  return String(cell ?? '').trim();
}

async function readFirstSheetRows(file: File): Promise<unknown[][]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: false });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('File spreadsheet kosong atau tidak memiliki lembar kerja.');
  }
  const sheet = workbook.Sheets[firstSheetName];
  return XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    raw: true,
  });
}

function findHeaderRow(
  rows: unknown[][],
  columnAliases: Record<string, string[]>
): { headerRowIndex: number; colIndex: Record<string, number> } | null {
  const maxScan = Math.min(rows.length, 15);
  for (let r = 0; r < maxScan; r++) {
    const row = rows[r] || [];
    const normalizedCells = row.map(normalizeHeader);
    const colIndex: Record<string, number> = {};

    for (const [key, aliases] of Object.entries(columnAliases)) {
      const idx = normalizedCells.findIndex((h) => aliases.includes(h));
      if (idx !== -1) {
        colIndex[key] = idx;
      }
    }

    if (Object.keys(colIndex).length === Object.keys(columnAliases).length) {
      return { headerRowIndex: r, colIndex };
    }
  }
  return null;
}

export async function parseFridayRosterSpreadsheet(
  file: File
): Promise<FridayOfficerItem[]> {
  const rows = await readFirstSheetRows(file);

  const headerMatch = findHeaderRow(rows, {
    date: ['tanggal', 'tamggal', 'tgl', 'date', 'tanggal jumat'],
    khatib: ['khotib', 'khatib'],
    imam: ['imam'],
    muadzin: ['muadzin', 'muadhin', 'muazin'],
  });

  if (!headerMatch) {
    throw new Error(
      'Header kolom tidak sesuai. Pastikan baris judul memiliki kolom: Tanggal, Khotib, Imam, Muadzin.'
    );
  }

  const { headerRowIndex, colIndex } = headerMatch;
  const items: FridayOfficerItem[] = [];
  const baseTs = Date.now();

  for (let r = headerRowIndex + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const rawDate = row[colIndex.date];
    const khatib = cleanText(row[colIndex.khatib]);
    const imam = cleanText(row[colIndex.imam]);
    const muadzin = cleanText(row[colIndex.muadzin]);

    const isEmptyRow =
      (rawDate === '' || rawDate === null || rawDate === undefined) &&
      !khatib &&
      !imam &&
      !muadzin;
    if (isEmptyRow) continue;

    const date = normalizeExcelDateToYmd(rawDate);
    if (!date) {
      throw new Error(
        `Format tanggal pada baris ${r + 1} tidak valid ("${String(rawDate ?? '')}"). Gunakan format DD/MM/YYYY (contoh: 27/11/2026).`
      );
    }

    items.push({
      id: `fri-imp-${baseTs}-${r}`,
      date,
      khatib: khatib || '-',
      imam: imam || '-',
      muadzin: muadzin || '-',
    });
  }

  if (items.length === 0) {
    throw new Error('Tidak ada data jadwal Jum\'at yang ditemukan di dalam file.');
  }

  return items;
}

export async function parseKajianRosterSpreadsheet(
  file: File
): Promise<SundaySyuruqItem[]> {
  const rows = await readFirstSheetRows(file);

  const headerMatch = findHeaderRow(rows, {
    date: ['tanggal', 'tamggal', 'tgl', 'date', 'tanggal kajian'],
    studyType: ['jenis', 'jenis kajian', 'kategori'],
    speaker: ['pemateri', 'penceramah', 'ustadz', 'narasumber'],
    topic: ['tema', 'tema kajian', 'topik', 'judul'],
  });

  if (!headerMatch) {
    throw new Error(
      'Header kolom tidak sesuai. Pastikan baris judul memiliki kolom: Tanggal, Jenis, Pemateri, Tema.'
    );
  }

  const { headerRowIndex, colIndex } = headerMatch;
  const items: SundaySyuruqItem[] = [];
  const baseTs = Date.now();

  for (let r = headerRowIndex + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const rawDate = row[colIndex.date];
    const studyType = cleanText(row[colIndex.studyType]);
    const speaker = cleanText(row[colIndex.speaker]);
    const topic = cleanText(row[colIndex.topic]);

    const isEmptyRow =
      (rawDate === '' || rawDate === null || rawDate === undefined) &&
      !studyType &&
      !speaker &&
      !topic;
    if (isEmptyRow) continue;

    const date = normalizeExcelDateToYmd(rawDate);
    if (!date) {
      throw new Error(
        `Format tanggal pada baris ${r + 1} tidak valid ("${String(rawDate ?? '')}"). Gunakan format DD/MM/YYYY (contoh: 27/11/2026).`
      );
    }

    items.push({
      id: `kaj-imp-${baseTs}-${r}`,
      date,
      studyType: studyType || 'Kajian Masjid',
      speaker: speaker || '-',
      topic: topic || '-',
    });
  }

  if (items.length === 0) {
    throw new Error('Tidak ada data jadwal kajian yang ditemukan di dalam file.');
  }

  return items;
}

export function formatYmdToDmy(ymd: string): string {
  const match = ymd.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return ymd;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function getNextWeekdayDateDmy(targetWeekday: number, offsetWeeks = 0): string {
  const dt = new Date();
  while (dt.getDay() !== targetWeekday) {
    dt.setDate(dt.getDate() + 1);
  }
  dt.setDate(dt.getDate() + offsetWeeks * 7);
  return `${pad2(dt.getDate())}/${pad2(dt.getMonth() + 1)}/${dt.getFullYear()}`;
}

export function downloadFridaySpreadsheetTemplate(): void {
  const rows = [
    ['Tanggal', 'Khotib', 'Imam', 'Muadzin'],
    [getNextWeekdayDateDmy(5, 0), 'Ustadz Ahmad Fauzi, Lc.', 'Ustadz Ahmad Fauzi, Lc.', 'Sdr. Bilal Rahman'],
    [getNextWeekdayDateDmy(5, 1), 'Ustadz Dr. Muhammad Ridwan', 'Ustadz Hasan Al-Banna', 'Sdr. Zaki Mubarak'],
  ];
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet['!cols'] = [{ wch: 15 }, { wch: 28 }, { wch: 28 }, { wch: 24 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, 'Petugas Jumat');
  XLSX.writeFile(wb, 'template-jadwal-petugas-jumat.xlsx');
}

export function downloadKajianSpreadsheetTemplate(): void {
  const rows = [
    ['Tanggal', 'Jenis', 'Pemateri', 'Tema'],
    [getNextWeekdayDateDmy(0, 0), 'Kajian Syuruq', 'Ustadz Ahmad Fauzi, Lc.', 'Menjaga Hati dengan Al-Quran'],
    [getNextWeekdayDateDmy(0, 1), "Kajian Ba'da Maghrib", 'Ustadz Dr. Muhammad Ridwan', 'Fiqih Ibadah Sehari-hari'],
  ];
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet['!cols'] = [{ wch: 15 }, { wch: 22 }, { wch: 28 }, { wch: 36 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, 'Jadwal Kajian');
  XLSX.writeFile(wb, 'template-jadwal-kajian.xlsx');
}
