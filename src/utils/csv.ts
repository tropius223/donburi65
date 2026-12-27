import type { OperationLog, Sale, YearData } from '../types/index.ts';
import type { JournalEntry, LedgerEntry } from './bookkeeping.ts';
import { calculateApportionedExpense } from './accounting.ts';
import { resolveExpenseCategory, resolveExpenseColumns } from './accounts.ts';
import { normalizeAmountInput } from './formula.ts';

/** CSVセルのエスケープ（RFC 4180準拠） */
export const escapeCsvCell = (value: string | number | undefined | null): string => {
  const str = value === undefined || value === null ? '' : String(value);
  return `"${str.replace(/"/g, '""')}"`;
};

/** 2次元配列をCRLF区切りのCSV文字列へ変換 */
export const toCsvString = (rows: ReadonlyArray<ReadonlyArray<string | number | undefined | null>>): string => {
  return rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
};

/** ブラウザ上でBOM付きUTF-8 CSVをダウンロードさせる */
export const downloadCsvFile = (filename: string, rows: ReadonlyArray<ReadonlyArray<string | number | undefined | null>>): void => {
  const csv = toCsvString(rows);
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

export const buildJournalCsvRows = (entries: readonly JournalEntry[]): (string | number)[][] => {
  return [
    ['日付', '借方勘定科目', '借方金額', '貸方勘定科目', '貸方金額', '摘要'],
    ...entries.map((e) => [
      e.date,
      e.debitAccount,
      e.debitAmount,
      e.creditAccount,
      e.creditAmount,
      e.memo,
    ]),
  ];
};

export const buildLedgerCsvRows = (
  ledgerMap: Map<string, LedgerEntry[]>,
  targetAccount?: string
): (string | number)[][] => {
  const rows: (string | number)[][] = [
    ['勘定科目', '日付', '相手勘定科目', '摘要', '借方金額', '貸方金額', '残高'],
  ];
  const accounts = targetAccount
    ? ledgerMap.has(targetAccount)
      ? [targetAccount]
      : []
    : Array.from(ledgerMap.keys()).sort();

  for (const acc of accounts) {
    const entries = ledgerMap.get(acc) || [];
    for (const l of entries) {
      rows.push([acc, l.date, l.opponent, l.memo, l.debit, l.credit, l.balance]);
    }
  }
  return rows;
};

export const buildSalesCsvRows = (sales: readonly Sale[]): (string | number)[][] => {
  return [
    ['売上日', '入金日', '売上先', '摘要', '金額（円）', '源泉徴収税額（円）'],
    ...sales.map((s) => [
      s.salesDate,
      s.depositDate || '',
      s.client,
      s.memo || '',
      s.amount,
      s.withholdingTax || 0,
    ]),
  ];
};

export const buildExpensesCsvRows = (yearData: YearData, currentYear: string): (string | number)[][] => {
  const columns = resolveExpenseColumns(yearData);
  const rows: (string | number)[][] = [
    ['発生月', '発生日', '費目名', '勘定科目', '支払金額（按分前）', '按分率(%)', '経費計上額（按分後）', '摘要'],
  ];

  const sorted = [...yearData.expenses].sort((a, b) => a.month - b.month || a.colLabel.localeCompare(b.colLabel));
  for (const exp of sorted) {
    const category = resolveExpenseCategory(exp, columns);
    const col = columns.find((c) => c.label === exp.colLabel);
    const rate =
      exp.apportionRate ??
      col?.apportionRate ??
      (exp.isApportioned ? Math.round((yearData.apportionRate || 1) * 100) : 100);

    if (exp.details && exp.details.length > 0) {
      const sortedDetails = [...exp.details].sort((a, b) => a.date.localeCompare(b.date));
      for (const d of sortedDetails) {
        const apportioned = calculateApportionedExpense(d.amount, exp.isApportioned, yearData.apportionRate, exp.apportionRate);
        rows.push([exp.month, d.date, exp.colLabel, category, d.amount, rate, apportioned, d.memo || '']);
      }
    } else {
      const lastDay = new Date(parseInt(currentYear, 10), exp.month, 0).getDate();
      const dateStr = `${currentYear}-${String(exp.month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
      const apportioned = calculateApportionedExpense(exp.amount, exp.isApportioned, yearData.apportionRate, exp.apportionRate);
      rows.push([exp.month, dateStr, exp.colLabel, category, exp.amount, rate, apportioned, '（月まとめ）']);
    }
  }
  return rows;
};

export const buildLogsCsvRows = (logs: readonly OperationLog[]): (string | number)[][] => {
  return [
    ['日時', '操作内容', '詳細'],
    ...logs.map((log) => [log.timestamp, log.action, log.details || '']),
  ];
};

/**
 * CSVまたはTSV（スプレッドシートからのコピペ）テキストを2次元配列にパースする
 */
export const parseCsvText = (rawText: string): string[][] => {
  const text = rawText.replace(/^\uFEFF/, '').trim();
  if (!text) return [];

  // 最初の行でカンマよりタブが多ければTSVとして扱う
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const delimiter = tabCount > commaCount ? '\t' : ',';

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        currentRow.push(currentCell.trim());
        currentCell = '';
      } else if (ch === '\r' && next === '\n') {
        currentRow.push(currentCell.trim());
        if (currentRow.some((c) => c !== '')) rows.push(currentRow);
        currentRow = [];
        currentCell = '';
        i += 1;
      } else if (ch === '\n' || ch === '\r') {
        currentRow.push(currentCell.trim());
        if (currentRow.some((c) => c !== '')) rows.push(currentRow);
        currentRow = [];
        currentCell = '';
      } else {
        currentCell += ch;
      }
    }
  }

  currentRow.push(currentCell.trim());
  if (currentRow.some((c) => c !== '')) rows.push(currentRow);

  return rows;
};

/**
 * 様々な日本語日付表記を YYYY-MM-DD へ正規化する
 * 例: 2026/1/5, 2026-01-05, 2026年1月5日, 1/5 (fallbackYear使用)
 */
export const parseDateToIso = (raw: string, fallbackYear?: string): string | null => {
  const s = raw
    .trim()
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  if (!s) return null;

  // YYYY/MM/DD or YYYY-MM-DD or YYYY.MM.DD or YYYY年M月D日
  const fullMatch = s.match(/^(\d{4})[/\-.年](\d{1,2})[/\-.月](\d{1,2})日?/);
  if (fullMatch) {
    const y = parseInt(fullMatch[1], 10);
    const m = parseInt(fullMatch[2], 10);
    const d = parseInt(fullMatch[3], 10);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // YYYYMMDD (8桁)
  const compactMatch = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compactMatch) {
    const y = parseInt(compactMatch[1], 10);
    const m = parseInt(compactMatch[2], 10);
    const d = parseInt(compactMatch[3], 10);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // M/D or M月D日 (fallbackYearあり)
  if (fallbackYear && /^\d{4}$/.test(fallbackYear)) {
    const shortMatch = s.match(/^(\d{1,2})[/\-.月](\d{1,2})日?$/);
    if (shortMatch) {
      const m = parseInt(shortMatch[1], 10);
      const d = parseInt(shortMatch[2], 10);
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        return `${fallbackYear}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    }
  }

  return null;
};

/** CSVセルの金額表記を整数へ変換（マイナスは絶対値ではなく符号付き整数で返す） */
export const parseAmountCell = (raw: string): number | null => {
  const normalized = normalizeAmountInput(raw);
  if (!normalized) return null;
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) return null;
  const num = Number(normalized);
  if (!Number.isFinite(num)) return null;
  return Math.round(num);
};

export interface DetectedCsvColumns {
  hasHeader: boolean;
  dateCol: number;
  amountCol: number;
  memoCol: number;
  depositDateCol: number; // 売上取込用（なければ -1）
}

/**
 * クレカ明細・銀行明細・売上CSVの列役割を自動推測する
 */
export const detectCsvColumns = (rows: readonly (readonly string[])[]): DetectedCsvColumns => {
  if (rows.length === 0) {
    return { hasHeader: false, dateCol: 0, amountCol: 1, memoCol: -1, depositDateCol: -1 };
  }

  const first = rows[0];
  const headerKeywords = /日付|利用日|取引日|売上日|発生日|金額|利用金額|支払金額|出金|入金|摘要|利用店|内容|取引先|売上先|メモ|備考/;
  const hasHeader = first.some((cell) => headerKeywords.test(cell));

  let dateCol = -1;
  let depositDateCol = -1;
  let amountCol = -1;
  let memoCol = -1;

  if (hasHeader) {
    first.forEach((cell, idx) => {
      if (depositDateCol === -1 && /入金日/.test(cell)) {
        depositDateCol = idx;
      } else if (dateCol === -1 && /日付|利用日|取引日|売上日|発生日|年月日/.test(cell)) {
        dateCol = idx;
      }
      if (amountCol === -1 && /金額|支払総額|利用金額|出金|税込|合計/.test(cell) && !/源泉/.test(cell)) {
        amountCol = idx;
      }
      if (memoCol === -1 && /利用店|摘要|内容|取引先|売上先|店名|商品名|メモ|備考/.test(cell)) {
        memoCol = idx;
      }
    });
  }

  // ヘッダーから特定できない列をデータ行から推測
  const sampleRows = rows.slice(hasHeader ? 1 : 0, (hasHeader ? 1 : 0) + 10);
  const colCount = Math.max(...rows.map((r) => r.length));

  if (dateCol === -1) {
    for (let c = 0; c < colCount; c++) {
      if (sampleRows.some((r) => r[c] && parseDateToIso(r[c]) !== null)) {
        dateCol = c;
        break;
      }
    }
  }

  if (amountCol === -1) {
    for (let c = 0; c < colCount; c++) {
      if (c === dateCol || c === depositDateCol) continue;
      if (sampleRows.some((r) => r[c] && parseAmountCell(r[c]) !== null && Math.abs(parseAmountCell(r[c])!) > 0)) {
        amountCol = c;
        break;
      }
    }
  }

  if (memoCol === -1) {
    for (let c = 0; c < colCount; c++) {
      if (c === dateCol || c === amountCol || c === depositDateCol) continue;
      if (sampleRows.some((r) => r[c] && r[c].length > 0 && parseAmountCell(r[c]) === null && parseDateToIso(r[c]) === null)) {
        memoCol = c;
        break;
      }
    }
  }

  return {
    hasHeader,
    dateCol: dateCol === -1 ? 0 : dateCol,
    amountCol: amountCol === -1 ? Math.min(1, colCount - 1) : amountCol,
    memoCol,
    depositDateCol,
  };
};

/** ArrayBufferをUTF-8優先、文字化け(U+FFFD)があればShift_JISとしてデコードする */
export const decodeCsvBuffer = (buffer: ArrayBuffer): string => {
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
  if (!utf8.includes('\uFFFD')) {
    return utf8;
  }
  try {
    return new TextDecoder('shift_jis').decode(buffer);
  } catch {
    return utf8;
  }
};
