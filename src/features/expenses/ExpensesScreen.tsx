import React, { useState, useEffect, useRef } from 'react';
import { useStore } from '../../hooks/useStore';
import type { Expense, ExpenseColumn, ExpenseDetail } from '../../types';
import { calculateApportionedExpense } from '../../utils/accounting';
import {
  DEFAULT_AGGREGATED_CATEGORY,
  DETAILED_ACCOUNT_CATEGORY_META,
  MINIMAL_ACCOUNT_CATEGORY_META,
  consolidateDetailedCategories,
  generateUniqueColumnLabel,
  hasDetailedCategoriesInUse,
  isDetailedAccountCategory,
  isStandardAccountCategory,
  resolveExpenseColumns,
} from '../../utils/accounts';
import { evaluateAmountExpression } from '../../utils/formula';
import { buildExpensesCsvRows, downloadCsvFile } from '../../utils/csv';
import { CsvImportModal, type ImportedExpenseRow } from '../../components/CsvImportModal';

/** 家事按分率の根拠計算モーダル */
const ApportionCalcModal: React.FC<{
  col: ExpenseColumn;
  currentRate: number;
  onClose: () => void;
  onApply: (rate: number, basis: string) => void;
}> = ({ col, currentRate, onClose, onApply }) => {
  const [basisType, setBasisType] = useState<'area' | 'time' | 'manual'>('area');
  const [businessVal, setBusinessVal] = useState('');
  const [totalVal, setTotalVal] = useState('');
  const [manualRate, setManualRate] = useState(String(currentRate));
  const [basisNote, setBasisNote] = useState(col.apportionBasis || '');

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

  const bNum = parseFloat(businessVal);
  const tNum = parseFloat(totalVal);
  const computedRate =
    basisType === 'manual'
      ? Math.min(100, Math.max(1, parseInt(manualRate, 10) || 100))
      : bNum > 0 && tNum > 0
        ? Math.min(100, Math.max(1, Math.round((bNum / tNum) * 100)))
        : null;

  const autoBasisLabel =
    basisType === 'area' && bNum > 0 && tNum > 0
      ? `面積比 ${bNum}㎡ / ${tNum}㎡`
      : basisType === 'time' && bNum > 0 && tNum > 0
        ? `時間比 ${bNum}時間 / ${tNum}時間`
        : basisNote;

  const handleApply = () => {
    if (computedRate === null) return;
    onApply(computedRate, basisNote.trim() || autoBasisLabel);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 no-print"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="bg-white rounded-xl shadow-2xl w-full max-w-md overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-gray-200 bg-gray-50 flex justify-between items-center">
          <h3 className="font-bold text-sm text-gray-900">
            「{col.label}」の家事按分率・根拠設定
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 p-1"
            aria-label="閉じる"
          >
            ✕
          </button>
        </div>

        <div className="p-5 space-y-4 text-sm">
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ['area', '面積で計算'],
                ['time', '時間で計算'],
                ['manual', '率を直接指定'],
              ] as const
            ).map(([t, label]) => (
              <button
                key={t}
                type="button"
                onClick={() => setBasisType(t)}
                className={`py-2 px-2 rounded-md border text-xs font-bold transition-colors ${
                  basisType === t
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {basisType !== 'manual' ? (
            <div className="grid grid-cols-2 gap-3 bg-blue-50/60 p-3 rounded-lg border border-blue-100">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  {basisType === 'area' ? '事業用面積 (㎡)' : '事業使用時間 (h)'}
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={businessVal}
                  onChange={(e) => setBusinessVal(e.target.value)}
                  placeholder={basisType === 'area' ? '例: 8' : '例: 4'}
                  className="w-full rounded border border-gray-300 bg-white px-2.5 py-1.5 text-right"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  {basisType === 'area' ? '全体面積 (㎡)' : '全体の時間 (h)'}
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={totalVal}
                  onChange={(e) => setTotalVal(e.target.value)}
                  placeholder={basisType === 'area' ? '例: 40' : '例: 16'}
                  className="w-full rounded border border-gray-300 bg-white px-2.5 py-1.5 text-right"
                />
              </div>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">事業用按分率 (%)</label>
              <input
                type="number"
                min={1}
                max={100}
                value={manualRate}
                onChange={(e) => setManualRate(e.target.value)}
                className="w-full rounded border border-gray-300 px-3 py-1.5 text-right font-bold"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              按分根拠メモ（税務確認用の控え・任意）
            </label>
            <input
              type="text"
              value={basisNote}
              onChange={(e) => setBasisNote(e.target.value)}
              placeholder={autoBasisLabel || '例: 自宅40㎡のうち仕事部屋8㎡を使用'}
              className="w-full rounded border border-gray-300 px-3 py-1.5 text-xs"
            />
          </div>

          <div className="flex items-center justify-between bg-gray-50 border border-gray-200 rounded-lg px-3.5 py-2.5">
            <span className="text-xs text-gray-600">算出された按分率</span>
            <span className="text-lg font-bold text-blue-700">
              {computedRate !== null ? `${computedRate}%` : '—'}
            </span>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-gray-200 bg-gray-50 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded hover:bg-gray-50"
          >
            キャンセル
          </button>
          <button
            type="button"
            disabled={computedRate === null}
            onClick={handleApply}
            className="px-4 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 rounded"
          >
            反映する
          </button>
        </div>
      </div>
    </div>
  );
};

const ColumnHeader = ({
  col,
  colIndex,
  totalCols,
  onUpdate,
  onDelete,
  onMove,
  onOpenApportionCalc,
  globalApportionRate,
  accountMode,
}: {
  col: ExpenseColumn;
  colIndex: number;
  totalCols: number;
  onUpdate: (field: keyof ExpenseColumn, value: string | boolean | number) => void;
  onDelete: () => void;
  onMove: (direction: -1 | 1) => void;
  onOpenApportionCalc: () => void;
  globalApportionRate: number;
  accountMode: 'minimal' | 'full';
}) => {
  const [label, setLabel] = useState(col.label);
  const [rateInput, setRateInput] = useState(
    col.apportionRate ?? (col.isApportioned ? Math.round(globalApportionRate * 100) : 100)
  );

  useEffect(() => {
    setLabel(col.label);
    setRateInput(
      col.apportionRate ?? (col.isApportioned ? Math.round(globalApportionRate * 100) : 100)
    );
  }, [col, globalApportionRate]);

  const currentRate =
    col.apportionRate ?? (col.isApportioned ? Math.round(globalApportionRate * 100) : 100);
  const borderClass = currentRate < 100 ? 'border-blue-300' : 'border-gray-300';

  return (
    <th className={`border-b border-r ${borderClass} p-2 min-w-[146px] align-top bg-white relative group`}>
      <div className="absolute top-1 left-1 flex items-center gap-0.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 transition-opacity">
        {colIndex > 0 && (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => onMove(-1)}
            className="text-gray-400 hover:text-blue-600 p-0.5 text-xs"
            title="列を左へ移動"
          >
            ←
          </button>
        )}
        {colIndex < totalCols - 1 && (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => onMove(1)}
            className="text-gray-400 hover:text-blue-600 p-0.5 text-xs"
            title="列を右へ移動"
          >
            →
          </button>
        )}
      </div>
      <button
        type="button"
        tabIndex={-1}
        onClick={onDelete}
        className="absolute top-1 right-1 text-gray-400 hover:text-red-600 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 transition-opacity p-1"
        title="列を削除"
      >
        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
          <path
            fillRule="evenodd"
            d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
            clipRule="evenodd"
          />
        </svg>
      </button>
      <div className="mb-2 mt-4">
        <input
          type="text"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onBlur={() => {
            if (label !== col.label) onUpdate('label', label);
          }}
          className="w-full text-sm font-bold text-blue-700 bg-gray-50 border border-gray-200 rounded px-2 py-1 focus:ring-2 focus:ring-blue-500 focus:bg-white text-center"
          placeholder="内容"
        />
      </div>
      <div className="mb-2">
        <select
          value={col.category}
          onChange={(e) => onUpdate('category', e.target.value)}
          className="w-full text-xs text-gray-700 border border-gray-200 rounded px-1 py-1 focus:ring-2 focus:ring-blue-500"
          title="区別が必要な科目以外は「雑費（その他経費まとめ）」に集約する設計です"
        >
          {!isStandardAccountCategory(col.category) && (
            <option value={col.category} disabled>
              {col.category}
            </option>
          )}
          {accountMode === 'minimal' && isDetailedAccountCategory(col.category) && (
            <optgroup label="設定中の詳細科目（既存データ）">
              <option value={col.category}>{col.category}（詳細）</option>
            </optgroup>
          )}
          <optgroup label="基本科目（推奨・7科目）">
            {MINIMAL_ACCOUNT_CATEGORY_META.map((meta) => (
              <option key={meta.value} value={meta.value}>
                {meta.minimalLabel}
              </option>
            ))}
          </optgroup>
          {accountMode === 'full' && (
            <optgroup label="詳細科目（区別したい場合のみ）">
              {DETAILED_ACCOUNT_CATEGORY_META.map((meta) => (
                <option key={meta.value} value={meta.value}>
                  {meta.value}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </div>
      <div
        className={`flex items-center justify-between mt-1 border rounded px-1.5 py-1 transition-colors ${
          currentRate < 100 ? 'bg-blue-50 border-blue-300' : 'bg-white border-gray-200'
        }`}
        title={col.apportionBasis ? `按分根拠: ${col.apportionBasis}` : '「按分:」をクリックして面積・時間から計算'}
      >
        <button
          type="button"
          tabIndex={-1}
          onClick={onOpenApportionCalc}
          className={`text-[10px] font-medium underline decoration-dotted hover:text-blue-800 ${
            currentRate < 100 ? 'text-blue-700' : 'text-gray-500'
          }`}
        >
          按分:
        </button>
        <div className="flex items-center">
          <input
            type="text"
            inputMode="numeric"
            value={rateInput}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            }}
            onChange={(e) => setRateInput(parseInt(e.target.value, 10) || 0)}
            onBlur={() => {
              let validRate = rateInput;
              if (isNaN(validRate) || validRate < 1) validRate = 1;
              if (validRate > 100) validRate = 100;
              setRateInput(validRate);
              if (validRate !== col.apportionRate) {
                onUpdate('apportionRate', validRate);
              }
            }}
            className={`w-10 text-xs text-right focus:outline-none font-bold bg-transparent ${
              currentRate < 100 ? 'text-blue-700' : 'text-gray-700'
            }`}
          />
          <span className={`text-[10px] ml-0.5 ${currentRate < 100 ? 'text-blue-700' : 'text-gray-500'}`}>
            %
          </span>
        </div>
      </div>
      {col.apportionBasis && (
        <div
          className="mt-1 text-[10px] text-blue-600 truncate text-center font-normal"
          title={col.apportionBasis}
        >
          {col.apportionBasis}
        </div>
      )}
    </th>
  );
};

interface ModalTarget {
  month: number;
  col: ExpenseColumn;
  expense?: Expense;
  globalApportionRate: number;
}

const ExpenseDetailsModal = ({
  target,
  onClose,
  onSave,
  currentYear,
}: {
  target: ModalTarget;
  onClose: () => void;
  onSave: (
    month: number,
    colLabel: string,
    colCategory: string,
    colApportionRate: number,
    details: ExpenseDetail[]
  ) => void;
  currentYear: string;
}) => {
  const [details, setDetails] = useState<ExpenseDetail[]>(() => {
    if (target.expense?.details && target.expense.details.length > 0) {
      return target.expense.details;
    } else if (target.expense && target.expense.amount > 0) {
      const monthStr = String(target.month).padStart(2, '0');
      const lastDay = new Date(parseInt(currentYear, 10), target.month, 0).getDate();
      const defaultDate = `${currentYear}-${monthStr}-${String(lastDay).padStart(2, '0')}`;
      return [{ id: crypto.randomUUID(), date: defaultDate, amount: target.expense.amount }];
    }
    return [];
  });

  const [initialDetails] = useState(details);

  const monthStr = String(target.month).padStart(2, '0');
  const lastDay = new Date(parseInt(currentYear, 10), target.month, 0).getDate();
  const minDate = `${currentYear}-${monthStr}-01`;
  const maxDate = `${currentYear}-${monthStr}-${String(lastDay).padStart(2, '0')}`;

  const [newDate, setNewDate] = useState(minDate);
  const [newMemo, setNewMemo] = useState('');
  const [newAmountInput, setNewAmountInput] = useState('');
  const dateInputRef = useRef<HTMLInputElement>(null);

  const total = details.reduce((sum, d) => sum + d.amount, 0);
  const effectiveRate =
    target.col.apportionRate ??
    (target.col.isApportioned ? Math.round(target.globalApportionRate * 100) : 100);

  const commitSave = () => {
    onSave(target.month, target.col.label, target.col.category, effectiveRate, details);
  };

  const handleClose = () => {
    const isDetailsChanged = JSON.stringify(initialDetails) !== JSON.stringify(details);
    const isInputting = newMemo.trim() !== '' || newAmountInput.trim() !== '';

    if (isDetailsChanged || isInputting) {
      if (window.confirm('編集中の内容が保存されていません。破棄して閉じますか？')) {
        onClose();
      }
    } else {
      onClose();
    }
  };

  useEffect(() => {
    dateInputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        commitSave();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleAdd = () => {
    if (!newDate || !newAmountInput.trim()) return;
    const evaluated = evaluateAmountExpression(newAmountInput);
    if (evaluated === null || evaluated <= 0) return;

    setDetails([
      ...details,
      {
        id: crypto.randomUUID(),
        date: newDate,
        amount: evaluated,
        memo: newMemo.trim() || undefined,
      },
    ]);
    setNewMemo('');
    setNewAmountInput('');
    dateInputRef.current?.focus();
  };

  const handleDelete = (id: string) => {
    setDetails(details.filter((d) => d.id !== id));
  };

  const handleUpdateDetailMemo = (id: string, memo: string) => {
    setDetails(details.map((d) => (d.id === id ? { ...d, memo: memo.trim() || undefined } : d)));
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      handleAdd();
    }
  };

  const sortedDetails = [...details].sort((a, b) => a.date.localeCompare(b.date));

  return (
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-3 sm:p-4 no-print"
      onClick={handleClose}
    >
      <div
        className="bg-white rounded-xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 sm:px-6 sm:py-4 border-b border-gray-200 bg-gray-50 flex justify-between items-center gap-2">
          <div>
            <h3 className="font-bold text-sm sm:text-base text-gray-800 truncate">
              {target.month}月 - {target.col.label || '費目'} の日別明細
            </h3>
            <p className="text-[11px] text-gray-500 mt-0.5">
              摘要メモは仕訳帳・総勘定元帳に反映されます（Enterで追加 / Ctrl+Enterで保存）
            </p>
          </div>
          <button
            onClick={handleClose}
            className="text-gray-400 hover:text-gray-600 transition-colors p-1.5 min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0"
            aria-label="閉じる"
          >
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="p-4 sm:p-6 overflow-y-auto flex-1">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 mb-5 bg-blue-50/50 p-3.5 rounded-lg border border-blue-100">
            <div className="sm:col-span-3">
              <label className="block text-xs font-bold text-gray-600 mb-1">発生日</label>
              <input
                ref={dateInputRef}
                type="date"
                min={minDate}
                max={maxDate}
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                onKeyDown={handleKeyDown}
                className="w-full border border-gray-300 bg-white rounded focus:ring-blue-500 focus:border-blue-500 text-base sm:text-sm p-2 min-h-[44px] sm:min-h-0"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-bold text-gray-600 mb-1">摘要・メモ（任意）</label>
              <input
                type="text"
                value={newMemo}
                onChange={(e) => setNewMemo(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="例: Amazon USBハブ"
                className="w-full border border-gray-300 bg-white rounded focus:ring-blue-500 focus:border-blue-500 text-base sm:text-sm p-2 min-h-[44px] sm:min-h-0"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-bold text-gray-600 mb-1">金額 (数式可)</label>
              <input
                type="text"
                inputMode="decimal"
                value={newAmountInput}
                onChange={(e) => setNewAmountInput(e.target.value)}
                onKeyDown={handleKeyDown}
                className="w-full border border-gray-300 bg-white rounded focus:ring-blue-500 focus:border-blue-500 text-base sm:text-sm p-2 min-h-[44px] sm:min-h-0 text-right"
                placeholder="例: 1200+500"
              />
            </div>
            <div className="sm:col-span-2 flex items-end">
              <button
                type="button"
                onClick={handleAdd}
                disabled={!newDate || !newAmountInput.trim()}
                className="w-full bg-blue-600 text-white px-3 py-2 min-h-[44px] sm:min-h-0 rounded text-sm font-bold disabled:bg-blue-300 transition-colors shadow-sm whitespace-nowrap"
              >
                追加
              </button>
            </div>
          </div>

          <table className="min-w-full divide-y divide-gray-200 border border-gray-200 rounded-md overflow-hidden">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-3 py-2 text-left text-xs font-medium text-gray-500">発生日</th>
                <th className="px-3 py-2 text-left text-xs font-medium text-gray-500">摘要・メモ</th>
                <th className="px-3 py-2 text-right text-xs font-medium text-gray-500">金額 (円)</th>
                <th className="px-2 py-2 w-10"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 bg-white">
              {sortedDetails.map((d) => (
                <tr key={d.id} className="hover:bg-gray-50">
                  <td className="px-3 py-2 text-sm text-gray-800 whitespace-nowrap">{d.date}</td>
                  <td className="px-3 py-1.5 text-sm text-gray-700">
                    <input
                      type="text"
                      defaultValue={d.memo || ''}
                      onBlur={(e) => handleUpdateDetailMemo(d.id, e.target.value)}
                      placeholder="メモを追加..."
                      className="w-full border-0 bg-transparent text-sm text-gray-700 focus:ring-1 focus:ring-blue-400 rounded px-1 py-0.5"
                    />
                  </td>
                  <td className="px-3 py-2 text-sm text-right font-medium text-gray-800 whitespace-nowrap">
                    {d.amount.toLocaleString()}
                  </td>
                  <td className="px-2 py-1.5 text-center">
                    <button
                      type="button"
                      onClick={() => handleDelete(d.id)}
                      className="text-gray-400 hover:text-red-500 transition-colors min-h-[36px] min-w-[36px] inline-flex items-center justify-center"
                      aria-label="削除"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                        />
                      </svg>
                    </button>
                  </td>
                </tr>
              ))}
              {details.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-sm text-gray-400">
                    明細はありません。
                    <br />
                    (空のまま保存すると月まとめ入力に戻ります)
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot className="bg-blue-50/50 border-t border-blue-100">
              <tr>
                <td colSpan={2} className="px-3 py-3 font-bold text-sm text-blue-900">
                  合計金額
                </td>
                <td className="px-3 py-3 font-bold text-base text-right text-blue-700 whitespace-nowrap">
                  {total.toLocaleString()}
                </td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div className="px-4 py-3 sm:px-6 sm:py-4 border-t border-gray-200 bg-gray-50 flex justify-end gap-2 sm:gap-3">
          <button
            type="button"
            onClick={handleClose}
            className="flex-1 sm:flex-none px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded hover:bg-gray-50 transition-colors shadow-sm"
          >
            キャンセル
          </button>
          <button
            type="button"
            onClick={commitSave}
            className="flex-1 sm:flex-none px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-sm font-bold text-white bg-blue-600 rounded hover:bg-blue-700 transition-colors shadow-sm"
          >
            保存して反映
          </button>
        </div>
      </div>
    </div>
  );
};

const ExpenseCell: React.FC<{
  month: number;
  colIndex: number;
  col: ExpenseColumn;
  expense?: Expense;
  globalApportionRate: number;
  onAmountChange: (
    month: number,
    colLabel: string,
    colCategory: string,
    colApportionRate: number,
    value: string
  ) => void;
  onOpenModal: () => void;
  onCopyFromPrevious: () => void;
  onFillDownToYearEnd: (amount: number) => void;
}> = ({
  month,
  colIndex,
  col,
  expense,
  globalApportionRate,
  onAmountChange,
  onOpenModal,
  onCopyFromPrevious,
  onFillDownToYearEnd,
}) => {
  const amount = expense?.amount ?? '';
  const details = expense?.details || [];
  const hasDetails = details.length > 0;
  const isMultipleDetails = details.length > 1;
  const hasMemos = details.some((d) => Boolean(d.memo));

  const colApportionRate =
    col.apportionRate ?? (col.isApportioned ? Math.round(globalApportionRate * 100) : 100);

  const [display, setDisplay] = useState('');

  useEffect(() => {
    if (amount === '' || amount === 0) {
      setDisplay('');
    } else {
      const str = Number(amount).toLocaleString();
      setDisplay(colApportionRate < 100 ? `[${str}]` : str);
    }
  }, [amount, colApportionRate]);

  const commitCurrentDisplay = (): number => {
    const evaluated = evaluateAmountExpression(display);
    const num = evaluated === null ? Number(amount) || 0 : evaluated;
    if (num === 0) {
      setDisplay('');
    } else {
      const str = num.toLocaleString();
      setDisplay(colApportionRate < 100 ? `[${str}]` : str);
    }
    onAmountChange(month, col.label, col.category, colApportionRate, num.toString());
    return num;
  };

  const handleFocus = () => {
    if (isMultipleDetails || !display) return;
    const raw = display.replace(/^\[|\]$/g, '');
    setDisplay(raw);
  };

  const handleBlur = () => {
    if (isMultipleDetails) return;
    commitCurrentDisplay();
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (isMultipleDetails) return;
    setDisplay(e.target.value);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;

    // スペースキー（半角・全角問わず）が押されたら日別ポップアップを開く
    if (e.key === ' ' || e.key === '　' || e.code === 'Space') {
      e.preventDefault();
      onOpenModal();
      return;
    }

    if (isMultipleDetails) {
      if (
        /^[0-9]$/.test(e.key) ||
        e.key === 'Backspace' ||
        e.key === 'Delete' ||
        e.key === '+' ||
        e.key === '＋'
      ) {
        e.preventDefault();
        onOpenModal();
      }
      return;
    }

    // Alt+D または Ctrl+Shift+ArrowDown で12月まで一括コピー（固定費向け）
    if (
      (e.altKey && e.key.toLowerCase() === 'd') ||
      ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'ArrowDown')
    ) {
      e.preventDefault();
      const val = commitCurrentDisplay();
      onFillDownToYearEnd(val);
      return;
    }

    // 空セルでの + キーは従来通り前月コピー（数値入力中の + は電卓数式入力を許可）
    if ((e.key === '+' || e.key === '＋') && display.trim() === '') {
      e.preventDefault();
      onCopyFromPrevious();
      return;
    }

    const target = e.currentTarget;
    const selectionStart = target.selectionStart;
    const selectionEnd = target.selectionEnd;
    const valueLength = target.value.length;

    let nextCol = colIndex;
    let nextMonth = month;
    let shouldMove = false;

    switch (e.key) {
      case 'Enter':
        e.preventDefault();
        commitCurrentDisplay();
        nextMonth = e.shiftKey ? month - 1 : month + 1;
        shouldMove = true;
        break;
      case 'ArrowDown':
        e.preventDefault();
        nextMonth = month + 1;
        shouldMove = true;
        break;
      case 'ArrowUp':
        e.preventDefault();
        nextMonth = month - 1;
        shouldMove = true;
        break;
      case 'ArrowLeft':
        if (selectionStart === 0 && selectionEnd === 0) {
          e.preventDefault();
          nextCol = colIndex - 1;
          shouldMove = true;
        }
        break;
      case 'ArrowRight':
        if (selectionStart === valueLength && selectionEnd === valueLength) {
          e.preventDefault();
          nextCol = colIndex + 1;
          shouldMove = true;
        }
        break;
    }

    if (shouldMove) {
      const nextInput = document.getElementById(`expense-input-${nextCol}-${nextMonth}`);
      if (nextInput) {
        nextInput.focus();
      }
    }
  };

  const apportioned =
    colApportionRate < 100 && amount !== ''
      ? calculateApportionedExpense(
          Number(amount),
          colApportionRate < 100,
          globalApportionRate,
          colApportionRate
        )
      : 0;
  const cellBorder = colApportionRate < 100 ? 'border-blue-300' : 'border-gray-200';
  const bgColor = isMultipleDetails ? 'bg-gray-100' : 'bg-transparent focus:bg-white';
  const textColor = isMultipleDetails ? 'text-gray-500 font-bold' : 'text-gray-900';

  return (
    <td className={`border-b border-r ${cellBorder} p-0 relative group`}>
      <div className="absolute top-1 left-1 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 transition-opacity z-10 flex items-center gap-0.5">
        <button
          type="button"
          tabIndex={-1}
          onClick={onOpenModal}
          className="bg-white border border-blue-200 text-blue-600 text-[10px] font-bold px-1.5 py-0.5 rounded shadow-sm hover:bg-blue-50 transition-colors"
        >
          {hasDetails ? `日別(${details.length})` : '(日別)'}
        </button>
      </div>
      {hasMemos && (
        <span
          className="absolute bottom-0.5 left-1 w-1.5 h-1.5 rounded-full bg-blue-500 pointer-events-none"
          title="摘要メモあり"
        />
      )}
      <div className="relative w-full h-full">
        <input
          id={`expense-input-${colIndex}-${month}`}
          type="text"
          inputMode="decimal"
          readOnly={hasDetails && isMultipleDetails}
          className={`w-full border-0 ${bgColor} py-3 px-2 text-right text-base md:text-sm focus:ring-2 focus:ring-inset focus:ring-blue-500 ${textColor}`}
          value={display}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          placeholder={hasDetails ? '' : '0'}
          title={
            isMultipleDetails
              ? '日別明細が複数存在します。編集はSpaceキーまたは(日別)ボタンから行ってください。'
              : '数式入力可（例: 1200+500） / 空欄で+前月コピー / Alt+Dで12月まで一括コピー / Spaceで日別明細'
          }
        />
        {colApportionRate < 100 && amount !== '' && amount !== 0 && (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-blue-700 opacity-0 group-hover:opacity-100 group-focus-within:opacity-0 pointer-events-none bg-white/90">
            按分後 {apportioned.toLocaleString()}
          </div>
        )}
      </div>
    </td>
  );
};

// スマホ表示用の月別費目入力カード
const MobileExpenseCard: React.FC<{
  month: number;
  col: ExpenseColumn;
  expense?: Expense;
  prevMonthAmount?: number;
  columnTotal: number;
  globalApportionRate: number;
  accountMode: 'minimal' | 'full';
  isSettingsOpen: boolean;
  onToggleSettings: () => void;
  onUpdateColumn: (field: keyof ExpenseColumn, value: string | boolean | number) => void;
  onDeleteColumn: () => void;
  onOpenApportionCalc: () => void;
  onAmountChange: (
    month: number,
    colLabel: string,
    colCategory: string,
    colApportionRate: number,
    value: string
  ) => void;
  onOpenModal: () => void;
  onCopyFromPrevious: () => void;
  onFillDownToYearEnd: (amount: number) => void;
}> = ({
  month,
  col,
  expense,
  prevMonthAmount,
  columnTotal,
  globalApportionRate,
  accountMode,
  isSettingsOpen,
  onToggleSettings,
  onUpdateColumn,
  onDeleteColumn,
  onOpenApportionCalc,
  onAmountChange,
  onOpenModal,
  onCopyFromPrevious,
  onFillDownToYearEnd,
}) => {
  const amount = expense?.amount ?? 0;
  const details = expense?.details || [];
  const hasDetails = details.length > 0;
  const isMultipleDetails = details.length > 1;
  const colApportionRate =
    col.apportionRate ?? (col.isApportioned ? Math.round(globalApportionRate * 100) : 100);
  const apportioned =
    colApportionRate < 100 && amount > 0
      ? calculateApportionedExpense(amount, true, globalApportionRate, colApportionRate)
      : 0;

  const [isFocused, setIsFocused] = useState(false);
  const [draftAmount, setDraftAmount] = useState('');
  const [labelDraft, setLabelDraft] = useState<string | null>(null);
  const [rateDraft, setRateDraft] = useState<string | null>(null);

  const displayedAmount = isFocused ? draftAmount : amount === 0 ? '' : amount.toLocaleString();

  const handleFocus = () => {
    if (isMultipleDetails) return;
    setDraftAmount(amount === 0 ? '' : amount.toString());
    setIsFocused(true);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setDraftAmount(e.target.value);
  };

  const handleBlur = () => {
    if (isMultipleDetails) return;
    const evaluated = evaluateAmountExpression(draftAmount);
    const num = evaluated === null ? amount : evaluated;
    setIsFocused(false);
    if (num !== amount) {
      onAmountChange(month, col.label, col.category, colApportionRate, num.toString());
    }
  };

  return (
    <div className={`p-4 border-b border-gray-200 ${colApportionRate < 100 ? 'bg-blue-50/20' : 'bg-white'}`}>
      <div className="flex items-start justify-between gap-2 mb-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-bold text-sm text-blue-700 break-words">
              {col.label || '（費目名未設定）'}
            </span>
            <span className="text-[11px] bg-gray-100 text-gray-600 px-2 py-0.5 rounded border border-gray-200 whitespace-nowrap">
              {col.category}
            </span>
            {colApportionRate < 100 && (
              <span className="text-[11px] bg-blue-50 text-blue-700 font-medium px-2 py-0.5 rounded border border-blue-200 whitespace-nowrap">
                按分 {colApportionRate}%
              </span>
            )}
          </div>
          {col.apportionBasis && (
            <div className="text-[11px] text-blue-600 mt-0.5">根拠: {col.apportionBasis}</div>
          )}
        </div>
        <button
          type="button"
          onClick={onToggleSettings}
          className={`shrink-0 text-xs font-medium px-2.5 py-1.5 min-h-[36px] rounded border transition-colors ${
            isSettingsOpen
              ? 'bg-blue-50 text-blue-700 border-blue-300'
              : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
          }`}
        >
          {isSettingsOpen ? '閉じる' : '費目設定'}
        </button>
      </div>

      {isSettingsOpen && (
        <div className="mb-3 p-3 bg-gray-50 border border-gray-200 rounded-lg space-y-3">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">費目名（列名）</label>
            <input
              type="text"
              value={labelDraft ?? col.label}
              onChange={(e) => setLabelDraft(e.target.value)}
              onBlur={() => {
                if (labelDraft !== null && labelDraft !== col.label) {
                  onUpdateColumn('label', labelDraft);
                }
                setLabelDraft(null);
              }}
              placeholder="例: 家賃、光熱費"
              className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 min-h-[44px] text-base focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">勘定科目</label>
              <select
                value={col.category}
                onChange={(e) => onUpdateColumn('category', e.target.value)}
                className="w-full rounded-md border border-gray-300 bg-white px-2.5 py-2 min-h-[44px] text-base focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              >
                {!isStandardAccountCategory(col.category) && (
                  <option value={col.category} disabled>
                    {col.category}
                  </option>
                )}
                {accountMode === 'minimal' && isDetailedAccountCategory(col.category) && (
                  <optgroup label="設定中の詳細科目（既存データ）">
                    <option value={col.category}>{col.category}（詳細）</option>
                  </optgroup>
                )}
                <optgroup label="基本科目（推奨・7科目）">
                  {MINIMAL_ACCOUNT_CATEGORY_META.map((meta) => (
                    <option key={meta.value} value={meta.value}>
                      {meta.minimalLabel}
                    </option>
                  ))}
                </optgroup>
                {accountMode === 'full' && (
                  <optgroup label="詳細科目（区別したい場合のみ）">
                    {DETAILED_ACCOUNT_CATEGORY_META.map((meta) => (
                      <option key={meta.value} value={meta.value}>
                        {meta.value}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">家事按分率 (%)</label>
              <div className="relative">
                <input
                  type="text"
                  inputMode="numeric"
                  value={rateDraft ?? String(colApportionRate)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  }}
                  onChange={(e) => setRateDraft(e.target.value)}
                  onBlur={() => {
                    if (rateDraft !== null) {
                      let validRate = parseInt(rateDraft, 10);
                      if (isNaN(validRate) || validRate < 1) validRate = 1;
                      if (validRate > 100) validRate = 100;
                      if (validRate !== col.apportionRate) {
                        onUpdateColumn('apportionRate', validRate);
                      }
                      setRateDraft(null);
                    }
                  }}
                  className="w-full rounded-md border border-gray-300 bg-white pl-3 pr-8 py-2 min-h-[44px] text-base text-right font-medium focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
                <span className="absolute inset-y-0 right-3 flex items-center text-sm text-gray-500 pointer-events-none">
                  %
                </span>
              </div>
            </div>
          </div>
          <div className="flex justify-between items-center pt-1 gap-2">
            <button
              type="button"
              onClick={onOpenApportionCalc}
              className="text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded px-3 py-2 min-h-[38px]"
            >
              面積・時間から按分計算
            </button>
            <button
              type="button"
              onClick={onDeleteColumn}
              className="text-xs font-medium text-red-600 hover:text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded px-3 py-2 min-h-[38px]"
            >
              この費目列を削除
            </button>
          </div>
        </div>
      )}

      {isMultipleDetails ? (
        <button
          type="button"
          onClick={onOpenModal}
          className="w-full flex items-center justify-between rounded-md border border-blue-200 bg-gray-100 px-3 py-2.5 min-h-[44px] text-left hover:bg-blue-50 transition-colors"
        >
          <span className="text-xs font-bold text-blue-600">日別明細 ({details.length}件) を編集</span>
          <span className="text-base font-bold text-gray-800 whitespace-nowrap">
            {amount.toLocaleString()} 円
          </span>
        </button>
      ) : (
        <div className="relative">
          <input
            type="text"
            inputMode="decimal"
            value={displayedAmount}
            onFocus={handleFocus}
            onChange={handleChange}
            onBlur={handleBlur}
            placeholder="0（数式可: 1200+500）"
            className={`w-full rounded-md border pl-3 pr-8 py-2 min-h-[44px] text-base text-right font-medium focus:ring-2 focus:ring-blue-500 focus:border-blue-500 ${
              hasDetails ? 'bg-gray-100 border-gray-300' : 'bg-white border-gray-300'
            }`}
          />
          <span className="absolute inset-y-0 right-3 flex items-center text-sm text-gray-400 pointer-events-none">
            円
          </span>
        </div>
      )}

      {colApportionRate < 100 && amount > 0 && (
        <div className="mt-1.5 text-xs text-blue-700 text-right font-medium">
          按分後（経費計上額）: {apportioned.toLocaleString()} 円
        </div>
      )}

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenModal}
            className="text-xs font-bold text-blue-600 bg-white border border-blue-200 hover:bg-blue-50 rounded px-2.5 py-1.5 min-h-[36px] transition-colors"
          >
            {hasDetails ? `日別明細 (${details.length}件)` : '日別で入力'}
          </button>
          {month > 1 && !isMultipleDetails && (
            <button
              type="button"
              onClick={onCopyFromPrevious}
              className="text-xs font-medium text-gray-600 bg-gray-50 border border-gray-200 hover:bg-gray-100 rounded px-2.5 py-1.5 min-h-[36px] transition-colors"
            >
              前月コピー{prevMonthAmount ? ` (${prevMonthAmount.toLocaleString()})` : ''}
            </button>
          )}
          {month < 12 && amount > 0 && !isMultipleDetails && (
            <button
              type="button"
              onClick={() => onFillDownToYearEnd(amount)}
              className="text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded px-2.5 py-1.5 min-h-[36px] transition-colors"
            >
              12月まで反映
            </button>
          )}
        </div>
        <span className="text-xs text-gray-500 whitespace-nowrap">
          年間計: <strong className="text-gray-700">{columnTotal.toLocaleString()}</strong> 円
        </span>
      </div>
    </div>
  );
};

export const ExpensesScreen: React.FC = () => {
  const currentYearData = useStore((state) => state.getCurrentYearData());
  const appData = useStore((state) => state.appData);
  const setAppData = useStore((state) => state.setAppData);
  const currentYear = useStore((state) => state.currentYear);
  const addLog = useStore((state) => state.addLog);

  const [modalTarget, setModalTarget] = useState<ModalTarget | null>(null);
  const [apportionCalcIdx, setApportionCalcIdx] = useState<number | null>(null);
  const [showCsvImport, setShowCsvImport] = useState(false);
  const [selectedMonth, setSelectedMonth] = useState<number>(() => new Date().getMonth() + 1);
  const [mobileView, setMobileView] = useState<'month' | 'table'>('month');
  const [expandedColIndex, setExpandedColIndex] = useState<number | null>(null);

  if (!currentYearData || !appData) {
    return <div className="p-8 text-center text-gray-500">データを読み込み中です...</div>;
  }

  const expenses = currentYearData.expenses || [];
  const columns = resolveExpenseColumns(currentYearData);
  const globalRate = currentYearData.apportionRate ?? 1;
  const accountMode: 'minimal' | 'full' = currentYearData.accountMode ?? 'minimal';
  const hasDetailedInUse = hasDetailedCategoriesInUse(columns, expenses);

  const handleChangeAccountMode = (nextMode: 'minimal' | 'full') => {
    if (accountMode === nextMode) return;
    setAppData({
      ...appData,
      years: {
        ...appData.years,
        [currentYear]: {
          ...currentYearData,
          accountMode: nextMode,
        },
      },
    });
    addLog('勘定科目表示モードの変更', nextMode === 'minimal' ? 'シンプル（7科目）' : '全18科目');
  };

  const handleConsolidateDetailed = () => {
    const confirmed = window.confirm(
      '詳細科目（水道光熱費・通信費・消耗品費など）を「雑費（その他経費まとめ）」に集約しますか？\n\n' +
        '・列名、按分率、入力済み金額、日別明細はそのまま維持されます。\n' +
        '・税務上区別が必要な科目（地代家賃・接待交際費・給料賃金・外注工賃・減価償却費・租税公課）は変更されません。'
    );
    if (!confirmed) return;

    const result = consolidateDetailedCategories(columns, expenses);
    setAppData({
      ...appData,
      years: {
        ...appData.years,
        [currentYear]: {
          ...currentYearData,
          expenseColumns: result.columns,
          expenses: result.expenses,
          accountMode: 'minimal',
        },
      },
    });
    addLog('詳細科目の集約', `${result.changedColumnsCount}列を雑費へ集約しました`);
  };

  const handleUpdateColumn = (
    colIndex: number,
    field: keyof ExpenseColumn,
    value: string | boolean | number
  ) => {
    const yearData = appData.years[currentYear];
    const newColumns = [...columns];
    const oldLabel = newColumns[colIndex].label;

    newColumns[colIndex] = {
      ...newColumns[colIndex],
      [field]: value,
      ...(field === 'apportionRate' ? { isApportioned: (value as number) < 100 } : {}),
    };

    let newExpenses = [...expenses];

    if (field === 'label' && oldLabel !== value) {
      newExpenses = newExpenses.map((e) =>
        e.colLabel === oldLabel ? { ...e, colLabel: value as string } : e
      );
    }
    if (field === 'category') {
      newExpenses = newExpenses.map((e) =>
        e.colLabel === newColumns[colIndex].label ? { ...e, category: value as string } : e
      );
    }
    if (field === 'apportionRate') {
      newExpenses = newExpenses.map((e) =>
        e.colLabel === newColumns[colIndex].label
          ? { ...e, apportionRate: value as number, isApportioned: (value as number) < 100 }
          : e
      );
    } else if (field === 'isApportioned') {
      newExpenses = newExpenses.map((e) =>
        e.colLabel === newColumns[colIndex].label ? { ...e, isApportioned: value as boolean } : e
      );
    }

    setAppData({
      ...appData,
      years: {
        ...appData.years,
        [currentYear]: {
          ...yearData,
          expenses: newExpenses,
          expenseColumns: newColumns,
        },
      },
    });
    addLog('費用列の更新', `対象: ${oldLabel} -> ${field} を変更`);
  };

  const handleApplyApportionCalc = (colIndex: number, rate: number, basis: string) => {
    const yearData = appData.years[currentYear];
    const newColumns = [...columns];
    const targetCol = newColumns[colIndex];
    newColumns[colIndex] = {
      ...targetCol,
      apportionRate: rate,
      isApportioned: rate < 100,
      apportionBasis: basis || undefined,
    };
    const newExpenses = expenses.map((e) =>
      e.colLabel === targetCol.label
        ? { ...e, apportionRate: rate, isApportioned: rate < 100 }
        : e
    );
    setAppData({
      ...appData,
      years: {
        ...appData.years,
        [currentYear]: {
          ...yearData,
          expenseColumns: newColumns,
          expenses: newExpenses,
        },
      },
    });
    addLog('家事按分率の設定', `対象: ${targetCol.label}, ${rate}%${basis ? ` (${basis})` : ''}`);
  };

  const handleMoveColumn = (colIndex: number, direction: -1 | 1) => {
    const targetIdx = colIndex + direction;
    if (targetIdx < 0 || targetIdx >= columns.length) return;
    const newColumns = [...columns];
    const [moved] = newColumns.splice(colIndex, 1);
    newColumns.splice(targetIdx, 0, moved);
    setAppData({
      ...appData,
      years: {
        ...appData.years,
        [currentYear]: {
          ...currentYearData,
          expenseColumns: newColumns,
        },
      },
    });
  };

  const handleAddColumn = () => {
    const yearData = appData.years[currentYear];
    const nextLabel = generateUniqueColumnLabel(columns);
    const newColumns = [
      ...columns,
      { label: nextLabel, category: DEFAULT_AGGREGATED_CATEGORY, isApportioned: false, apportionRate: 100 },
    ];

    setAppData({
      ...appData,
      years: {
        ...appData.years,
        [currentYear]: {
          ...yearData,
          expenseColumns: newColumns,
        },
      },
    });
    addLog('費用列の追加', `新しい列「${nextLabel}」（${DEFAULT_AGGREGATED_CATEGORY}）を追加しました`);
  };

  const handleDeleteColumn = (colIndex: number) => {
    if (!window.confirm('この列を削除してもよろしいですか？入力された金額も削除されます。')) return;

    const yearData = appData.years[currentYear];
    const labelToRemove = columns[colIndex].label;

    const newColumns = columns.filter((_, idx) => idx !== colIndex);
    const newExpenses = expenses.filter((e) => e.colLabel !== labelToRemove);

    setAppData({
      ...appData,
      years: {
        ...appData.years,
        [currentYear]: {
          ...yearData,
          expenses: newExpenses,
          expenseColumns: newColumns,
        },
      },
    });
    addLog('費用列の削除', `対象: ${labelToRemove}`);
  };

  const handleUpdateAmount = (
    month: number,
    colLabel: string,
    colCategory: string,
    colApportionRate: number,
    value: string
  ) => {
    const amount = parseInt(value, 10) || 0;
    const yearData = appData.years[currentYear];

    const newExpenses = [...expenses];
    const index = newExpenses.findIndex((e) => e.month === month && e.colLabel === colLabel);

    if (index > -1) {
      const existingExpense = newExpenses[index];
      if (amount === 0 && (!existingExpense.details || existingExpense.details.length === 0)) {
        newExpenses.splice(index, 1);
      } else {
        const updatedDetails =
          existingExpense.details?.length === 1
            ? [{ ...existingExpense.details[0], amount }]
            : existingExpense.details;

        newExpenses[index] = {
          ...existingExpense,
          amount,
          colLabel,
          category: colCategory,
          apportionRate: colApportionRate,
          isApportioned: colApportionRate < 100,
          details: updatedDetails,
        };
      }
    } else if (amount > 0) {
      newExpenses.push({
        id: crypto.randomUUID(),
        month,
        colLabel,
        category: colCategory,
        amount,
        isApportioned: colApportionRate < 100,
        apportionRate: colApportionRate,
      });
    }

    setAppData({
      ...appData,
      years: {
        ...appData.years,
        [currentYear]: {
          ...yearData,
          expenseColumns: yearData.expenseColumns ?? columns,
          expenses: newExpenses,
        },
      },
    });

    if (amount === 0) {
      addLog('費用データの削除', `${month}月, 列: ${colLabel}`);
    } else {
      addLog('費用データの更新', `${month}月, 列: ${colLabel}, 金額: ${amount}円`);
    }
  };

  const handleFillDownToYearEnd = (
    startMonth: number,
    colLabel: string,
    colCategory: string,
    colApportionRate: number,
    amount: number
  ) => {
    if (startMonth >= 12 || amount <= 0) return;
    const yearData = appData.years[currentYear];
    const newExpenses = [...expenses];

    for (let m = startMonth; m <= 12; m++) {
      const idx = newExpenses.findIndex((e) => e.month === m && e.colLabel === colLabel);
      if (idx > -1) {
        // 複数の日別明細がある月は上書きせず保護
        if ((newExpenses[idx].details?.length || 0) > 1) continue;
        const updatedDetails =
          newExpenses[idx].details?.length === 1
            ? [{ ...newExpenses[idx].details![0], amount }]
            : newExpenses[idx].details;
        newExpenses[idx] = {
          ...newExpenses[idx],
          amount,
          category: colCategory,
          apportionRate: colApportionRate,
          isApportioned: colApportionRate < 100,
          details: updatedDetails,
        };
      } else {
        newExpenses.push({
          id: crypto.randomUUID(),
          month: m,
          colLabel,
          category: colCategory,
          amount,
          isApportioned: colApportionRate < 100,
          apportionRate: colApportionRate,
        });
      }
    }

    setAppData({
      ...appData,
      years: {
        ...appData.years,
        [currentYear]: {
          ...yearData,
          expenseColumns: yearData.expenseColumns ?? columns,
          expenses: newExpenses,
        },
      },
    });
    addLog('固定費の一括反映', `${colLabel}: ${startMonth}月〜12月に ${amount.toLocaleString()}円 を反映`);
  };

  const handleSaveDetails = (
    month: number,
    colLabel: string,
    colCategory: string,
    colApportionRate: number,
    details: ExpenseDetail[]
  ) => {
    const yearData = appData.years[currentYear];
    const newExpenses = [...expenses];
    const index = newExpenses.findIndex((e) => e.month === month && e.colLabel === colLabel);

    const totalAmount = details.reduce((sum, d) => sum + d.amount, 0);

    if (index > -1) {
      if (totalAmount === 0 && details.length === 0) {
        newExpenses.splice(index, 1);
      } else {
        newExpenses[index] = {
          ...newExpenses[index],
          amount: totalAmount,
          details,
          category: colCategory,
          apportionRate: colApportionRate,
          isApportioned: colApportionRate < 100,
        };
      }
    } else if (details.length > 0 || totalAmount > 0) {
      newExpenses.push({
        id: crypto.randomUUID(),
        month,
        colLabel,
        category: colCategory,
        amount: totalAmount,
        isApportioned: colApportionRate < 100,
        apportionRate: colApportionRate,
        details,
      });
    }

    setAppData({
      ...appData,
      years: {
        ...appData.years,
        [currentYear]: {
          ...yearData,
          expenseColumns: yearData.expenseColumns ?? columns,
          expenses: newExpenses,
        },
      },
    });
    setModalTarget(null);
    addLog('費用日別明細の更新', `${month}月, 列: ${colLabel}, 合計: ${totalAmount}円`);
  };

  const handleImportExpenses = (rows: ImportedExpenseRow[]) => {
    const yearData = appData.years[currentYear];
    const newExpenses = [...expenses];

    for (const row of rows) {
      const col = columns.find((c) => c.label === row.colLabel) || columns[0];
      if (!col) continue;
      const colRate =
        col.apportionRate ?? (col.isApportioned ? Math.round(globalRate * 100) : 100);
      const detailItem: ExpenseDetail = {
        id: crypto.randomUUID(),
        date: row.date,
        amount: row.amount,
        memo: row.memo || undefined,
      };

      const idx = newExpenses.findIndex((e) => e.month === row.month && e.colLabel === col.label);
      if (idx > -1) {
        const existing = newExpenses[idx];
        let baseDetails: ExpenseDetail[] = existing.details ? [...existing.details] : [];
        // 既存の月まとめ金額があれば末日明細として保持してから合算
        if (baseDetails.length === 0 && existing.amount > 0) {
          const lastDay = new Date(parseInt(currentYear, 10), row.month, 0).getDate();
          const endDate = `${currentYear}-${String(row.month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
          baseDetails = [{ id: crypto.randomUUID(), date: endDate, amount: existing.amount }];
        }
        const mergedDetails = [...baseDetails, detailItem];
        const total = mergedDetails.reduce((s, d) => s + d.amount, 0);
        newExpenses[idx] = {
          ...existing,
          amount: total,
          details: mergedDetails,
          category: col.category,
          apportionRate: colRate,
          isApportioned: colRate < 100,
        };
      } else {
        newExpenses.push({
          id: crypto.randomUUID(),
          month: row.month,
          colLabel: col.label,
          category: col.category,
          amount: row.amount,
          isApportioned: colRate < 100,
          apportionRate: colRate,
          details: [detailItem],
        });
      }
    }

    setAppData({
      ...appData,
      years: {
        ...appData.years,
        [currentYear]: {
          ...yearData,
          expenseColumns: yearData.expenseColumns ?? columns,
          expenses: newExpenses,
        },
      },
    });
    addLog('費用CSV一括取込', `${rows.length}件の日別明細を取り込みました`);
  };

  const getExpense = (month: number, label: string) => {
    return expenses.find((e) => e.month === month && e.colLabel === label);
  };

  const handleCopyFromPreviousMonth = (
    month: number,
    colLabel: string,
    colCategory: string,
    colApportionRate: number
  ) => {
    if (month <= 1) return;
    const prevExpense = getExpense(month - 1, colLabel);
    const amountToCopy = prevExpense ? prevExpense.amount.toString() : '0';
    handleUpdateAmount(month, colLabel, colCategory, colApportionRate, amountToCopy);
  };

  const calcExpAmount = (e: Expense) => {
    const col = columns.find((c) => c.label === e.colLabel);
    const itemRate = e.apportionRate ?? col?.apportionRate;
    return calculateApportionedExpense(e.amount, e.isApportioned, globalRate, itemRate);
  };

  const getColumnTotal = (label: string) => {
    return expenses
      .filter((e) => e.colLabel === label)
      .reduce((sum, e) => sum + calcExpAmount(e), 0);
  };

  const getRowTotal = (month: number) => {
    return expenses
      .filter((e) => e.month === month)
      .reduce((sum, e) => sum + calcExpAmount(e), 0);
  };

  const grandTotal = expenses.reduce((sum, e) => sum + calcExpAmount(e), 0);

  return (
    <div className="space-y-6">
      {modalTarget && (
        <ExpenseDetailsModal
          target={modalTarget}
          currentYear={currentYear}
          onClose={() => setModalTarget(null)}
          onSave={handleSaveDetails}
        />
      )}

      {apportionCalcIdx !== null && columns[apportionCalcIdx] && (
        <ApportionCalcModal
          col={columns[apportionCalcIdx]}
          currentRate={
            columns[apportionCalcIdx].apportionRate ??
            (columns[apportionCalcIdx].isApportioned ? Math.round(globalRate * 100) : 100)
          }
          onClose={() => setApportionCalcIdx(null)}
          onApply={(rate, basis) => handleApplyApportionCalc(apportionCalcIdx, rate, basis)}
        />
      )}

      {showCsvImport && (
        <CsvImportModal
          mode="expenses"
          currentYear={currentYear}
          expenseColumns={columns}
          onClose={() => setShowCsvImport(false)}
          onImportExpenses={handleImportExpenses}
        />
      )}

      <div className="bg-white shadow rounded-lg overflow-hidden flex flex-col">
        <div className="px-4 py-4 sm:py-5 sm:px-6 flex flex-col lg:flex-row lg:justify-between lg:items-center gap-4 border-b border-gray-200 bg-gray-50">
          <div>
            <h3 className="text-lg leading-6 font-medium text-gray-900">費用帳</h3>
            <p className="mt-1 text-xs sm:text-sm text-gray-600">
              このアプリでは、区別が必要な科目以外を
              <strong>「雑費（その他経費まとめ）」</strong>
              に集約して入力する設計を採用しています。列の名称や日別メモで内訳を残せます。
              ※科目区分の最終的な判断は、税務署または税理士へご確認ください。
              <br className="hidden sm:inline" />
              <span className="hidden md:inline">
                セル内で <code className="bg-gray-200/70 px-1 rounded">1200+500</code> の数式計算、
                <kbd className="bg-gray-200/70 px-1 rounded">Space</kbd> で日別明細・摘要メモ、
                <kbd className="bg-gray-200/70 px-1 rounded">+</kbd> で前月コピー、
                <kbd className="bg-gray-200/70 px-1 rounded">Alt+D</kbd> で12月まで一括入力できます。
              </span>
              <span className="md:hidden">
                月を選んで金額を入力でき、「費目設定」や「日別で入力」も自由に使えます。
              </span>
            </p>
            <details className="mt-2 text-xs text-gray-500">
              <summary className="cursor-pointer font-medium text-blue-700 hover:underline py-1">
                最小7科目の考え方（なぜ科目を絞っているのか）
              </summary>
              <div className="mt-2 p-3 bg-white border border-gray-200 rounded-md space-y-1.5 leading-relaxed">
                <p>
                  <strong>基本科目（7科目）：</strong>
                  地代家賃・接待交際費・給料賃金・外注工賃・減価償却費・租税公課（申告の内訳や税務確認で区別が必要な科目）＋
                  <strong>雑費</strong>（その他の事業経費まとめ）
                </p>
                <p>
                  科目を増やすほど「これは通信費？消耗品費？支払手数料？」という迷いと手間が増えます。列の名称（例：自宅按分経費、事業経費まとめ）や日別メモで内訳を残しつつ、科目は最小限に絞って記帳を続けやすくしています。
                </p>
                <p className="text-gray-400">
                  ※詳細に分類したい場合は切替から全18科目をいつでも選べます。勘定科目の区分は事業実態や継続性により異なるため、個別の判断は税務署または税理士へご確認ください。
                </p>
              </div>
            </details>
          </div>
          <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-3 shrink-0 border-t lg:border-t-0 border-gray-200 pt-3 lg:pt-0">
            <div className="flex items-baseline justify-between sm:block sm:text-right">
              <span className="text-xs sm:text-sm text-gray-500 sm:mr-2">全費用合計</span>
              <span className="text-xl sm:text-2xl font-bold text-gray-900 whitespace-nowrap">
                {grandTotal.toLocaleString()} <span className="text-sm sm:text-base font-normal">円</span>
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex rounded-md border border-gray-300 bg-white p-0.5 text-xs"
                role="group"
                aria-label="勘定科目表示モード"
              >
                <button
                  type="button"
                  onClick={() => handleChangeAccountMode('minimal')}
                  className={`px-2.5 py-1.5 sm:py-1 rounded font-medium transition-colors ${
                    accountMode === 'minimal'
                      ? 'bg-blue-600 text-white'
                      : 'text-gray-600 hover:bg-gray-100'
                  }`}
                >
                  シンプル（7科目）
                </button>
                <button
                  type="button"
                  onClick={() => handleChangeAccountMode('full')}
                  className={`px-2.5 py-1.5 sm:py-1 rounded font-medium transition-colors ${
                    accountMode === 'full'
                      ? 'bg-blue-600 text-white'
                      : 'text-gray-600 hover:bg-gray-100'
                  }`}
                >
                  全18科目
                </button>
              </div>
              {hasDetailedInUse && (
                <button
                  type="button"
                  onClick={handleConsolidateDetailed}
                  className="text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 px-2.5 py-1.5 rounded-md transition-colors"
                  title="地代家賃・接待交際費・給料賃金・外注工賃・減価償却費・租税公課以外の詳細科目を「雑費」へまとめます"
                >
                  詳細科目を雑費に集約
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowCsvImport(true)}
                className="text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2.5 py-1.5 rounded-md transition-colors"
                title="クレジットカード明細CSVやExcelから一括取込"
              >
                CSV取込
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadCsvFile(`費用帳_${currentYear}.csv`, buildExpensesCsvRows(currentYearData, currentYear))
                }
                className="text-xs font-medium text-gray-700 bg-white hover:bg-gray-100 border border-gray-300 px-2.5 py-1.5 rounded-md transition-colors"
              >
                CSV出力
              </button>
            </div>
          </div>
        </div>

        {/* モバイル用 表示切替タブ（月別入力 / 一覧表） */}
        <div className="md:hidden px-4 py-2.5 bg-white border-b border-gray-200">
          <div className="inline-flex rounded-lg bg-gray-100 p-1 w-full">
            <button
              type="button"
              onClick={() => setMobileView('month')}
              className={`flex-1 py-1.5 min-h-[38px] text-xs font-bold rounded-md transition-colors ${
                mobileView === 'month' ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-600'
              }`}
            >
              月別入力（スマホ向け）
            </button>
            <button
              type="button"
              onClick={() => setMobileView('table')}
              className={`flex-1 py-1.5 min-h-[38px] text-xs font-bold rounded-md transition-colors ${
                mobileView === 'table' ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-600'
              }`}
            >
              一覧表（12ヶ月）
            </button>
          </div>
        </div>

        {/* モバイル用 月別入力ビュー */}
        {mobileView === 'month' && (
          <div className="md:hidden">
            <div className="bg-gray-50 border-b border-gray-200 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedMonth((m) => (m > 1 ? m - 1 : 12))}
                  className="px-3 py-1.5 min-h-[40px] rounded-md border border-gray-300 bg-white text-xs font-bold text-gray-700 hover:bg-gray-100"
                >
                  ‹ 前月
                </button>
                <div className="text-center">
                  <div className="text-sm font-bold text-gray-900">{selectedMonth}月の費用</div>
                  <div className="text-xs text-gray-600">
                    月合計:{' '}
                    <span className="font-bold text-blue-700">
                      {getRowTotal(selectedMonth).toLocaleString()} 円
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedMonth((m) => (m < 12 ? m + 1 : 1))}
                  className="px-3 py-1.5 min-h-[40px] rounded-md border border-gray-300 bg-white text-xs font-bold text-gray-700 hover:bg-gray-100"
                >
                  翌月 ›
                </button>
              </div>
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => {
                  const hasMonthData = getRowTotal(m) > 0;
                  const isActive = selectedMonth === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setSelectedMonth(m)}
                      className={`shrink-0 min-w-[46px] min-h-[38px] px-2.5 py-1.5 rounded-full text-xs font-bold border transition-colors ${
                        isActive
                          ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                          : hasMonthData
                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                            : 'bg-white text-gray-600 border-gray-200'
                      }`}
                    >
                      {m}月
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              {columns.map((col, idx) => {
                const colRate =
                  col.apportionRate ?? (col.isApportioned ? Math.round(globalRate * 100) : 100);
                const prevExp = selectedMonth > 1 ? getExpense(selectedMonth - 1, col.label) : undefined;
                return (
                  <MobileExpenseCard
                    key={idx}
                    month={selectedMonth}
                    col={col}
                    expense={getExpense(selectedMonth, col.label)}
                    prevMonthAmount={prevExp?.amount}
                    columnTotal={getColumnTotal(col.label)}
                    globalApportionRate={globalRate}
                    accountMode={accountMode}
                    isSettingsOpen={expandedColIndex === idx}
                    onToggleSettings={() =>
                      setExpandedColIndex((cur) => (cur === idx ? null : idx))
                    }
                    onUpdateColumn={(field, value) => handleUpdateColumn(idx, field, value)}
                    onDeleteColumn={() => {
                      handleDeleteColumn(idx);
                      setExpandedColIndex(null);
                    }}
                    onOpenApportionCalc={() => setApportionCalcIdx(idx)}
                    onAmountChange={handleUpdateAmount}
                    onOpenModal={() =>
                      setModalTarget({
                        month: selectedMonth,
                        col,
                        expense: getExpense(selectedMonth, col.label),
                        globalApportionRate: globalRate,
                      })
                    }
                    onCopyFromPrevious={() =>
                      handleCopyFromPreviousMonth(selectedMonth, col.label, col.category, colRate)
                    }
                    onFillDownToYearEnd={(amt) =>
                      handleFillDownToYearEnd(selectedMonth, col.label, col.category, colRate, amt)
                    }
                  />
                );
              })}
            </div>

            <div className="p-4 bg-gray-50 border-t border-gray-200">
              <button
                type="button"
                onClick={() => {
                  const nextIndex = columns.length;
                  handleAddColumn();
                  setExpandedColIndex(nextIndex);
                }}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-lg border-2 border-dashed border-blue-300 bg-white text-blue-600 font-bold text-sm hover:bg-blue-50 transition-colors flex items-center justify-center gap-1.5"
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                  <path
                    fillRule="evenodd"
                    d="M10 5a1 1 0 011 1v3h3a1 1 0 110 2h-3v3a1 1 0 11-2 0v-3H6a1 1 0 110-2h3V6a1 1 0 011-1z"
                    clipRule="evenodd"
                  />
                </svg>
                費目（列）を追加
              </button>
            </div>
          </div>
        )}

        {/* PC標準 & モバイル一覧表モード共通テーブル（DOM上に常に1つだけ存在させ、PCキーボード移動IDを一意に維持） */}
        <div className={`${mobileView === 'table' ? 'block' : 'hidden md:block'} overflow-x-auto pb-4`}>
          <table className="min-w-full border-collapse">
            <thead>
              <tr className="bg-gray-100">
                <th className="sticky left-0 z-[5] bg-gray-100 border-b border-r border-gray-300 p-2 text-xs sm:text-sm font-bold text-gray-700 w-12 sm:w-20 align-middle text-center whitespace-nowrap">
                  発生月
                </th>
                {columns.map((col, idx) => (
                  <ColumnHeader
                    key={idx}
                    col={col}
                    colIndex={idx}
                    totalCols={columns.length}
                    onUpdate={(field, value) => handleUpdateColumn(idx, field, value)}
                    onDelete={() => handleDeleteColumn(idx)}
                    onMove={(dir) => handleMoveColumn(idx, dir)}
                    onOpenApportionCalc={() => setApportionCalcIdx(idx)}
                    globalApportionRate={globalRate}
                    accountMode={accountMode}
                  />
                ))}
                <th className="border-b border-r border-gray-300 bg-gray-50 w-16 align-middle text-center">
                  <button
                    type="button"
                    onClick={handleAddColumn}
                    className="text-blue-600 hover:text-blue-800 flex flex-col items-center justify-center w-full h-full p-2 text-xs"
                    title="列を追加"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 mb-1" viewBox="0 0 20 20" fill="currentColor">
                      <path
                        fillRule="evenodd"
                        d="M10 5a1 1 0 011 1v3h3a1 1 0 110 2h-3v3a1 1 0 11-2 0v-3H6a1 1 0 110-2h3V6a1 1 0 011-1z"
                        clipRule="evenodd"
                      />
                    </svg>
                    追加
                  </button>
                </th>
                <th className="border-b border-gray-300 p-2 text-sm font-bold text-gray-700 bg-gray-100 w-24 align-middle text-center">
                  合計
                </th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((month) => (
                <tr key={month} className="hover:bg-blue-50/30 transition-colors">
                  <td className="sticky left-0 z-[5] bg-white border-b border-r border-gray-200 p-2 text-sm font-medium text-gray-700 text-center">
                    {month}月
                  </td>
                  {columns.map((col, idx) => {
                    const colRate =
                      col.apportionRate ?? (col.isApportioned ? Math.round(globalRate * 100) : 100);
                    return (
                      <ExpenseCell
                        key={idx}
                        month={month}
                        colIndex={idx}
                        col={col}
                        expense={getExpense(month, col.label)}
                        globalApportionRate={globalRate}
                        onAmountChange={handleUpdateAmount}
                        onOpenModal={() =>
                          setModalTarget({
                            month,
                            col,
                            expense: getExpense(month, col.label),
                            globalApportionRate: globalRate,
                          })
                        }
                        onCopyFromPrevious={() =>
                          handleCopyFromPreviousMonth(month, col.label, col.category, colRate)
                        }
                        onFillDownToYearEnd={(amt) =>
                          handleFillDownToYearEnd(month, col.label, col.category, colRate, amt)
                        }
                      />
                    );
                  })}
                  <td className="border-b border-r border-gray-200 bg-gray-50/30"></td>
                  <td className="border-b border-gray-200 p-2 text-right text-sm font-bold bg-gray-50/50 text-gray-700">
                    {getRowTotal(month).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-gray-100 font-bold">
                <td className="sticky left-0 z-[5] bg-gray-100 border-r border-gray-300 p-2 text-center text-sm text-gray-700">
                  合計
                </td>
                {columns.map((col, idx) => (
                  <td key={idx} className="border-r border-gray-300 p-2 text-right text-sm text-gray-700">
                    {getColumnTotal(col.label).toLocaleString()}
                  </td>
                ))}
                <td className="border-r border-gray-300 bg-gray-100"></td>
                <td className="p-2 text-right text-sm text-blue-700 bg-blue-50">
                  {grandTotal.toLocaleString()}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
};
