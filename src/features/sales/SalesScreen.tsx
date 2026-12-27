import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useStore } from '../../hooks/useStore';
import type { Sale } from '../../types';
import { evaluateAmountExpression } from '../../utils/formula';
import { buildSalesCsvRows, downloadCsvFile } from '../../utils/csv';
import { CsvImportModal, type ImportedSaleRow } from '../../components/CsvImportModal';

// 既存の売上明細を編集・表示するための行コンポーネント
const SaleRow = ({
  sale,
  currentYear,
  onUpdate,
  onDelete,
}: {
  sale: Sale;
  currentYear: string;
  onUpdate: (s: Sale) => void;
  onDelete: (id: string) => void;
}) => {
  const [editData, setEditData] = useState(sale);
  const [displayAmount, setDisplayAmount] = useState(
    sale.amount === 0 ? '' : sale.amount.toLocaleString()
  );
  const [displayWithholding, setDisplayWithholding] = useState(
    !sale.withholdingTax ? '' : sale.withholdingTax.toLocaleString()
  );

  useEffect(() => {
    setEditData(sale);
    setDisplayAmount(sale.amount === 0 ? '' : sale.amount.toLocaleString());
    setDisplayWithholding(!sale.withholdingTax ? '' : sale.withholdingTax.toLocaleString());
  }, [sale]);

  const handleChange = (field: keyof Sale, value: string | number | undefined) => {
    setEditData((prev) => ({ ...prev, [field]: value }));
  };

  const commitIfChanged = (overrideData?: Sale) => {
    const candidate = overrideData ?? editData;
    if (JSON.stringify(candidate) !== JSON.stringify(sale)) {
      if (
        candidate.salesDate &&
        candidate.salesDate.startsWith(currentYear) &&
        candidate.client &&
        candidate.amount >= 0
      ) {
        onUpdate({
          ...candidate,
          memo: candidate.memo?.trim() || undefined,
          withholdingTax: candidate.withholdingTax && candidate.withholdingTax > 0 ? candidate.withholdingTax : undefined,
        });
      } else {
        setEditData(sale);
        setDisplayAmount(sale.amount === 0 ? '' : sale.amount.toLocaleString());
        setDisplayWithholding(!sale.withholdingTax ? '' : sale.withholdingTax.toLocaleString());
      }
    }
  };

  const handleAmountBlur = () => {
    const evaluated = evaluateAmountExpression(displayAmount);
    const num = evaluated === null ? sale.amount : evaluated;
    const next = { ...editData, amount: num };
    setEditData(next);
    setDisplayAmount(num === 0 ? '' : num.toLocaleString());
    commitIfChanged(next);
  };

  const handleWithholdingBlur = () => {
    const evaluated = evaluateAmountExpression(displayWithholding);
    const num = evaluated === null ? sale.withholdingTax || 0 : evaluated;
    const next = { ...editData, withholdingTax: num > 0 ? num : undefined };
    setEditData(next);
    setDisplayWithholding(num === 0 ? '' : num.toLocaleString());
    commitIfChanged(next);
  };

  const isUncollected = !editData.depositDate || editData.depositDate > `${currentYear}-12-31`;

  return (
    <tr className={`hover:bg-gray-50 border-b border-gray-200 transition-colors ${isUncollected ? 'bg-amber-50/30' : ''}`}>
      <td className="p-0">
        <input
          type="date"
          min={`${currentYear}-01-01`}
          max={`${currentYear}-12-31`}
          value={editData.salesDate}
          onChange={(e) => handleChange('salesDate', e.target.value)}
          onBlur={() => commitIfChanged()}
          className="block w-full border-0 bg-transparent py-2.5 px-3 focus:ring-2 focus:ring-blue-500 sm:text-sm"
        />
      </td>
      <td className="p-0 border-l border-gray-200">
        <input
          type="date"
          min={editData.salesDate}
          value={editData.depositDate}
          onChange={(e) => handleChange('depositDate', e.target.value)}
          onBlur={() => commitIfChanged()}
          className="block w-full border-0 bg-transparent py-2.5 px-3 focus:ring-2 focus:ring-blue-500 sm:text-sm"
        />
      </td>
      <td className="p-0 border-l border-gray-200">
        <input
          type="text"
          list="client-list"
          value={editData.client}
          onChange={(e) => handleChange('client', e.target.value)}
          onBlur={() => commitIfChanged()}
          placeholder="売上先を入力"
          className="block w-full border-0 bg-transparent py-2.5 px-3 focus:ring-2 focus:ring-blue-500 sm:text-sm"
        />
      </td>
      <td className="p-0 border-l border-gray-200">
        <input
          type="text"
          value={editData.memo || ''}
          onChange={(e) => handleChange('memo', e.target.value)}
          onBlur={() => commitIfChanged()}
          placeholder="摘要（任意）"
          className="block w-full border-0 bg-transparent py-2.5 px-3 focus:ring-2 focus:ring-blue-500 sm:text-sm text-gray-600"
        />
      </td>
      <td className="p-0 border-l border-gray-200">
        <input
          type="text"
          inputMode="decimal"
          value={displayAmount}
          onChange={(e) => setDisplayAmount(e.target.value)}
          onBlur={handleAmountBlur}
          placeholder="0"
          className="block w-full border-0 bg-transparent py-2.5 px-3 focus:ring-2 focus:ring-blue-500 sm:text-sm text-right font-medium"
        />
      </td>
      <td className="p-0 border-l border-gray-200">
        <input
          type="text"
          inputMode="decimal"
          value={displayWithholding}
          onChange={(e) => setDisplayWithholding(e.target.value)}
          onBlur={handleWithholdingBlur}
          placeholder="0"
          className="block w-full border-0 bg-transparent py-2.5 px-3 focus:ring-2 focus:ring-blue-500 sm:text-sm text-right text-gray-600"
          title="源泉徴収税額（任意・確定申告の還付用集計）"
        />
      </td>
      <td className="p-0 border-l border-gray-200 text-center align-middle">
        <button
          type="button"
          tabIndex={-1}
          onClick={() => onDelete(sale.id)}
          className="text-gray-400 hover:text-red-600 transition-colors p-2"
          title="削除"
        >
          <svg className="h-5 w-5 mx-auto" fill="none" viewBox="0 0 24 24" stroke="currentColor">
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
  );
};

// スマホ表示用の売上編集カード
const SaleMobileCard = ({
  sale,
  currentYear,
  onUpdate,
  onDelete,
}: {
  sale: Sale;
  currentYear: string;
  onUpdate: (s: Sale) => void;
  onDelete: (id: string) => void;
}) => {
  const [editData, setEditData] = useState(sale);
  const [displayAmount, setDisplayAmount] = useState(
    sale.amount === 0 ? '' : sale.amount.toLocaleString()
  );
  const [displayWithholding, setDisplayWithholding] = useState(
    !sale.withholdingTax ? '' : sale.withholdingTax.toLocaleString()
  );

  useEffect(() => {
    setEditData(sale);
    setDisplayAmount(sale.amount === 0 ? '' : sale.amount.toLocaleString());
    setDisplayWithholding(!sale.withholdingTax ? '' : sale.withholdingTax.toLocaleString());
  }, [sale]);

  const handleChange = (field: keyof Sale, value: string | number | undefined) => {
    setEditData((prev) => ({ ...prev, [field]: value }));
  };

  const commitIfChanged = (overrideData?: Sale) => {
    const candidate = overrideData ?? editData;
    if (JSON.stringify(candidate) !== JSON.stringify(sale)) {
      if (
        candidate.salesDate &&
        candidate.salesDate.startsWith(currentYear) &&
        candidate.client &&
        candidate.amount >= 0
      ) {
        onUpdate({
          ...candidate,
          memo: candidate.memo?.trim() || undefined,
          withholdingTax: candidate.withholdingTax && candidate.withholdingTax > 0 ? candidate.withholdingTax : undefined,
        });
      } else {
        setEditData(sale);
        setDisplayAmount(sale.amount === 0 ? '' : sale.amount.toLocaleString());
        setDisplayWithholding(!sale.withholdingTax ? '' : sale.withholdingTax.toLocaleString());
      }
    }
  };

  return (
    <div className="p-4 bg-white border-b border-gray-200 space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">売上日</label>
          <input
            type="date"
            min={`${currentYear}-01-01`}
            max={`${currentYear}-12-31`}
            value={editData.salesDate}
            onChange={(e) => handleChange('salesDate', e.target.value)}
            onBlur={() => commitIfChanged()}
            className="block w-full rounded-md border border-gray-300 bg-white px-2.5 py-2 min-h-[44px] text-base focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">
            入金日 <span className="font-normal opacity-75">(任意)</span>
          </label>
          <input
            type="date"
            min={editData.salesDate}
            value={editData.depositDate}
            onChange={(e) => handleChange('depositDate', e.target.value)}
            onBlur={() => commitIfChanged()}
            className="block w-full rounded-md border border-gray-300 bg-white px-2.5 py-2 min-h-[44px] text-base focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">売上先</label>
          <input
            type="text"
            list="client-list"
            value={editData.client}
            onChange={(e) => handleChange('client', e.target.value)}
            onBlur={() => commitIfChanged()}
            placeholder="売上先を入力"
            className="block w-full rounded-md border border-gray-300 bg-white px-3 py-2 min-h-[44px] text-base focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">摘要・メモ（任意）</label>
          <input
            type="text"
            value={editData.memo || ''}
            onChange={(e) => handleChange('memo', e.target.value)}
            onBlur={() => commitIfChanged()}
            placeholder="案件名など"
            className="block w-full rounded-md border border-gray-300 bg-white px-3 py-2 min-h-[44px] text-base focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 items-end">
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">金額 (円)</label>
          <div className="relative">
            <input
              type="text"
              inputMode="decimal"
              value={displayAmount}
              onChange={(e) => setDisplayAmount(e.target.value)}
              onBlur={() => {
                const evaluated = evaluateAmountExpression(displayAmount);
                const num = evaluated === null ? sale.amount : evaluated;
                const next = { ...editData, amount: num };
                setEditData(next);
                setDisplayAmount(num === 0 ? '' : num.toLocaleString());
                commitIfChanged(next);
              }}
              placeholder="0"
              className="block w-full rounded-md border border-gray-300 bg-white pl-3 pr-7 py-2 min-h-[44px] text-base text-right font-medium focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            />
            <span className="absolute inset-y-0 right-2.5 flex items-center text-xs text-gray-400 pointer-events-none">
              円
            </span>
          </div>
        </div>
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <label className="block text-xs font-medium text-gray-500 mb-1">源泉税 (任意)</label>
            <input
              type="text"
              inputMode="decimal"
              value={displayWithholding}
              onChange={(e) => setDisplayWithholding(e.target.value)}
              onBlur={() => {
                const evaluated = evaluateAmountExpression(displayWithholding);
                const num = evaluated === null ? sale.withholdingTax || 0 : evaluated;
                const next = { ...editData, withholdingTax: num > 0 ? num : undefined };
                setEditData(next);
                setDisplayWithholding(num === 0 ? '' : num.toLocaleString());
                commitIfChanged(next);
              }}
              placeholder="0"
              className="block w-full rounded-md border border-gray-300 bg-white px-2.5 py-2 min-h-[44px] text-base text-right focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            />
          </div>
          <button
            type="button"
            onClick={() => onDelete(sale.id)}
            className="flex items-center justify-center min-h-[44px] min-w-[44px] rounded-md border border-gray-200 text-gray-400 hover:text-red-600 hover:border-red-200 hover:bg-red-50 transition-colors"
            title="削除"
            aria-label="削除"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
              />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
};

export const SalesScreen: React.FC = () => {
  const currentYearData = useStore((state) => state.getCurrentYearData());
  const appData = useStore((state) => state.appData);
  const setAppData = useStore((state) => state.setAppData);
  const currentYear = useStore((state) => state.currentYear);
  const addLog = useStore((state) => state.addLog);

  const prevYear = (parseInt(currentYear, 10) - 1).toString();
  const prevYearDataForUI = appData?.years[prevYear];
  const hasPreviousYearData = !!prevYearDataForUI;

  const uncollectedSalesFromPrevYear = useMemo(() => {
    if (!prevYearDataForUI || !prevYearDataForUI.sales) return 0;
    return prevYearDataForUI.sales
      .filter((s) => !s.depositDate || s.depositDate > `${prevYear}-12-31`)
      .reduce((sum, s) => sum + (s.amount || 0), 0);
  }, [prevYearDataForUI, prevYear]);
  const hasUncollectedSalesFromPrevYear = uncollectedSalesFromPrevYear > 0;

  // 新規入力行のステート
  const [newSalesDate, setNewSalesDate] = useState('');
  const [newDepositDate, setNewDepositDate] = useState('');
  const [newClient, setNewClient] = useState('');
  const [newMemo, setNewMemo] = useState('');
  const [newAmountInput, setNewAmountInput] = useState('');
  const [newWithholdingInput, setNewWithholdingInput] = useState('');
  const pcSalesDateRef = useRef<HTMLInputElement>(null);

  // 検索・フィルタ
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMonth, setFilterMonth] = useState<string>('all');
  const [onlyUncollected, setOnlyUncollected] = useState(false);
  const [showCsvImport, setShowCsvImport] = useState(false);

  const sales = useMemo(() => currentYearData?.sales || [], [currentYearData]);

  // 取引先の重複なしリストを生成（前年データも含めると年度初めから補完が効く）
  const clientOptions = useMemo(() => {
    const clients = [
      ...sales.map((s) => s.client),
      ...(prevYearDataForUI?.sales?.map((s) => s.client) || []),
    ].filter((c) => c && c.trim() !== '');
    return Array.from(new Set(clients));
  }, [sales, prevYearDataForUI]);

  const filteredSales = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sales.filter((s) => {
      if (filterMonth !== 'all') {
        const m = parseInt((s.salesDate || '').split('-')[1] || '', 10);
        if (String(m) !== filterMonth) return false;
      }
      if (onlyUncollected && s.depositDate && s.depositDate <= `${currentYear}-12-31`) {
        return false;
      }
      if (q) {
        const hay = `${s.client} ${s.memo || ''} ${s.salesDate}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sales, searchQuery, filterMonth, onlyUncollected, currentYear]);

  if (!currentYearData && !appData) {
    return <div>データを読み込み中です...</div>;
  }

  const totalSales = sales.reduce((sum, s) => sum + s.amount, 0);
  const filteredTotal = filteredSales.reduce((sum, s) => sum + s.amount, 0);
  const totalWithholding = sales.reduce((sum, s) => sum + (s.withholdingTax || 0), 0);
  const totalUncollected = sales
    .filter((s) => !s.depositDate || s.depositDate > `${currentYear}-12-31`)
    .reduce((sum, s) => sum + s.amount, 0);
  const isFiltered = searchQuery.trim() !== '' || filterMonth !== 'all' || onlyUncollected;

  const updateStoreSales = (updatedSales: Sale[]) => {
    if (!appData) return;
    const yearData = appData.years[currentYear] || {
      apportionRate: 1,
      openingBalances: { 現金: 0, 売掛金: 0, 商品: 0, 元入金: 0 },
      sales: [],
      expenses: [],
      purchases: [],
      inventory: [],
    };

    const sortedSales = [...updatedSales].sort((a, b) => a.salesDate.localeCompare(b.salesDate));

    setAppData({
      ...appData,
      years: {
        ...appData.years,
        [currentYear]: {
          ...yearData,
          sales: sortedSales,
        },
      },
    });
  };

  const handleUpdateSale = (updatedSale: Sale) => {
    const updatedSales = sales.map((s) => (s.id === updatedSale.id ? updatedSale : s));
    updateStoreSales(updatedSales);
    addLog('売上データの更新', `売上先: ${updatedSale.client}, 金額: ${updatedSale.amount}円`);
  };

  const handleDeleteSale = (id: string) => {
    const target = sales.find((s) => s.id === id);
    const updatedSales = sales.filter((s) => s.id !== id);
    updateStoreSales(updatedSales);
    if (target) addLog('売上データの削除', `売上先: ${target.client}, 金額: ${target.amount}円`);
  };

  const parsedNewAmount = evaluateAmountExpression(newAmountInput);
  const canAdd = Boolean(
    newSalesDate &&
      newSalesDate.startsWith(currentYear) &&
      newClient.trim() &&
      newAmountInput.trim() &&
      parsedNewAmount !== null
  );

  const handleAddSale = () => {
    if (!canAdd || parsedNewAmount === null) return;
    const parsedWithholding = newWithholdingInput.trim()
      ? evaluateAmountExpression(newWithholdingInput) || 0
      : 0;

    const newSale: Sale = {
      id: crypto.randomUUID(),
      salesDate: newSalesDate,
      depositDate: newDepositDate,
      client: newClient.trim(),
      amount: parsedNewAmount,
      memo: newMemo.trim() || undefined,
      withholdingTax: parsedWithholding > 0 ? parsedWithholding : undefined,
    };

    updateStoreSales([...sales, newSale]);
    addLog('売上データの追加', `売上先: ${newSale.client}, 金額: ${newSale.amount}円`);

    setNewSalesDate('');
    setNewDepositDate('');
    setNewClient('');
    setNewMemo('');
    setNewAmountInput('');
    setNewWithholdingInput('');

    // PCキーボード連続入力のため、追加後に自動で売上日欄へフォーカス復帰
    setTimeout(() => pcSalesDateRef.current?.focus(), 0);
  };

  const handleImportSales = (rows: ImportedSaleRow[]) => {
    const newEntries: Sale[] = rows.map((r) => ({
      id: crypto.randomUUID(),
      salesDate: r.salesDate,
      depositDate: r.depositDate,
      client: r.client,
      amount: r.amount,
      memo: r.memo || undefined,
    }));
    updateStoreSales([...sales, ...newEntries]);
    addLog('売上CSV一括取込', `${newEntries.length}件の売上データを取り込みました`);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAddSale();
    }
  };

  return (
    <div className="space-y-6">
      {showCsvImport && (
        <CsvImportModal
          mode="sales"
          currentYear={currentYear}
          onClose={() => setShowCsvImport(false)}
          onImportSales={handleImportSales}
        />
      )}

      <datalist id="client-list">
        {clientOptions.map((client, index) => (
          <option key={index} value={client} />
        ))}
      </datalist>

      {hasPreviousYearData && hasUncollectedSalesFromPrevYear && (
        <div className="bg-yellow-50 border-l-4 border-yellow-400 p-4 rounded shadow-sm">
          <div className="flex">
            <div className="flex-shrink-0">
              <svg className="h-5 w-5 text-yellow-400" viewBox="0 0 20 20" fill="currentColor">
                <path
                  fillRule="evenodd"
                  d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
                  clipRule="evenodd"
                />
              </svg>
            </div>
            <div className="ml-3">
              <p className="text-sm text-yellow-800 font-bold mb-1">
                【前年から繰り越された未回収の売掛金があります】
              </p>
              <p className="text-sm text-yellow-700 leading-relaxed">
                前年（{prevYear}年）の帳簿に、入金日が未定（または本年以降）の売上（計{' '}
                {uncollectedSalesFromPrevYear.toLocaleString()} 円）が残っています。
                <br />
                入金日が確定しだい、画面上部の「年度」を <strong>{prevYear}年</strong>{' '}
                に切り替えて、該当データに「入金日」を入力してください。
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="bg-white shadow rounded-lg overflow-hidden flex flex-col">
        <div className="px-4 py-4 sm:py-5 sm:px-6 flex flex-col lg:flex-row lg:justify-between lg:items-center gap-3 border-b border-gray-200 bg-gray-50">
          <div>
            <h3 className="text-lg leading-6 font-medium text-gray-900">売上帳</h3>
            <p className="mt-1 text-xs sm:text-sm text-gray-500">
              一覧を直接編集できます。金額は源泉徴収前の総額を入力し、源泉徴収がある場合は右欄に記録すると確定申告時に集計されます。
            </p>
          </div>
          <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-2 shrink-0 border-t lg:border-t-0 border-gray-200 pt-2 lg:pt-0">
            <div className="flex flex-wrap items-baseline justify-between sm:justify-end gap-x-4 gap-y-1">
              <div>
                <span className="text-xs sm:text-sm text-gray-500 mr-2">本年売上合計</span>
                <span className="text-xl sm:text-2xl font-bold text-gray-900 whitespace-nowrap">
                  {totalSales.toLocaleString()} <span className="text-sm sm:text-base font-normal">円</span>
                </span>
              </div>
              {totalUncollected > 0 && (
                <span className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded whitespace-nowrap">
                  未回収売掛金: {totalUncollected.toLocaleString()}円
                </span>
              )}
              {totalWithholding > 0 && (
                <span className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded whitespace-nowrap">
                  源泉税計: {totalWithholding.toLocaleString()}円
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCsvImport(true)}
                className="text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2.5 py-1.5 rounded-md transition-colors"
              >
                CSV取込
              </button>
              <button
                type="button"
                onClick={() => downloadCsvFile(`売上帳_${currentYear}.csv`, buildSalesCsvRows(sales))}
                className="text-xs font-medium text-gray-700 bg-white hover:bg-gray-100 border border-gray-300 px-2.5 py-1.5 rounded-md transition-colors"
              >
                CSV出力
              </button>
            </div>
          </div>
        </div>

        {/* 検索・絞り込みバー */}
        {sales.length > 0 && (
          <div className="px-4 py-2.5 bg-white border-b border-gray-200 flex flex-wrap items-center gap-2 text-xs">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="売上先・摘要で検索..."
              className="rounded-md border border-gray-300 px-2.5 py-1.5 text-xs w-44 sm:w-56 focus:ring-2 focus:ring-blue-500"
            />
            <select
              value={filterMonth}
              onChange={(e) => setFilterMonth(e.target.value)}
              aria-label="月で絞り込み"
              className="rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="all">すべての月</option>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <option key={m} value={String(m)}>
                  {m}月
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-gray-200 bg-gray-50 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyUncollected}
                onChange={(e) => setOnlyUncollected(e.target.checked)}
              />
              未回収のみ
            </label>
            {isFiltered && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setFilterMonth('all');
                    setOnlyUncollected(false);
                  }}
                  className="text-blue-600 hover:underline px-1"
                >
                  条件クリア
                </button>
                <span className="ml-auto text-gray-600">
                  表示: <strong>{filteredSales.length}件</strong>（{filteredTotal.toLocaleString()}円）
                </span>
              </>
            )}
          </div>
        )}

        {/* モバイル用 入力フォーム＋一覧カード */}
        <div className="md:hidden">
          <div className="p-4 bg-blue-50/60 border-b-2 border-blue-200 space-y-3">
            <div className="text-xs font-bold text-blue-800">新規売上を追加</div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-blue-900 mb-1">
                  売上日 <span className="text-red-500">*</span>
                </label>
                <input
                  type="date"
                  min={`${currentYear}-01-01`}
                  max={`${currentYear}-12-31`}
                  value={newSalesDate}
                  onChange={(e) => setNewSalesDate(e.target.value)}
                  onKeyDown={handleKeyDown}
                  className="block w-full rounded-md border border-blue-200 bg-white px-2.5 py-2 min-h-[44px] text-base text-blue-900 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-blue-900 mb-1">
                  入金日 <span className="font-normal opacity-75">(未定は空欄)</span>
                </label>
                <input
                  type="date"
                  min={newSalesDate}
                  value={newDepositDate}
                  onChange={(e) => setNewDepositDate(e.target.value)}
                  onKeyDown={handleKeyDown}
                  className="block w-full rounded-md border border-blue-200 bg-white px-2.5 py-2 min-h-[44px] text-base text-blue-900 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-blue-900 mb-1">
                売上先 <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                list="client-list"
                value={newClient}
                onChange={(e) => setNewClient(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="新規売上先を追加..."
                className="block w-full rounded-md border border-blue-200 bg-white px-3 py-2 min-h-[44px] text-base text-blue-900 placeholder-blue-300 font-medium focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-blue-900 mb-1">摘要・メモ（任意）</label>
              <input
                type="text"
                value={newMemo}
                onChange={(e) => setNewMemo(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="案件名など"
                className="block w-full rounded-md border border-blue-200 bg-white px-3 py-2 min-h-[44px] text-base text-blue-900 placeholder-blue-300 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-blue-900 mb-1">
                  金額 (円) <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={newAmountInput}
                  onChange={(e) => setNewAmountInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="0"
                  className="block w-full rounded-md border border-blue-200 bg-white px-3 py-2 min-h-[44px] text-base text-right font-bold text-blue-900 placeholder-blue-300 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-blue-900 mb-1">源泉税 (任意)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={newWithholdingInput}
                  onChange={(e) => setNewWithholdingInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="0"
                  className="block w-full rounded-md border border-blue-200 bg-white px-3 py-2 min-h-[44px] text-base text-right text-blue-900 placeholder-blue-300 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={handleAddSale}
              disabled={!canAdd}
              className="w-full text-white bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 disabled:cursor-not-allowed rounded-md px-4 py-2.5 min-h-[44px] text-base font-bold transition-colors shadow-sm"
            >
              売上を追加
            </button>
          </div>

          <div>
            {filteredSales.map((sale) => (
              <SaleMobileCard
                key={sale.id}
                sale={sale}
                currentYear={currentYear}
                onUpdate={handleUpdateSale}
                onDelete={handleDeleteSale}
              />
            ))}
            {filteredSales.length === 0 && (
              <div className="py-10 text-center text-sm text-gray-400 bg-white">
                {sales.length === 0 ? '売上データがありません' : '条件に一致する売上データがありません'}
              </div>
            )}
          </div>
        </div>

        {/* PC用 テーブル（キーボード操作・Tab移動・Enter連続入力を最適化） */}
        <div className="hidden md:block overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200 border-b border-gray-200">
            <thead className="bg-gray-100">
              <tr>
                <th scope="col" className="px-3 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider w-[13%]">
                  売上日
                </th>
                <th scope="col" className="px-3 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider w-[13%] border-l border-gray-200">
                  入金日 <span className="font-normal normal-case opacity-75">(未定は空欄)</span>
                </th>
                <th scope="col" className="px-3 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider w-[22%] border-l border-gray-200">
                  売上先
                </th>
                <th scope="col" className="px-3 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider w-[20%] border-l border-gray-200">
                  摘要 <span className="font-normal normal-case opacity-75">(任意)</span>
                </th>
                <th scope="col" className="px-3 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider w-[13%] border-l border-gray-200">
                  金額 (円)
                </th>
                <th scope="col" className="px-3 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider w-[11%] border-l border-gray-200">
                  源泉税 <span className="font-normal normal-case opacity-75">(任意)</span>
                </th>
                <th scope="col" className="px-2 py-3 text-center text-xs font-medium text-gray-500 uppercase tracking-wider w-[8%] border-l border-gray-200">
                  操作
                </th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {/* 新規追加用の空白行 */}
              <tr className="bg-blue-50/50 hover:bg-blue-50 transition-colors border-b-2 border-blue-200">
                <td className="p-0">
                  <input
                    ref={pcSalesDateRef}
                    type="date"
                    min={`${currentYear}-01-01`}
                    max={`${currentYear}-12-31`}
                    value={newSalesDate}
                    onChange={(e) => setNewSalesDate(e.target.value)}
                    onKeyDown={handleKeyDown}
                    className="block w-full border-0 bg-transparent py-3 px-3 focus:ring-2 focus:ring-blue-500 sm:text-sm text-blue-900 placeholder-blue-300"
                  />
                </td>
                <td className="p-0 border-l border-gray-200">
                  <input
                    type="date"
                    min={newSalesDate}
                    value={newDepositDate}
                    onChange={(e) => setNewDepositDate(e.target.value)}
                    onKeyDown={handleKeyDown}
                    className="block w-full border-0 bg-transparent py-3 px-3 focus:ring-2 focus:ring-blue-500 sm:text-sm text-blue-900 placeholder-blue-300"
                  />
                </td>
                <td className="p-0 border-l border-gray-200">
                  <input
                    type="text"
                    list="client-list"
                    value={newClient}
                    onChange={(e) => setNewClient(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder="新規売上先を追加..."
                    className="block w-full border-0 bg-transparent py-3 px-3 focus:ring-2 focus:ring-blue-500 sm:text-sm text-blue-900 placeholder-blue-400 font-medium"
                  />
                </td>
                <td className="p-0 border-l border-gray-200">
                  <input
                    type="text"
                    value={newMemo}
                    onChange={(e) => setNewMemo(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder="案件名・メモ..."
                    className="block w-full border-0 bg-transparent py-3 px-3 focus:ring-2 focus:ring-blue-500 sm:text-sm text-blue-900 placeholder-blue-300"
                  />
                </td>
                <td className="p-0 border-l border-gray-200">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={newAmountInput}
                    onChange={(e) => setNewAmountInput(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder="0 (数式可)"
                    className="block w-full border-0 bg-transparent py-3 px-3 focus:ring-2 focus:ring-blue-500 sm:text-sm text-right font-bold text-blue-900 placeholder-blue-300"
                  />
                </td>
                <td className="p-0 border-l border-gray-200">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={newWithholdingInput}
                    onChange={(e) => setNewWithholdingInput(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder="0"
                    className="block w-full border-0 bg-transparent py-3 px-3 focus:ring-2 focus:ring-blue-500 sm:text-sm text-right text-blue-900 placeholder-blue-300"
                  />
                </td>
                <td className="p-0 border-l border-gray-200 text-center align-middle">
                  <button
                    type="button"
                    onClick={handleAddSale}
                    disabled={!canAdd}
                    className="text-white bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 disabled:cursor-not-allowed rounded px-3 py-1.5 text-sm font-medium transition-colors m-1 shadow-sm"
                  >
                    追加
                  </button>
                </td>
              </tr>

              {filteredSales.map((sale) => (
                <SaleRow
                  key={sale.id}
                  sale={sale}
                  currentYear={currentYear}
                  onUpdate={handleUpdateSale}
                  onDelete={handleDeleteSale}
                />
              ))}
              {filteredSales.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-gray-400 bg-white">
                    {sales.length === 0
                      ? '売上データがありません（上の行から Tab / Enter で追加できます）'
                      : '条件に一致する売上データがありません'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
