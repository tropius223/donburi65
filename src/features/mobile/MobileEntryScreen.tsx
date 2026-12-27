import { useMemo, useState } from 'react';
import { useStore } from '../../hooks/useStore';
import type { Expense, ExpenseDetail, Sale, YearData } from '../../types';
import { ALL_ACCOUNT_CATEGORIES, resolveExpenseColumns } from '../../utils/accounts';
import { createNewYearData } from '../../utils/bookkeeping';

type Mode = 'sales' | 'expenses';

const today = () => new Date().toISOString().slice(0, 10);
const yen = (n: number) => `${n.toLocaleString()}円`;

interface ExpenseEntry {
  expenseId: string;
  detail: ExpenseDetail;
  colLabel: string;
  category: string;
  month: number;
}

export function MobileEntryScreen() {
  const appData = useStore((s) => s.appData);
  const setAppData = useStore((s) => s.setAppData);
  const addLog = useStore((s) => s.addLog);
  const currentYear = useStore((s) => s.currentYear);

  const [mode, setMode] = useState<Mode>('expenses');
  const [message, setMessage] = useState('');

  // 売上フォーム
  const [saleId, setSaleId] = useState<string | null>(null);
  const [saleDate, setSaleDate] = useState(today());
  const [saleAmount, setSaleAmount] = useState('');
  const [saleClient, setSaleClient] = useState('');
  const [depositDate, setDepositDate] = useState('');
  const [saleMemo, setSaleMemo] = useState('');
  const [withholding, setWithholding] = useState('');
  const [clientFilter, setClientFilter] = useState('');

  // 費用フォーム
  const [editingEntry, setEditingEntry] = useState<ExpenseEntry | null>(null);
  const [expDate, setExpDate] = useState(today());
  const [expAmount, setExpAmount] = useState('');
  const [expMemo, setExpMemo] = useState('');
  const [colLabel, setColLabel] = useState('');
  const [newColLabel, setNewColLabel] = useState('');
  const [newColCategory, setNewColCategory] = useState('雑費');
  const [categoryFilter, setCategoryFilter] = useState('');

  const yearData: YearData | null = appData?.years[currentYear] ?? null;
  const columns = useMemo(() => resolveExpenseColumns(yearData), [yearData]);
  const sales = useMemo(
    () => [...(yearData?.sales ?? [])].sort((a, b) => b.salesDate.localeCompare(a.salesDate)),
    [yearData]
  );
  const clients = useMemo(
    () => Array.from(new Set(sales.map((s) => s.client).filter(Boolean))).sort(),
    [sales]
  );
  const expenseEntries = useMemo<ExpenseEntry[]>(() => {
    const list: ExpenseEntry[] = [];
    for (const e of yearData?.expenses ?? []) {
      for (const d of e.details ?? []) {
        list.push({ expenseId: e.id, detail: d, colLabel: e.colLabel, category: e.category, month: e.month });
      }
    }
    return list.sort((a, b) => b.detail.date.localeCompare(a.detail.date));
  }, [yearData]);
  const categories = useMemo(
    () => Array.from(new Set(expenseEntries.map((e) => e.category))).sort(),
    [expenseEntries]
  );

  if (!appData) return <p className="text-center text-gray-500 py-10">読み込み中...</p>;

  const ensureYear = (years: Record<string, YearData>, year: string): YearData => {
    if (years[year]) return years[year];
    const prev = years[String(Number(year) - 1)];
    return createNewYearData(prev, String(Number(year) - 1));
  };

  const saveYears = (years: Record<string, YearData>) => setAppData({ ...appData, years });

  // ---------- 売上 ----------
  const resetSaleForm = () => {
    setSaleId(null);
    setSaleDate(today());
    setSaleAmount('');
    setSaleClient('');
    setDepositDate('');
    setSaleMemo('');
    setWithholding('');
  };

  const submitSale = () => {
    const amount = Number(saleAmount);
    if (!saleDate || !amount || !saleClient.trim()) {
      setMessage('売上日・金額・売上先を入力してください。');
      return;
    }
    const year = saleDate.slice(0, 4);
    const years = { ...appData.years };
    // 編集で年が変わった場合は元の年から取り除く
    if (saleId) {
      for (const y of Object.keys(years)) {
        if (years[y].sales.some((s) => s.id === saleId)) {
          years[y] = { ...years[y], sales: years[y].sales.filter((s) => s.id !== saleId) };
        }
      }
    }
    const yd = ensureYear(years, year);
    const sale: Sale = {
      id: saleId ?? crypto.randomUUID(),
      salesDate: saleDate,
      amount,
      depositDate: depositDate || saleDate,
      client: saleClient.trim(),
      memo: saleMemo.trim() || undefined,
      withholdingTax: withholding ? Number(withholding) : undefined,
    };
    years[year] = {
      ...yd,
      sales: [...yd.sales, sale].sort((a, b) => a.salesDate.localeCompare(b.salesDate)),
    };
    saveYears(years);
    addLog(saleId ? '売上データの更新（スマホ）' : '売上データの追加（スマホ）', `売上先: ${sale.client}, 金額: ${sale.amount}円`);
    setMessage(saleId ? '売上を修正しました。' : '売上を追加しました。');
    resetSaleForm();
  };

  const editSale = (s: Sale) => {
    setSaleId(s.id);
    setSaleDate(s.salesDate);
    setSaleAmount(String(s.amount));
    setSaleClient(s.client);
    setDepositDate(s.depositDate);
    setSaleMemo(s.memo ?? '');
    setWithholding(s.withholdingTax ? String(s.withholdingTax) : '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const deleteSale = () => {
    if (!saleId || !window.confirm('この売上明細を削除しますか？')) return;
    const years = { ...appData.years };
    for (const y of Object.keys(years)) {
      years[y] = { ...years[y], sales: years[y].sales.filter((s) => s.id !== saleId) };
    }
    saveYears(years);
    addLog('売上データの削除（スマホ）', '');
    setMessage('売上を削除しました。');
    resetSaleForm();
  };

  // ---------- 費用 ----------
  const resetExpForm = () => {
    setEditingEntry(null);
    setExpDate(today());
    setExpAmount('');
    setExpMemo('');
    setNewColLabel('');
  };

  const recalc = (e: Expense): Expense => ({
    ...e,
    amount: (e.details ?? []).reduce((sum, d) => sum + d.amount, 0),
  });

  const submitExpense = () => {
    const amount = Number(expAmount);
    const label = colLabel === '__new__' ? newColLabel.trim() : colLabel || columns[0]?.label || '';
    if (!expDate || !amount || !label) {
      setMessage('日付・金額・列を入力してください。');
      return;
    }
    const year = expDate.slice(0, 4);
    const month = Number(expDate.slice(5, 7));
    const years = { ...appData.years };

    // 編集時は元の明細を取り除く
    if (editingEntry) {
      for (const y of Object.keys(years)) {
        years[y] = {
          ...years[y],
          expenses: years[y].expenses
            .map((e) =>
              e.id === editingEntry.expenseId
                ? recalc({ ...e, details: (e.details ?? []).filter((d) => d.id !== editingEntry.detail.id) })
                : e
            )
            .filter((e) => (e.details?.length ?? 0) > 0 || e.amount !== 0),
        };
      }
    }

    const yd = ensureYear(years, year);
    let cols = resolveExpenseColumns(yd);
    if (!cols.some((c) => c.label === label)) {
      cols = [...cols, { label, category: newColCategory, isApportioned: false, apportionRate: 100 }];
    }
    const column = cols.find((c) => c.label === label)!;
    const detail: ExpenseDetail = {
      id: editingEntry?.detail.id ?? crypto.randomUUID(),
      date: expDate,
      amount,
      memo: expMemo.trim() || undefined,
    };

    const expenses = [...yd.expenses];
    const idx = expenses.findIndex((e) => e.month === month && e.colLabel === label);
    if (idx >= 0) {
      const cell = expenses[idx];
      const details = [...(cell.details ?? [])];
      // PC版で月合計だけ入力されていた場合は、その金額を明細化してから追加する
      if (details.length === 0 && cell.amount !== 0) {
        details.push({
          id: crypto.randomUUID(),
          date: `${year}-${String(month).padStart(2, '0')}-01`,
          amount: cell.amount,
          memo: '月合計（PC入力）',
        });
      }
      details.push(detail);
      expenses[idx] = recalc({ ...cell, category: column.category, details });
    } else {
      expenses.push(
        recalc({
          id: crypto.randomUUID(),
          month,
          colLabel: label,
          category: column.category,
          amount: 0,
          isApportioned: column.isApportioned,
          apportionRate: column.apportionRate,
          details: [detail],
        })
      );
    }
    years[year] = { ...yd, expenseColumns: cols, expenses };
    saveYears(years);
    addLog(editingEntry ? '費用明細の更新（スマホ）' : '費用明細の追加（スマホ）', `${label}（${column.category}）: ${amount}円`);
    setMessage(editingEntry ? '費用を修正しました。' : '費用を追加しました。');
    resetExpForm();
  };

  const editExpense = (entry: ExpenseEntry) => {
    setEditingEntry(entry);
    setExpDate(entry.detail.date);
    setExpAmount(String(entry.detail.amount));
    setExpMemo(entry.detail.memo ?? '');
    setColLabel(entry.colLabel);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const deleteExpense = () => {
    if (!editingEntry || !window.confirm('この費用明細を削除しますか？')) return;
    const years = { ...appData.years };
    for (const y of Object.keys(years)) {
      years[y] = {
        ...years[y],
        expenses: years[y].expenses
          .map((e) =>
            e.id === editingEntry.expenseId
              ? recalc({ ...e, details: (e.details ?? []).filter((d) => d.id !== editingEntry.detail.id) })
              : e
          )
          .filter((e) => (e.details?.length ?? 0) > 0 || e.amount !== 0),
      };
    }
    saveYears(years);
    addLog('費用明細の削除（スマホ）', `${editingEntry.colLabel}: ${editingEntry.detail.amount}円`);
    setMessage('費用を削除しました。');
    resetExpForm();
  };

  const inputCls =
    'w-full border border-gray-300 rounded px-3 py-3 text-base bg-white focus:outline-none focus:border-blue-500';
  const labelCls = 'block text-xs font-medium text-gray-500 mb-1';

  const visibleSales = clientFilter ? sales.filter((s) => s.client === clientFilter) : sales;
  const visibleEntries = categoryFilter
    ? expenseEntries.filter((e) => e.category === categoryFilter)
    : expenseEntries;

  return (
    <div className="max-w-md mx-auto">
      <div className="flex rounded-lg overflow-hidden border border-gray-300 mb-4">
        {(['expenses', 'sales'] as Mode[]).map((m) => (
          <button
            key={m}
            onClick={() => setMode(m)}
            className={`flex-1 py-3 text-base font-medium ${
              mode === m ? 'bg-blue-600 text-white' : 'bg-white text-gray-600'
            }`}
          >
            {m === 'expenses' ? '費用' : '売上'}
          </button>
        ))}
      </div>

      {message && (
        <div className="bg-green-50 border border-green-200 text-green-800 text-sm rounded px-3 py-2 mb-4">
          {message}
        </div>
      )}

      {mode === 'sales' ? (
        <>
          <div className="bg-white border border-gray-200 rounded-lg p-4 space-y-3 mb-6">
            <p className="font-medium">{saleId ? '売上を修正' : '売上を追加'}</p>
            <div>
              <label className={labelCls}>売上日</label>
              <input type="date" className={inputCls} value={saleDate} onChange={(e) => setSaleDate(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>金額（円）</label>
              <input type="number" inputMode="numeric" className={inputCls} value={saleAmount} onChange={(e) => setSaleAmount(e.target.value)} placeholder="0" />
            </div>
            <div>
              <label className={labelCls}>売上先</label>
              <input className={inputCls} value={saleClient} onChange={(e) => setSaleClient(e.target.value)} list="mobile-clients" />
              <datalist id="mobile-clients">
                {clients.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
            <div>
              <label className={labelCls}>入金日（空欄なら売上日）</label>
              <input type="date" className={inputCls} value={depositDate} onChange={(e) => setDepositDate(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>源泉徴収税額（任意）</label>
              <input type="number" inputMode="numeric" className={inputCls} value={withholding} onChange={(e) => setWithholding(e.target.value)} placeholder="0" />
            </div>
            <div>
              <label className={labelCls}>メモ（任意）</label>
              <input className={inputCls} value={saleMemo} onChange={(e) => setSaleMemo(e.target.value)} />
            </div>
            <button onClick={submitSale} className="w-full bg-blue-600 hover:bg-blue-700 text-white font-medium py-3 rounded">
              {saleId ? '修正を保存' : '追加する'}
            </button>
            {saleId && (
              <div className="flex gap-2">
                <button onClick={resetSaleForm} className="flex-1 border border-gray-300 py-2.5 rounded text-gray-600">
                  キャンセル
                </button>
                <button onClick={deleteSale} className="flex-1 border border-red-300 py-2.5 rounded text-red-600">
                  削除
                </button>
              </div>
            )}
          </div>

          <div className="mb-3">
            <label className={labelCls}>入力済み明細（売上先で絞り込み）</label>
            <select className={inputCls} value={clientFilter} onChange={(e) => setClientFilter(e.target.value)}>
              <option value="">すべての売上先</option>
              {clients.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <ul className="space-y-2 pb-8">
            {visibleSales.map((s) => (
              <li key={s.id}>
                <button
                  onClick={() => editSale(s)}
                  className="w-full text-left bg-white border border-gray-200 rounded-lg px-4 py-3 flex justify-between items-center"
                >
                  <span>
                    <span className="block text-sm text-gray-500">{s.salesDate}</span>
                    <span className="block font-medium">{s.client}</span>
                    {s.memo && <span className="block text-sm text-gray-500">{s.memo}</span>}
                  </span>
                  <span className="font-medium">{yen(s.amount)}</span>
                </button>
              </li>
            ))}
            {visibleSales.length === 0 && <li className="text-center text-gray-400 py-6">明細がありません</li>}
          </ul>
        </>
      ) : (
        <>
          <div className="bg-white border border-gray-200 rounded-lg p-4 space-y-3 mb-6">
            <p className="font-medium">{editingEntry ? '費用を修正' : '費用を追加'}</p>
            <div>
              <label className={labelCls}>日付</label>
              <input type="date" className={inputCls} value={expDate} onChange={(e) => setExpDate(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>金額（円）</label>
              <input type="number" inputMode="numeric" className={inputCls} value={expAmount} onChange={(e) => setExpAmount(e.target.value)} placeholder="0" />
            </div>
            <div>
              <label className={labelCls}>列（科目）</label>
              <select className={inputCls} value={colLabel || columns[0]?.label || ''} onChange={(e) => setColLabel(e.target.value)}>
                {columns.map((c) => (
                  <option key={c.label} value={c.label}>
                    {c.label}（{c.category}）
                  </option>
                ))}
                <option value="__new__">＋ 新しい列を追加</option>
              </select>
            </div>
            {colLabel === '__new__' && (
              <>
                <div>
                  <label className={labelCls}>新しい列の名前</label>
                  <input className={inputCls} value={newColLabel} onChange={(e) => setNewColLabel(e.target.value)} placeholder="例: サーバー代" />
                </div>
                <div>
                  <label className={labelCls}>科目</label>
                  <select className={inputCls} value={newColCategory} onChange={(e) => setNewColCategory(e.target.value)}>
                    {ALL_ACCOUNT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}
            <div>
              <label className={labelCls}>メモ（支払先など・任意）</label>
              <input className={inputCls} value={expMemo} onChange={(e) => setExpMemo(e.target.value)} />
            </div>
            <button onClick={submitExpense} className="w-full bg-blue-600 hover:bg-blue-700 text-white font-medium py-3 rounded">
              {editingEntry ? '修正を保存' : '追加する'}
            </button>
            {editingEntry && (
              <div className="flex gap-2">
                <button onClick={resetExpForm} className="flex-1 border border-gray-300 py-2.5 rounded text-gray-600">
                  キャンセル
                </button>
                <button onClick={deleteExpense} className="flex-1 border border-red-300 py-2.5 rounded text-red-600">
                  削除
                </button>
              </div>
            )}
          </div>

          <div className="mb-3">
            <label className={labelCls}>入力済み明細（科目で絞り込み）</label>
            <select className={inputCls} value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
              <option value="">すべての科目</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <ul className="space-y-2 pb-8">
            {visibleEntries.map((entry) => (
              <li key={entry.detail.id}>
                <button
                  onClick={() => editExpense(entry)}
                  className="w-full text-left bg-white border border-gray-200 rounded-lg px-4 py-3 flex justify-between items-center"
                >
                  <span>
                    <span className="block text-sm text-gray-500">
                      {entry.detail.date}・{entry.category}
                    </span>
                    <span className="block font-medium">{entry.colLabel}</span>
                    {entry.detail.memo && <span className="block text-sm text-gray-500">{entry.detail.memo}</span>}
                  </span>
                  <span className="font-medium">{yen(entry.detail.amount)}</span>
                </button>
              </li>
            ))}
            {visibleEntries.length === 0 && <li className="text-center text-gray-400 py-6">明細がありません</li>}
          </ul>
        </>
      )}
    </div>
  );
}
