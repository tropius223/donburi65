import React, { useState, useMemo, useEffect } from 'react';
import type { ExpenseColumn } from '../types';
import {
  decodeCsvBuffer,
  detectCsvColumns,
  parseAmountCell,
  parseCsvText,
  parseDateToIso,
} from '../utils/csv';

export interface ImportedExpenseRow {
  date: string;
  month: number;
  amount: number;
  memo: string;
  colLabel: string;
}

export interface ImportedSaleRow {
  salesDate: string;
  depositDate: string;
  client: string;
  amount: number;
  memo: string;
}

interface CsvImportModalProps {
  mode: 'expenses' | 'sales';
  currentYear: string;
  expenseColumns?: ExpenseColumn[];
  onClose: () => void;
  onImportExpenses?: (rows: ImportedExpenseRow[]) => void;
  onImportSales?: (rows: ImportedSaleRow[]) => void;
}

export const CsvImportModal: React.FC<CsvImportModalProps> = ({
  mode,
  currentYear,
  expenseColumns = [],
  onClose,
  onImportExpenses,
  onImportSales,
}) => {
  const [rawText, setRawText] = useState('');
  const [hasHeader, setHasHeader] = useState(true);
  const [dateCol, setDateCol] = useState(0);
  const [depositDateCol, setDepositDateCol] = useState(-1);
  const [amountCol, setAmountCol] = useState(1);
  const [memoCol, setMemoCol] = useState(-1);
  const [useAbsoluteAmount, setUseAbsoluteAmount] = useState(true);
  const [defaultColLabel, setDefaultColLabel] = useState(
    expenseColumns.find((c) => c.category === '雑費' && !c.isApportioned)?.label ||
      expenseColumns[0]?.label ||
      ''
  );
  const [rowColOverrides, setRowColOverrides] = useState<Record<number, string>>({});
  const [excludedRows, setExcludedRows] = useState<Set<number>>(new Set());

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const parsedRows = useMemo(() => parseCsvText(rawText), [rawText]);

  const applyAutoDetect = (text: string) => {
    setRawText(text);
    const rows = parseCsvText(text);
    const detected = detectCsvColumns(rows);
    setHasHeader(detected.hasHeader);
    setDateCol(detected.dateCol);
    setAmountCol(detected.amountCol);
    setMemoCol(detected.memoCol);
    setDepositDateCol(detected.depositDateCol);
    setExcludedRows(new Set());
    setRowColOverrides({});
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    const decoded = decodeCsvBuffer(buffer);
    applyAutoDetect(decoded);
  };

  const columnCount = useMemo(
    () => (parsedRows.length > 0 ? Math.max(...parsedRows.map((r) => r.length)) : 0),
    [parsedRows]
  );

  const headerLabels = useMemo(() => {
    const first = parsedRows[0] || [];
    return Array.from({ length: columnCount }, (_, i) =>
      hasHeader && first[i] ? `列${i + 1}: ${first[i]}` : `列${i + 1}`
    );
  }, [parsedRows, columnCount, hasHeader]);

  const dataRows = useMemo(() => {
    const startIdx = hasHeader ? 1 : 0;
    return parsedRows.slice(startIdx).map((row, idx) => {
      const isoDate = parseDateToIso(row[dateCol] || '', currentYear);
      const rawAmount = parseAmountCell(row[amountCol] || '');
      const amount =
        rawAmount === null ? null : useAbsoluteAmount ? Math.abs(rawAmount) : rawAmount;
      const memo = memoCol >= 0 ? (row[memoCol] || '').trim() : '';
      const depositDate =
        depositDateCol >= 0 ? parseDateToIso(row[depositDateCol] || '', currentYear) || '' : '';
      const isInYear = Boolean(isoDate && isoDate.startsWith(currentYear));
      const isValid = Boolean(isInYear && amount !== null && amount > 0);
      return {
        index: idx,
        isoDate,
        depositDate,
        amount,
        memo,
        isInYear,
        isValid,
      };
    });
  }, [parsedRows, hasHeader, dateCol, amountCol, memoCol, depositDateCol, currentYear, useAbsoluteAmount]);

  const selectedValidRows = useMemo(
    () => dataRows.filter((r) => r.isValid && !excludedRows.has(r.index)),
    [dataRows, excludedRows]
  );

  const outOfYearCount = useMemo(
    () => dataRows.filter((r) => r.isoDate && !r.isInYear).length,
    [dataRows]
  );

  const totalSelectedAmount = useMemo(
    () => selectedValidRows.reduce((sum, r) => sum + (r.amount || 0), 0),
    [selectedValidRows]
  );

  const toggleRow = (idx: number) => {
    setExcludedRows((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const handleConfirmImport = () => {
    if (selectedValidRows.length === 0) return;

    if (mode === 'expenses' && onImportExpenses) {
      const imported: ImportedExpenseRow[] = selectedValidRows.map((r) => ({
        date: r.isoDate!,
        month: parseInt(r.isoDate!.split('-')[1], 10),
        amount: r.amount!,
        memo: r.memo,
        colLabel: rowColOverrides[r.index] || defaultColLabel,
      }));
      onImportExpenses(imported);
    } else if (mode === 'sales' && onImportSales) {
      const imported: ImportedSaleRow[] = selectedValidRows.map((r) => ({
        salesDate: r.isoDate!,
        depositDate: r.depositDate,
        client: r.memo || '売上先未設定',
        amount: r.amount!,
        memo: '',
      }));
      onImportSales(imported);
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-3 sm:p-4 no-print"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="bg-white rounded-xl shadow-2xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-gray-200 bg-gray-50 flex justify-between items-center">
          <div>
            <h3 className="font-bold text-base text-gray-900">
              {mode === 'expenses'
                ? `費用データ CSV / コピペ一括取込（${currentYear}年）`
                : `売上データ CSV / コピペ一括取込（${currentYear}年）`}
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              クレジットカード明細CSV（UTF-8 / Shift-JIS）やExcel・スプレッドシートからの貼り付けに対応しています。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 p-1.5 rounded"
            aria-label="閉じる"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-start">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                1. CSVファイルを選択
              </label>
              <input
                type="file"
                accept=".csv,.tsv,.txt,text/csv"
                onChange={handleFileChange}
                className="block w-full text-xs text-gray-600 file:mr-3 file:py-2 file:px-3 file:rounded-md file:border file:border-blue-200 file:text-xs file:font-bold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                または CSV / Excelから直接貼り付け
              </label>
              <textarea
                rows={3}
                value={rawText}
                onChange={(e) => applyAutoDetect(e.target.value)}
                placeholder={
                  mode === 'expenses'
                    ? '例:\n2026/01/15,Amazon 事務用品,3280\n2026/01/20,Adobe Creative Cloud,7780'
                    : '例:\n2026/01/31,株式会社サンプル,150000'
                }
                className="w-full rounded-md border border-gray-300 px-2.5 py-1.5 text-xs font-mono focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          {parsedRows.length > 0 && (
            <>
              <div className="bg-blue-50/60 border border-blue-200 rounded-lg p-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-blue-900">2. 列の対応を確認（自動判定済み）</span>
                  <div className="flex flex-wrap items-center gap-4 text-xs text-gray-700">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hasHeader}
                        onChange={(e) => setHasHeader(e.target.checked)}
                      />
                      1行目をヘッダーとして除外
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={useAbsoluteAmount}
                        onChange={(e) => setUseAbsoluteAmount(e.target.checked)}
                      />
                      マイナス金額を正の値として取込
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-gray-600 mb-1">
                      {mode === 'expenses' ? '発生日列' : '売上日列'}
                    </label>
                    <select
                      value={dateCol}
                      onChange={(e) => setDateCol(Number(e.target.value))}
                      className="w-full rounded border border-gray-300 bg-white px-2 py-1.5 text-xs"
                    >
                      {headerLabels.map((lbl, idx) => (
                        <option key={idx} value={idx}>{lbl}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-gray-600 mb-1">金額列</label>
                    <select
                      value={amountCol}
                      onChange={(e) => setAmountCol(Number(e.target.value))}
                      className="w-full rounded border border-gray-300 bg-white px-2 py-1.5 text-xs"
                    >
                      {headerLabels.map((lbl, idx) => (
                        <option key={idx} value={idx}>{lbl}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-gray-600 mb-1">
                      {mode === 'expenses' ? '摘要・利用店列' : '売上先列'}
                    </label>
                    <select
                      value={memoCol}
                      onChange={(e) => setMemoCol(Number(e.target.value))}
                      className="w-full rounded border border-gray-300 bg-white px-2 py-1.5 text-xs"
                    >
                      <option value={-1}>（指定なし）</option>
                      {headerLabels.map((lbl, idx) => (
                        <option key={idx} value={idx}>{lbl}</option>
                      ))}
                    </select>
                  </div>

                  {mode === 'expenses' ? (
                    <div>
                      <label className="block text-[11px] font-medium text-gray-600 mb-1">取込先の費目列</label>
                      <select
                        value={defaultColLabel}
                        onChange={(e) => setDefaultColLabel(e.target.value)}
                        className="w-full rounded border border-gray-300 bg-white px-2 py-1.5 text-xs font-medium text-blue-700"
                      >
                        {expenseColumns.map((col, idx) => (
                          <option key={idx} value={col.label}>
                            {col.label}（{col.category}）
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-[11px] font-medium text-gray-600 mb-1">入金日列（任意）</label>
                      <select
                        value={depositDateCol}
                        onChange={(e) => setDepositDateCol(Number(e.target.value))}
                        className="w-full rounded border border-gray-300 bg-white px-2 py-1.5 text-xs"
                      >
                        <option value={-1}>（空欄・未回収）</option>
                        {headerLabels.map((lbl, idx) => (
                          <option key={idx} value={idx}>{lbl}</option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </div>

              {outOfYearCount > 0 && (
                <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">
                  ※ {currentYear}年以外のデータ（{outOfYearCount}件）は自動で対象外になっています。
                </div>
              )}

              <div className="border border-gray-200 rounded-lg overflow-hidden">
                <div className="max-h-64 overflow-y-auto">
                  <table className="min-w-full divide-y divide-gray-200 text-xs">
                    <thead className="bg-gray-100 sticky top-0">
                      <tr>
                        <th className="px-2.5 py-2 text-center w-10">取込</th>
                        <th className="px-2.5 py-2 text-left">{mode === 'expenses' ? '発生日' : '売上日'}</th>
                        {mode === 'sales' && depositDateCol >= 0 && (
                          <th className="px-2.5 py-2 text-left">入金日</th>
                        )}
                        <th className="px-2.5 py-2 text-left">{mode === 'expenses' ? '摘要' : '売上先'}</th>
                        <th className="px-2.5 py-2 text-right">金額（円）</th>
                        {mode === 'expenses' && <th className="px-2.5 py-2 text-left">費目列</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 bg-white">
                      {dataRows.map((row) => {
                        const checked = row.isValid && !excludedRows.has(row.index);
                        return (
                          <tr
                            key={row.index}
                            className={!row.isValid ? 'bg-gray-50 text-gray-400' : checked ? 'hover:bg-blue-50/40' : 'opacity-50'}
                          >
                            <td className="px-2.5 py-1.5 text-center">
                              <input
                                type="checkbox"
                                disabled={!row.isValid}
                                checked={checked}
                                onChange={() => toggleRow(row.index)}
                              />
                            </td>
                            <td className="px-2.5 py-1.5 whitespace-nowrap">
                              {row.isoDate || '日付不正'}
                              {row.isoDate && !row.isInYear && (
                                <span className="ml-1 text-[10px] text-amber-600">(年度外)</span>
                              )}
                            </td>
                            {mode === 'sales' && depositDateCol >= 0 && (
                              <td className="px-2.5 py-1.5 whitespace-nowrap">{row.depositDate || '未定'}</td>
                            )}
                            <td className="px-2.5 py-1.5 max-w-[220px] truncate" title={row.memo}>
                              {row.memo || '—'}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-medium whitespace-nowrap">
                              {row.amount !== null ? row.amount.toLocaleString() : '金額不正'}
                            </td>
                            {mode === 'expenses' && (
                              <td className="px-2.5 py-1.5">
                                <select
                                  disabled={!row.isValid}
                                  value={rowColOverrides[row.index] || defaultColLabel}
                                  onChange={(e) =>
                                    setRowColOverrides((prev) => ({
                                      ...prev,
                                      [row.index]: e.target.value,
                                    }))
                                  }
                                  className="rounded border border-gray-200 bg-white px-1.5 py-0.5 text-xs"
                                >
                                  {expenseColumns.map((col, idx) => (
                                    <option key={idx} value={col.label}>{col.label}</option>
                                  ))}
                                </select>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="px-5 py-3 border-t border-gray-200 bg-gray-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="text-xs text-gray-600">
            取込対象: <strong className="text-gray-900">{selectedValidRows.length}件</strong>
            {' ／ '}合計 <strong className="text-blue-700">{totalSelectedAmount.toLocaleString()}円</strong>
          </div>
          <div className="flex gap-2 justify-end">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50"
            >
              キャンセル
            </button>
            <button
              type="button"
              onClick={handleConfirmImport}
              disabled={selectedValidRows.length === 0 || (mode === 'expenses' && !defaultColLabel)}
              className="px-4 py-2 text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 rounded-md shadow-sm"
            >
              {selectedValidRows.length}件を取り込む
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
