import { useState, useEffect, useMemo } from 'react';
import { useStore } from '../../hooks/useStore';
import { authHeaders } from '../../api/drive';
import { calculateSummary } from '../../utils/accounting';
import { aggregateExpensesByCategory, resolveExpenseCategory, resolveExpenseColumns } from '../../utils/accounts';
import { calculateMonthlySummary, generateJournalAndLedger, runThresholdAlerts, type JournalEntry, type LedgerEntry } from '../../utils/bookkeeping';
import { buildJournalCsvRows, buildLedgerCsvRows, downloadCsvFile } from '../../utils/csv';

const DEV_SKIP_SUBSCRIPTION_CHECK = true;

export const ReportsScreen = () => {
  const userEmail = useStore((state) => state.userEmail);
  const appData = useStore((state) => state.appData);
  const currentYear = useStore((state) => state.currentYear);
  const currentYearData = appData?.years[currentYear];

  const [isSubscribed, setIsSubscribed] = useState<boolean | null>(DEV_SKIP_SUBSCRIPTION_CHECK ? true : null);
  const [isLoading, setIsLoading] = useState(!DEV_SKIP_SUBSCRIPTION_CHECK);
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);

  const [reportTab, setReportTab] = useState<'summary' | 'pl' | 'bs' | 'journal' | 'ledger'>('pl');
  const [selectedAccount, setSelectedAccount] = useState<string>('');

  // 仕訳帳フィルタ
  const [journalSearch, setJournalSearch] = useState('');
  const [journalMonth, setJournalMonth] = useState<string>('all');
  const [journalAccount, setJournalAccount] = useState<string>('all');

  const checkStatus = async (force = false) => {
    if (DEV_SKIP_SUBSCRIPTION_CHECK) return;
    if (!userEmail) return;
    if (force) setIsLoading(true);

    try {
      const response = await fetch('/api/check-subscription', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ forceRefresh: force }),
      });
      const data = await response.json();
      setIsSubscribed(data.isSubscribed === true);
    } catch (error) {
      console.error('課金確認エラー:', error);
      setIsSubscribed(false);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (DEV_SKIP_SUBSCRIPTION_CHECK) return;

    const params = new URLSearchParams(window.location.search);
    if (params.get('payment') === 'success') {
      checkStatus(true);
      window.history.replaceState({}, document.title, window.location.pathname);
    } else {
      checkStatus(false);
    }
  }, [userEmail]);

  const handlePurchase = async () => {
    setIsProcessingPayment(true);
    try {
      const response = await fetch('/api/create-checkout', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({}),
      });
      const data = await response.json();
      if (data.url) {
        window.location.href = data.url;
      }
    } catch (error) {
      console.error('決済エラー:', error);
    } finally {
      setIsProcessingPayment(false);
    }
  };

  const prevYearStr = (parseInt(currentYear, 10) - 1).toString();
  const prevYearData = appData?.years[prevYearStr];

  const summary = useMemo(
    () => (currentYearData ? calculateSummary(currentYearData) : null),
    [currentYearData]
  );
  const prevSummary = useMemo(
    () => (prevYearData ? calculateSummary(prevYearData) : null),
    [prevYearData]
  );

  const monthlySummary = useMemo(
    () => (currentYearData ? calculateMonthlySummary(currentYearData) : []),
    [currentYearData]
  );

  const renderAmount = (amount: number | string) => {
    if (!isSubscribed) {
      return <span className="filter blur-sm select-none text-gray-400 font-mono">888,888</span>;
    }
    return typeof amount === 'number' ? amount.toLocaleString() : amount;
  };

  const getBal = (key: string) => currentYearData?.openingBalances[key] || 0;
  const openingMotouire = currentYearData
    ? getBal('元入金') + getBal('青色申告特別控除前の所得金額') + getBal('事業主借') - getBal('事業主貸')
    : 0;

  const resolvedColumns = useMemo(
    () => resolveExpenseColumns(currentYearData),
    [currentYearData]
  );

  const expenseTotals = useMemo(() => {
    if (!currentYearData) return {};
    const all = aggregateExpensesByCategory(currentYearData);
    return Object.fromEntries(Object.entries(all).filter(([, amt]) => amt > 0));
  }, [currentYearData]);

  const { entries, ledgerMap } = useMemo(() => {
    if (!currentYearData) {
      return { entries: [] as JournalEntry[], ledgerMap: new Map<string, LedgerEntry[]>() };
    }
    return generateJournalAndLedger(currentYearData, currentYear, prevYearData);
  }, [currentYearData, currentYear, prevYearData]);

  const journalAccountOptions = useMemo(() => {
    const set = new Set<string>();
    entries.forEach((e) => {
      set.add(e.debitAccount);
      set.add(e.creditAccount);
    });
    return Array.from(set).sort();
  }, [entries]);

  const filteredJournal = useMemo(() => {
    const q = journalSearch.trim().toLowerCase();
    return entries.filter((e) => {
      if (journalMonth !== 'all') {
        const m = parseInt((e.date || '').split('-')[1] || '', 10);
        if (String(m) !== journalMonth) return false;
      }
      if (journalAccount !== 'all') {
        if (e.debitAccount !== journalAccount && e.creditAccount !== journalAccount) return false;
      }
      if (q) {
        const hay = `${e.date} ${e.debitAccount} ${e.creditAccount} ${e.memo}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [entries, journalSearch, journalMonth, journalAccount]);

  useEffect(() => {
    if (ledgerMap.size > 0 && (!selectedAccount || !ledgerMap.has(selectedAccount))) {
      const sortedKeys = Array.from(ledgerMap.keys()).sort();
      if (sortedKeys.includes('売掛金')) setSelectedAccount('売掛金');
      else setSelectedAccount(sortedKeys[0]);
    }
  }, [ledgerMap, selectedAccount]);

  const { bsAssetItems, bsLiabilityItems, bsAssetsTotal, bsLiabilitiesTotal } = useMemo(() => {
    if (!currentYearData) {
      return { bsAssetItems: [], bsLiabilityItems: [], bsAssetsTotal: 0, bsLiabilitiesTotal: 0 };
    }

    const assets: { key: string; val: number }[] = [];
    const liabilities: { key: string; val: number }[] = [];

    const getEndBalance = (account: string) => {
      if (ledgerMap.has(account)) {
        const list = ledgerMap.get(account)!;
        return list[list.length - 1].balance;
      }
      return currentYearData.openingBalances[account] || 0;
    };

    const accounts = new Set<string>();
    Object.keys(currentYearData.openingBalances).forEach((k) => accounts.add(k));
    Array.from(ledgerMap.keys()).forEach((k) => accounts.add(k));

    const expenseCategories = new Set(
      currentYearData.expenses.map((e) => resolveExpenseCategory(e, resolvedColumns))
    );
    const excludeAccounts = [
      '元入金',
      '青色申告特別控除前の所得金額',
      '事業主借',
      '事業主貸',
      '売上高',
      '雑収入',
      '家事消費等',
      '売上原価',
      '仕入高',
      ...Array.from(expenseCategories),
    ];

    accounts.forEach((key) => {
      if (excludeAccounts.includes(key)) return;
      const bal = getEndBalance(key);
      if (bal !== 0) {
        if (['支払手形', '買掛金', '借入金', '未払金', '前受金', '預り金', '貸倒引当金'].includes(key)) {
          liabilities.push({ key, val: bal });
        } else {
          assets.push({ key, val: bal });
        }
      }
    });

    const startJigyoKashi = currentYearData.openingBalances['事業主貸'] || 0;
    const endJigyoKashi = getEndBalance('事業主貸');
    const netJigyoKashi = endJigyoKashi - startJigyoKashi;
    if (netJigyoKashi !== 0) assets.push({ key: '事業主貸', val: netJigyoKashi });

    const startJigyoKari = currentYearData.openingBalances['事業主借'] || 0;
    const endJigyoKari = getEndBalance('事業主借');
    const netJigyoKari = endJigyoKari - startJigyoKari;
    if (netJigyoKari !== 0) liabilities.push({ key: '事業主借', val: netJigyoKari });

    const assetsTotal = assets.reduce((sum, item) => sum + item.val, 0);
    const liabilitiesTotal =
      liabilities.reduce((sum, item) => sum + item.val, 0) + openingMotouire + (summary?.income || 0);

    return {
      bsAssetItems: assets,
      bsLiabilityItems: liabilities,
      bsAssetsTotal: assetsTotal,
      bsLiabilitiesTotal: liabilitiesTotal,
    };
  }, [currentYearData, ledgerMap, openingMotouire, summary?.income, resolvedColumns]);

  const uncollectedCurrentSales = useMemo(() => {
    if (!currentYearData) return 0;
    return currentYearData.sales
      .filter((s) => !s.depositDate || s.depositDate > `${currentYear}-12-31`)
      .reduce((sum, s) => sum + (s.amount || 0), 0);
  }, [currentYearData, currentYear]);

  if (isLoading) {
    return (
      <div className="flex justify-center items-center h-64">
        <div className="animate-spin h-8 w-8 border-4 border-blue-500 border-t-transparent rounded-full"></div>
        <span className="ml-3 text-gray-600">最新の購読状態を確認中...</span>
      </div>
    );
  }

  if (!currentYearData) {
    return <div className="p-8 text-center text-gray-500">データを読み込み中です...</div>;
  }

  const maxMonthlyVal = Math.max(
    1,
    ...monthlySummary.map((m) => Math.max(m.sales, m.expenses + m.purchases))
  );
  const isBsBalanced = bsAssetsTotal === bsLiabilitiesTotal;

  const formatDiff = (curr: number, prev: number) => {
    const diff = curr - prev;
    if (diff === 0) return '前年同額';
    const sign = diff > 0 ? '+' : '';
    return `前年比 ${sign}${diff.toLocaleString()}円`;
  };

  return (
    <div className="space-y-6">
      {!isSubscribed && (
        <div className="bg-white border-t-4 border-blue-500 shadow-md p-6 rounded-lg text-center max-w-3xl mx-auto mt-4 animate-fade-in no-print">
          <h3 className="text-2xl font-bold text-gray-900 mb-3">帳票出力機能は有料です</h3>
          <div className="flex flex-col sm:flex-row justify-center items-center gap-4">
            <button
              onClick={handlePurchase}
              disabled={isProcessingPayment}
              className="w-full sm:w-auto px-8 py-3 bg-blue-600 text-white rounded-xl font-bold text-lg hover:bg-blue-700 transition-colors shadow-md disabled:opacity-50"
            >
              {isProcessingPayment ? '処理中...' : '年間 1,000円で購入'}
            </button>
            <button
              onClick={() => checkStatus(true)}
              className="text-sm text-blue-600 hover:underline font-medium"
            >
              購入済みの場合（再確認）
            </button>
          </div>
        </div>
      )}

      <div className="bg-white shadow rounded-lg overflow-hidden no-print">
        <div className="border-b border-gray-200 flex flex-col sm:flex-row sm:items-center justify-between">
          <nav className="-mb-px grid grid-cols-3 sm:flex flex-1" aria-label="Tabs">
            {(
              [
                ['summary', '月次推移'],
                ['pl', '損益計算書'],
                ['bs', '貸借対照表'],
                ['journal', '仕訳帳'],
                ['ledger', '総勘定元帳'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setReportTab(id)}
                className={`${
                  reportTab === id
                    ? 'border-blue-500 text-blue-600 bg-blue-50/40 sm:bg-transparent'
                    : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                } py-3 sm:py-4 px-3 sm:px-5 min-h-[44px] text-center border-b-2 font-medium text-sm transition-colors whitespace-nowrap`}
              >
                {label}
              </button>
            ))}
          </nav>
          <div className="px-3 py-2 sm:py-0 flex justify-end gap-2 border-t sm:border-t-0 border-gray-100">
            <button
              type="button"
              onClick={() => window.print()}
              className="text-xs font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 border border-gray-300 px-3 py-1.5 rounded-md whitespace-nowrap"
            >
              印刷 / PDF保存
            </button>
          </div>
        </div>
      </div>

      {reportTab === 'summary' && summary && (
        <div className="space-y-6 animate-fade-in">
          {currentYearData && runThresholdAlerts(currentYearData, currentYear).length > 0 && (
            <div className="bg-amber-50 border border-amber-300 rounded-lg p-4 space-y-2">
              <div className="text-sm font-bold text-amber-900">ライン接近アラート</div>
              {runThresholdAlerts(currentYearData, currentYear).map((alert) => (
                <div key={alert.id} className="text-xs text-amber-900 leading-relaxed">
                  <strong>{alert.title}</strong>
                  <div className="mt-0.5 opacity-90">{alert.detail}</div>
                </div>
              ))}
              <div className="text-[11px] text-amber-700">※一般的な制度情報です。個別の判断は税務署または税理士へご確認ください。</div>
            </div>
          )}
          {/* KPIカード */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-white shadow rounded-lg p-4 border-t-4 border-blue-500">
              <div className="text-xs text-gray-500">収入合計（売上＋雑収入等）</div>
              <div className="text-xl sm:text-2xl font-bold text-gray-900 mt-1">
                {renderAmount(summary.totalRevenue)} <span className="text-xs font-normal">円</span>
              </div>
              {prevSummary && (
                <div className="text-[11px] text-gray-500 mt-1">
                  {formatDiff(summary.totalRevenue, prevSummary.totalRevenue)}
                </div>
              )}
            </div>
            <div className="bg-white shadow rounded-lg p-4 border-t-4 border-amber-500">
              <div className="text-xs text-gray-500">経費合計（按分後）</div>
              <div className="text-xl sm:text-2xl font-bold text-gray-900 mt-1">
                {renderAmount(summary.totalExpenses)} <span className="text-xs font-normal">円</span>
              </div>
              {prevSummary && (
                <div className="text-[11px] text-gray-500 mt-1">
                  {formatDiff(summary.totalExpenses, prevSummary.totalExpenses)}
                </div>
              )}
            </div>
            <div className="bg-white shadow rounded-lg p-4 border-t-4 border-emerald-500">
              <div className="text-xs text-gray-500">所得金額（青色控除前）</div>
              <div className="text-xl sm:text-2xl font-bold text-emerald-700 mt-1">
                {renderAmount(summary.income)} <span className="text-xs font-normal">円</span>
              </div>
              <div className="text-[11px] text-gray-500 mt-1">
                65万円控除後目安: {renderAmount(Math.max(0, summary.income - 650000))}円
              </div>
            </div>
            <div className="bg-white shadow rounded-lg p-4 border-t-4 border-indigo-500">
              <div className="text-xs text-gray-500">未回収売掛金 ／ 源泉税計</div>
              <div className="text-base sm:text-lg font-bold text-gray-900 mt-1">
                売掛 {renderAmount(uncollectedCurrentSales)}円
              </div>
              <div className="text-xs text-indigo-700 font-medium mt-0.5">
                源泉徴収税額: {renderAmount(summary.totalWithholdingTax)}円
              </div>
            </div>
          </div>

          {/* 月別推移グラフ＆表 */}
          <div className="bg-white shadow rounded-lg overflow-hidden">
            <div className="px-4 sm:px-6 py-4 border-b border-gray-200 bg-gray-50 flex justify-between items-center">
              <h2 className="text-base sm:text-lg font-bold text-gray-900">{currentYear}年 月次推移</h2>
              <div className="flex items-center gap-3 text-xs text-gray-600">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-blue-500 inline-block"></span>売上
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-amber-400 inline-block"></span>経費・仕入
                </span>
              </div>
            </div>
            <div className="p-4 sm:p-6 space-y-6">
              {/* シンプルなレスポンシブ棒グラフ */}
              <div className="grid grid-cols-12 gap-1 sm:gap-2 items-end h-40 pt-4 border-b border-gray-200">
                {monthlySummary.map((m) => {
                  const salesH = Math.round((m.sales / maxMonthlyVal) * 100);
                  const expH = Math.round(((m.expenses + m.purchases) / maxMonthlyVal) * 100);
                  return (
                    <div key={m.month} className="flex flex-col items-center h-full justify-end">
                      <div className="flex items-end gap-0.5 sm:gap-1 w-full justify-center h-32">
                        <div
                          className="w-2 sm:w-3 bg-blue-500 rounded-t-xs transition-all"
                          style={{ height: `${salesH}%` }}
                          title={`${m.month}月 売上: ${m.sales.toLocaleString()}円`}
                        />
                        <div
                          className="w-2 sm:w-3 bg-amber-400 rounded-t-xs transition-all"
                          style={{ height: `${expH}%` }}
                          title={`${m.month}月 経費・仕入: ${(m.expenses + m.purchases).toLocaleString()}円`}
                        />
                      </div>
                      <span className="text-[10px] sm:text-xs text-gray-500 mt-1">{m.month}月</span>
                    </div>
                  );
                })}
              </div>

              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 text-xs sm:text-sm">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="px-3 py-2 text-left text-gray-600">月</th>
                      <th className="px-3 py-2 text-right text-gray-600">売上高</th>
                      <th className="px-3 py-2 text-right text-gray-600">経費（按分後）</th>
                      {summary.totalPurchases > 0 && (
                        <th className="px-3 py-2 text-right text-gray-600">仕入高</th>
                      )}
                      <th className="px-3 py-2 text-right text-gray-600">月次収支</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {monthlySummary.map((m) => (
                      <tr key={m.month} className="hover:bg-gray-50">
                        <td className="px-3 py-2 font-medium text-gray-700">{m.month}月</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">{renderAmount(m.sales)} 円</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">{renderAmount(m.expenses)} 円</td>
                        {summary.totalPurchases > 0 && (
                          <td className="px-3 py-2 text-right whitespace-nowrap">{renderAmount(m.purchases)} 円</td>
                        )}
                        <td
                          className={`px-3 py-2 text-right font-medium whitespace-nowrap ${
                            m.profit < 0 ? 'text-red-600' : 'text-gray-900'
                          }`}
                        >
                          {renderAmount(m.profit)} 円
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* 経費科目内訳 */}
          {Object.keys(expenseTotals).length > 0 && (
            <div className="bg-white shadow rounded-lg p-4 sm:p-6">
              <h3 className="text-base font-bold text-gray-900 mb-3">経費の科目別構成比</h3>
              <div className="space-y-2.5">
                {Object.entries(expenseTotals)
                  .sort((a, b) => b[1] - a[1])
                  .map(([cat, amt]) => {
                    const pct = summary.totalExpenses > 0 ? Math.round((amt / summary.totalExpenses) * 100) : 0;
                    return (
                      <div key={cat} className="space-y-1">
                        <div className="flex justify-between text-xs sm:text-sm">
                          <span className="font-medium text-gray-700">{cat}</span>
                          <span className="text-gray-900 font-medium">
                            {renderAmount(amt)} 円 <span className="text-gray-500">({pct}%)</span>
                          </span>
                        </div>
                        <div className="w-full h-2 bg-gray-100 rounded-full overflow-hidden">
                          <div className="h-full bg-blue-500 rounded-full" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}
        </div>
      )}

      {reportTab === 'pl' && (
        <div className="bg-white shadow rounded-lg overflow-hidden animate-fade-in">
          <div className="px-4 py-5 sm:px-6 sm:py-8 border-b border-gray-200 bg-gray-50 text-center">
            <h2 className="text-xl sm:text-2xl font-bold text-gray-900">{currentYear}年度 損益計算書</h2>
          </div>
          <div className="p-3 sm:p-6">
            <table className="min-w-full divide-y divide-gray-200 text-sm md:text-base">
              <tbody>
                <tr className="bg-gray-50 font-bold">
                  <td className="py-3 px-2.5 sm:px-4 text-gray-900">売上高</td>
                  <td className="py-3 px-2.5 sm:px-4 text-right text-gray-900 whitespace-nowrap">
                    {renderAmount(summary?.totalSales || 0)} 円
                  </td>
                </tr>
                {(summary?.householdConsumption || 0) > 0 && (
                  <tr>
                    <td className="py-2 px-2.5 sm:px-4 pl-5 sm:pl-8 text-gray-600">家事消費等</td>
                    <td className="py-2 px-2.5 sm:px-4 text-right text-gray-900 whitespace-nowrap">
                      {renderAmount(summary?.householdConsumption || 0)} 円
                    </td>
                  </tr>
                )}
                {(summary?.miscIncome || 0) > 0 && (
                  <tr>
                    <td className="py-2 px-2.5 sm:px-4 pl-5 sm:pl-8 text-gray-600">雑収入</td>
                    <td className="py-2 px-2.5 sm:px-4 text-right text-gray-900 whitespace-nowrap">
                      {renderAmount(summary?.miscIncome || 0)} 円
                    </td>
                  </tr>
                )}
                <tr>
                  <td className="py-3 px-2.5 sm:px-4 pl-5 sm:pl-8 text-gray-600">売上原価</td>
                  <td className="py-3 px-2.5 sm:px-4 text-right text-gray-900 whitespace-nowrap">
                    ▲ {renderAmount(summary?.costOfSales || 0)} 円
                  </td>
                </tr>
                <tr className="border-t-2 border-gray-300 font-bold">
                  <td className="py-3 px-2.5 sm:px-4 text-gray-900">売上総利益</td>
                  <td className="py-3 px-2.5 sm:px-4 text-right text-gray-900 whitespace-nowrap">
                    {renderAmount((summary?.totalRevenue || 0) - (summary?.costOfSales || 0))} 円
                  </td>
                </tr>

                <tr className="bg-gray-50 font-bold border-t border-gray-200">
                  <td colSpan={2} className="py-2 px-2.5 sm:px-4 text-gray-900">
                    販売費及び一般管理費
                  </td>
                </tr>
                {Object.entries(expenseTotals).map(([cat, amt]) => (
                  <tr key={cat}>
                    <td className="py-2 px-2.5 sm:px-4 pl-5 sm:pl-8 text-gray-600">{cat}</td>
                    <td className="py-2 px-2.5 sm:px-4 text-right text-gray-900 whitespace-nowrap">
                      {renderAmount(amt)} 円
                    </td>
                  </tr>
                ))}
                <tr className="border-b border-gray-200">
                  <td className="py-3 px-2.5 sm:px-4 pl-5 sm:pl-8 text-gray-900 font-medium">経費合計</td>
                  <td className="py-3 px-2.5 sm:px-4 text-right text-gray-900 font-medium whitespace-nowrap">
                    ▲ {renderAmount(summary?.totalExpenses || 0)} 円
                  </td>
                </tr>

                <tr className="border-t-4 border-double border-gray-900 font-bold text-base sm:text-lg bg-blue-50">
                  <td className="py-4 px-2.5 sm:px-4 text-blue-900">所得金額 (青色申告特別控除前)</td>
                  <td className="py-4 px-2.5 sm:px-4 text-right text-blue-900 whitespace-nowrap">
                    {renderAmount(summary?.income || 0)} 円
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {reportTab === 'bs' && (
        <div className="bg-white shadow rounded-lg overflow-hidden animate-fade-in">
          <div className="px-4 py-5 sm:px-6 sm:py-6 border-b border-gray-200 bg-gray-50 flex flex-col sm:flex-row justify-between items-center gap-2">
            <h2 className="text-xl sm:text-2xl font-bold text-gray-900">
              {currentYear}年度末 貸借対照表
            </h2>
            {isBsBalanced ? (
              <span className="text-xs font-bold text-green-700 bg-green-50 border border-green-200 px-3 py-1 rounded-full">
                ✓ 貸借一致
              </span>
            ) : (
              <span className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 px-3 py-1 rounded-full">
                ⚠ 貸借差額: {Math.abs(bsAssetsTotal - bsLiabilitiesTotal).toLocaleString()}円（開始仕訳を確認）
              </span>
            )}
          </div>
          <div className="p-3 sm:p-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-8">
              <div>
                <table className="min-w-full divide-y divide-gray-200 text-sm md:text-base">
                  <thead>
                    <tr className="bg-gray-100">
                      <th colSpan={2} className="py-2 text-center border-b border-gray-200">
                        資産の部
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {bsAssetItems.map(({ key, val }) => (
                      <tr key={key}>
                        <td className="py-2 px-2.5 sm:px-4 text-gray-600">{key}</td>
                        <td className="py-2 px-2.5 sm:px-4 text-right whitespace-nowrap">
                          {renderAmount(val)} 円
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-gray-50 font-bold border-t-2 border-gray-300">
                      <td className="py-3 px-2.5 sm:px-4 text-gray-900">資産合計</td>
                      <td className="py-3 px-2.5 sm:px-4 text-right text-gray-900 whitespace-nowrap">
                        {renderAmount(bsAssetsTotal)} 円
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div>
                <table className="min-w-full divide-y divide-gray-200 text-sm md:text-base">
                  <thead>
                    <tr className="bg-gray-100">
                      <th colSpan={2} className="py-2 text-center border-b border-gray-200">
                        負債・純資産の部
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {bsLiabilityItems.map(({ key, val }) => (
                      <tr key={key}>
                        <td className="py-2 px-2.5 sm:px-4 text-gray-600">{key}</td>
                        <td className="py-2 px-2.5 sm:px-4 text-right whitespace-nowrap">
                          {renderAmount(val)} 円
                        </td>
                      </tr>
                    ))}
                    <tr>
                      <td className="py-2 px-2.5 sm:px-4 text-gray-600">元入金</td>
                      <td className="py-2 px-2.5 sm:px-4 text-right whitespace-nowrap">
                        {renderAmount(openingMotouire)} 円
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2 px-2.5 sm:px-4 text-gray-600">本年所得</td>
                      <td className="py-2 px-2.5 sm:px-4 text-right text-blue-600 whitespace-nowrap">
                        {renderAmount(summary?.income || 0)} 円
                      </td>
                    </tr>
                    <tr className="bg-gray-50 font-bold border-t-2 border-gray-300">
                      <td className="py-3 px-2.5 sm:px-4 text-gray-900">負債・純資産合計</td>
                      <td className="py-3 px-2.5 sm:px-4 text-right text-gray-900 whitespace-nowrap">
                        {renderAmount(bsLiabilitiesTotal)} 円
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {reportTab === 'journal' && (
        <div className="bg-white shadow rounded-lg overflow-hidden animate-fade-in">
          <div className="px-4 sm:px-6 py-4 border-b border-gray-200 bg-gray-50 flex flex-wrap justify-between items-center gap-2">
            <div className="flex items-center gap-3">
              <h2 className="text-lg font-bold text-gray-900">仕訳帳</h2>
              <span className="text-sm text-gray-500">
                {filteredJournal.length} / {entries.length} 件
              </span>
            </div>
            <button
              type="button"
              disabled={!isSubscribed || entries.length === 0}
              onClick={() =>
                downloadCsvFile(`仕訳帳_${currentYear}.csv`, buildJournalCsvRows(filteredJournal))
              }
              className="no-print text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-3 py-1.5 rounded-md disabled:opacity-50"
            >
              仕訳帳CSVをダウンロード
            </button>
          </div>

          {/* 仕訳帳フィルタ */}
          {entries.length > 0 && (
            <div className="px-4 sm:px-6 py-2.5 bg-white border-b border-gray-200 flex flex-wrap items-center gap-2 text-xs no-print">
              <input
                type="text"
                value={journalSearch}
                onChange={(e) => setJournalSearch(e.target.value)}
                placeholder="摘要・科目で検索..."
                className="rounded-md border border-gray-300 px-2.5 py-1.5 text-xs w-44 sm:w-56"
              />
              <select
                value={journalMonth}
                onChange={(e) => setJournalMonth(e.target.value)}
                className="rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="all">すべての月</option>
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                  <option key={m} value={String(m)}>
                    {m}月
                  </option>
                ))}
              </select>
              <select
                value={journalAccount}
                onChange={(e) => setJournalAccount(e.target.value)}
                className="rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="all">すべての科目</option>
                {journalAccountOptions.map((acc) => (
                  <option key={acc} value={acc}>
                    {acc}
                  </option>
                ))}
              </select>
              {(journalSearch || journalMonth !== 'all' || journalAccount !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setJournalSearch('');
                    setJournalMonth('all');
                    setJournalAccount('all');
                  }}
                  className="text-blue-600 hover:underline px-1"
                >
                  クリア
                </button>
              )}
            </div>
          )}

          {/* モバイル用 仕訳カード一覧 */}
          <div className="md:hidden divide-y divide-gray-200">
            {filteredJournal.map((e) => (
              <div key={e.id} className="p-3.5 space-y-2 bg-white">
                <div className="flex items-center justify-between gap-2 text-xs text-gray-500">
                  <span className="font-medium text-gray-700 whitespace-nowrap">{e.date}</span>
                  <span className="truncate">{e.memo}</span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <div className="bg-blue-50/50 border border-blue-100 rounded p-2">
                    <div className="text-[11px] text-gray-500">借方</div>
                    <div className="font-medium text-blue-700 truncate">{e.debitAccount}</div>
                    <div className="text-right font-bold text-gray-900 whitespace-nowrap">
                      {renderAmount(e.debitAmount)} 円
                    </div>
                  </div>
                  <div className="bg-red-50/50 border border-red-100 rounded p-2">
                    <div className="text-[11px] text-gray-500">貸方</div>
                    <div className="font-medium text-red-700 truncate">{e.creditAccount}</div>
                    <div className="text-right font-bold text-gray-900 whitespace-nowrap">
                      {renderAmount(e.creditAmount)} 円
                    </div>
                  </div>
                </div>
              </div>
            ))}
            {filteredJournal.length === 0 && (
              <div className="text-center py-8 text-sm text-gray-500">仕訳データがありません</div>
            )}
          </div>

          {/* PC用 仕訳テーブル */}
          <div className="hidden md:block overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left font-medium text-gray-500 whitespace-nowrap">日付</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500 whitespace-nowrap">借方勘定</th>
                  <th className="px-4 py-3 text-right font-medium text-gray-500 whitespace-nowrap">借方金額</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500 whitespace-nowrap">貸方勘定</th>
                  <th className="px-4 py-3 text-right font-medium text-gray-500 whitespace-nowrap">貸方金額</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500 whitespace-nowrap">摘要</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {filteredJournal.map((e) => (
                  <tr key={e.id} className="hover:bg-gray-50">
                    <td className="px-4 py-2 text-gray-900 whitespace-nowrap">{e.date}</td>
                    <td className="px-4 py-2 text-blue-600 font-medium whitespace-nowrap">{e.debitAccount}</td>
                    <td className="px-4 py-2 text-right text-gray-900 whitespace-nowrap">
                      {renderAmount(e.debitAmount)}
                    </td>
                    <td className="px-4 py-2 text-red-600 font-medium whitespace-nowrap">{e.creditAccount}</td>
                    <td className="px-4 py-2 text-right text-gray-900 whitespace-nowrap">
                      {renderAmount(e.creditAmount)}
                    </td>
                    <td className="px-4 py-2 text-gray-500 truncate max-w-[260px]" title={e.memo}>
                      {e.memo}
                    </td>
                  </tr>
                ))}
                {filteredJournal.length === 0 && (
                  <tr>
                    <td colSpan={6} className="text-center py-8 text-gray-500">
                      仕訳データがありません
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {reportTab === 'ledger' && (
        <div className="bg-white shadow rounded-lg overflow-hidden animate-fade-in">
          <div className="px-4 sm:px-6 py-4 border-b border-gray-200 bg-gray-50 flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-3">
            <h2 className="text-lg font-bold text-gray-900">総勘定元帳</h2>
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <label className="text-sm font-medium text-gray-700 whitespace-nowrap">勘定科目:</label>
              <select
                value={selectedAccount}
                onChange={(e) => setSelectedAccount(e.target.value)}
                className="flex-1 sm:flex-none border-gray-300 rounded-md shadow-sm focus:ring-blue-500 focus:border-blue-500 py-2 sm:py-1.5 pl-3 pr-8 min-h-[44px] sm:min-h-0 text-base sm:text-sm border bg-white font-medium text-gray-900"
              >
                {Array.from(ledgerMap.keys())
                  .sort()
                  .map((acc) => (
                    <option key={acc} value={acc}>
                      {acc}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                disabled={!isSubscribed || !selectedAccount}
                onClick={() =>
                  downloadCsvFile(
                    `総勘定元帳_${selectedAccount}_${currentYear}.csv`,
                    buildLedgerCsvRows(ledgerMap, selectedAccount)
                  )
                }
                className="no-print text-xs font-medium text-gray-700 bg-white hover:bg-gray-100 border border-gray-300 px-2.5 py-1.5 rounded-md disabled:opacity-50"
              >
                この科目をCSV出力
              </button>
              <button
                type="button"
                disabled={!isSubscribed || ledgerMap.size === 0}
                onClick={() =>
                  downloadCsvFile(
                    `総勘定元帳_全科目_${currentYear}.csv`,
                    buildLedgerCsvRows(ledgerMap)
                  )
                }
                className="no-print text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2.5 py-1.5 rounded-md disabled:opacity-50"
              >
                全科目CSV出力
              </button>
            </div>
          </div>

          {selectedAccount && ledgerMap.has(selectedAccount) ? (
            <div className="p-3 sm:p-6">
              <h3 className="text-lg sm:text-xl font-bold text-gray-800 text-center border-b-2 border-gray-400 pb-2 mb-4 sm:mb-6 w-fit min-w-[160px] sm:w-1/3 px-4 mx-auto">
                {selectedAccount}
              </h3>

              {/* モバイル用 元帳カード一覧 */}
              <div className="md:hidden divide-y divide-gray-200 border border-gray-200 rounded-md overflow-hidden">
                {ledgerMap.get(selectedAccount)!.map((l, i) => (
                  <div key={i} className="p-3 bg-white space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-gray-800 whitespace-nowrap">{l.date}</span>
                      <span className="text-gray-600 truncate">相手: {l.opponent}</span>
                    </div>
                    {l.memo && <div className="text-xs text-gray-500 break-words">{l.memo}</div>}
                    <div className="flex items-center justify-between gap-2 pt-1 text-sm">
                      <div>
                        {l.debit > 0 && (
                          <span className="text-blue-700 font-medium whitespace-nowrap">
                            借方 {renderAmount(l.debit)} 円
                          </span>
                        )}
                        {l.credit > 0 && (
                          <span className="text-red-600 font-medium whitespace-nowrap">
                            貸方 {renderAmount(l.credit)} 円
                          </span>
                        )}
                      </div>
                      <div className="text-right font-bold text-gray-900 whitespace-nowrap">
                        残高 {renderAmount(l.balance)} 円
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* PC用 元帳テーブル */}
              <div className="hidden md:block overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-300 text-sm border border-gray-300 shadow-sm">
                  <thead className="bg-gray-100">
                    <tr>
                      <th className="px-4 py-3 text-left font-bold text-gray-700 border-r border-gray-300 whitespace-nowrap">
                        日付
                      </th>
                      <th className="px-4 py-3 text-left font-bold text-gray-700 border-r border-gray-300 whitespace-nowrap">
                        相手勘定
                      </th>
                      <th className="px-4 py-3 text-left font-bold text-gray-700 border-r border-gray-300 whitespace-nowrap">
                        摘要
                      </th>
                      <th className="px-4 py-3 text-right font-bold text-gray-700 border-r border-gray-300 whitespace-nowrap">
                        借方
                      </th>
                      <th className="px-4 py-3 text-right font-bold text-gray-700 border-r border-gray-300 whitespace-nowrap">
                        貸方
                      </th>
                      <th className="px-4 py-3 text-right font-bold text-gray-700 whitespace-nowrap">残高</th>
                    </tr>
                  </thead>
                  <tbody className="bg-white divide-y divide-gray-200">
                    {ledgerMap.get(selectedAccount)!.map((l, i) => (
                      <tr key={i} className="hover:bg-blue-50/30">
                        <td className="px-4 py-2 text-gray-900 whitespace-nowrap border-r border-gray-200">
                          {l.date}
                        </td>
                        <td className="px-4 py-2 text-gray-700 border-r border-gray-200 whitespace-nowrap">
                          {l.opponent}
                        </td>
                        <td
                          className="px-4 py-2 text-gray-500 border-r border-gray-200 truncate max-w-[220px]"
                          title={l.memo}
                        >
                          {l.memo}
                        </td>
                        <td className="px-4 py-2 text-right text-blue-700 border-r border-gray-200 font-medium whitespace-nowrap">
                          {l.debit > 0 ? renderAmount(l.debit) : ''}
                        </td>
                        <td className="px-4 py-2 text-right text-red-600 border-r border-gray-200 font-medium whitespace-nowrap">
                          {l.credit > 0 ? renderAmount(l.credit) : ''}
                        </td>
                        <td className="px-4 py-2 text-right font-bold text-gray-900 bg-gray-50/50 whitespace-nowrap">
                          {renderAmount(l.balance)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="p-8 text-center text-gray-500">表示するデータがありません</div>
          )}
        </div>
      )}
    </div>
  );
};
