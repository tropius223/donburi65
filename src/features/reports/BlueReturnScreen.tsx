import React, { useState, useEffect, useMemo } from 'react';
import { useStore } from '../../hooks/useStore';
import type { CounterpartyInfo, RentDetail } from '../../types';
import { authHeaders } from '../../api/drive';
import { calculateSummary } from '../../utils/accounting';
import { aggregateExpensesByCategory, resolveExpenseCategory, resolveExpenseColumns } from '../../utils/accounts';
import { runPreFilingChecks } from '../../utils/bookkeeping';
import { downloadCsvFile } from '../../utils/csv';

// 開発用フラグ：永年無料方針のため true を維持
const DEV_SKIP_SUBSCRIPTION_CHECK = true;

export const BlueReturnScreen: React.FC = () => {
  const userEmail = useStore((state) => state.userEmail);
  const appData = useStore((state) => state.appData);
  const setAppData = useStore((state) => state.setAppData);
  const addLog = useStore((state) => state.addLog);
  const currentYear = useStore((state) => state.currentYear);
  const currentYearData = appData?.years[currentYear];

  const [isSubscribed, setIsSubscribed] = useState<boolean | null>(DEV_SKIP_SUBSCRIPTION_CHECK ? true : null);
  const [isLoading, setIsLoading] = useState(!DEV_SKIP_SUBSCRIPTION_CHECK);
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [deduction, setDeduction] = useState<number>(650000);
  const [hideZeroExpenses, setHideZeroExpenses] = useState<boolean>(false);
  const [copiedToast, setCopiedToast] = useState<string | null>(null);

  // 地代家賃内訳の新規追加フォーム
  const [newRentProperty, setNewRentProperty] = useState('自宅兼事務所');
  const [newRentLandlord, setNewRentLandlord] = useState('');
  const [newRentAddress, setNewRentAddress] = useState('');
  const [newRentAnnual, setNewRentAnnual] = useState<string>('');
  const [newRentBusiness, setNewRentBusiness] = useState<string>('');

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

  const copyAmount = (value: number | undefined | null, label?: string) => {
    if (!isSubscribed) return;
    const raw = String(value ?? 0);
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(raw);
    }
    setCopiedToast(`${label ? `${label}: ` : ''}${raw} をコピーしました`);
    setTimeout(() => setCopiedToast(null), 1800);
  };

  const updateYearPatch = (patch: Partial<NonNullable<typeof currentYearData>>, logAction?: string) => {
    if (!appData || !currentYearData) return;
    setAppData({
      ...appData,
      years: {
        ...appData.years,
        [currentYear]: {
          ...currentYearData,
          ...patch,
        },
      },
    });
    if (logAction) addLog(logAction);
  };

  const summary = currentYearData ? calculateSummary(currentYearData) : null;

  // 1. 月別集計データ
  const monthlyInput = useMemo(() => {
    const data = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, sales: 0, purchases: 0 }));
    if (currentYearData) {
      currentYearData.sales.forEach((s) => {
        const m = parseInt((s.salesDate || '').split('-')[1] || '', 10);
        if (m >= 1 && m <= 12) data[m - 1].sales += s.amount;
      });
      currentYearData.purchases.forEach((p) => {
        const m = parseInt((p.date || '').split('-')[1] || '', 10);
        if (m >= 1 && m <= 12) data[m - 1].purchases += p.amount;
      });
    }
    return data;
  }, [currentYearData]);

  const calculatedSalesTotal = monthlyInput.reduce((acc, curr) => acc + curr.sales, 0);
  const calculatedPurchasesTotal = monthlyInput.reduce((acc, curr) => acc + curr.purchases, 0);
  const kajishouhi = currentYearData?.householdConsumption || 0;
  const zatsushuunyuu = currentYearData?.miscIncome || 0;
  const totalSales = calculatedSalesTotal + kajishouhi + zatsushuunyuu;

  // 2 & 3. 売上先・仕入先の明細
  const salesDetails = useMemo(() => {
    if (!currentYearData) return [];
    const grouped: Record<string, number> = {};
    currentYearData.sales.forEach((s) => {
      grouped[s.client] = (grouped[s.client] || 0) + s.amount;
    });
    const infoMap = currentYearData.clientInfo || {};
    return Object.entries(grouped)
      .sort((a, b) => b[1] - a[1])
      .map(([name, amount]) => ({
        name,
        registrationNumber: infoMap[name]?.registrationNumber || '',
        address: infoMap[name]?.address || '',
        amount,
      }));
  }, [currentYearData]);

  const purchasesDetails = useMemo(() => {
    if (!currentYearData) return [];
    const grouped: Record<string, number> = {};
    currentYearData.purchases.forEach((p) => {
      grouped[p.supplier] = (grouped[p.supplier] || 0) + p.amount;
    });
    const infoMap = currentYearData.supplierInfo || {};
    return Object.entries(grouped)
      .sort((a, b) => b[1] - a[1])
      .map(([name, amount]) => ({
        name,
        registrationNumber: infoMap[name]?.registrationNumber || '',
        address: infoMap[name]?.address || '',
        amount,
      }));
  }, [currentYearData]);

  // 4. 経費の集計
  const categoryTotals = useMemo(
    () => (currentYearData ? aggregateExpensesByCategory(currentYearData) : {}),
    [currentYearData]
  );
  const getExpense = (cat: string) => categoryTotals[cat] || 0;

  // 地代家賃の按分前年間合計（内訳自動転記用）
  const rawRentAnnualTotal = useMemo(() => {
    if (!currentYearData) return 0;
    const cols = resolveExpenseColumns(currentYearData);
    return currentYearData.expenses
      .filter((e) => resolveExpenseCategory(e, cols) === '地代家賃')
      .reduce((sum, e) => sum + (e.amount || 0), 0);
  }, [currentYearData]);

  const expenses = {
    sozeiKouka: getExpense('租税公課'),
    nidzukuri: getExpense('荷造運賃'),
    suidouKounetsu: getExpense('水道光熱費'),
    ryohiKoutsu: getExpense('旅費交通費'),
    tsuushin: getExpense('通信費'),
    koukoku: getExpense('広告宣伝費'),
    settai: getExpense('接待交際費'),
    songai: getExpense('損害保険料'),
    shuuzen: getExpense('修繕費'),
    shomouhin: getExpense('消耗品費'),
    genkashoukyaku: getExpense('減価償却費'),
    fukuri: getExpense('福利厚生費'),
    kyuuryou: getExpense('給料賃金'),
    gaichuu: getExpense('外注工賃'),
    rishi: getExpense('利子割引料'),
    chidai: getExpense('地代家賃'),
    kashidaore: getExpense('貸倒金'),
    zappi: getExpense('雑費'),
  };

  const expenseRows = [
    { serial: '8', name: '租税公課', amount: expenses.sozeiKouka },
    { serial: '9', name: '荷造運賃', amount: expenses.nidzukuri },
    { serial: '10', name: '水道光熱費', amount: expenses.suidouKounetsu },
    { serial: '11', name: '旅費交通費', amount: expenses.ryohiKoutsu },
    { serial: '12', name: '通信費', amount: expenses.tsuushin },
    { serial: '13', name: '広告宣伝費', amount: expenses.koukoku },
    { serial: '14', name: '接待交際費', amount: expenses.settai },
    { serial: '15', name: '損害保険料', amount: expenses.songai },
    { serial: '16', name: '修繕費', amount: expenses.shuuzen },
    { serial: '17', name: '消耗品費', amount: expenses.shomouhin },
    { serial: '18', name: '減価償却費', amount: expenses.genkashoukyaku },
    { serial: '19', name: '福利厚生費', amount: expenses.fukuri },
    { serial: '20', name: '給料賃金', amount: expenses.kyuuryou },
    { serial: '21', name: '外注工賃', amount: expenses.gaichuu },
    { serial: '22', name: '利子割引料', amount: expenses.rishi },
    { serial: '23', name: '地代家賃', amount: expenses.chidai },
    { serial: '24', name: '貸倒金', amount: expenses.kashidaore },
    { serial: '31', name: '雑費', amount: expenses.zappi },
  ];
  const visibleExpenseRows = hideZeroExpenses
    ? expenseRows.filter((row) => row.amount !== 0)
    : expenseRows;
  const expensesTotal = Object.values(expenses).reduce((a, b) => a + b, 0);

  const getBal = (key: string) => currentYearData?.openingBalances[key] || 0;

  const prevYearStr = (parseInt(currentYear, 10) - 1).toString();
  const prevYearData = appData?.years[prevYearStr];

  const autoCollectedPrevSales =
    prevYearData?.sales
      .filter((s) => s.depositDate >= `${currentYear}-01-01` && s.depositDate <= `${currentYear}-12-31`)
      .reduce((sum, s) => sum + s.amount, 0) || 0;

  const prevReceivables = currentYearData?.previousReceivables || [];
  const prevReceivablesTotal =
    prevReceivables.reduce((sum, r) => sum + r.amount, 0) + autoCollectedPrevSales;

  const uncollectedSales =
    currentYearData?.sales
      .filter((s) => !s.depositDate || s.depositDate > `${currentYear}-12-31`)
      .reduce((sum, s) => sum + s.amount, 0) || 0;
  const collectedSales =
    currentYearData?.sales
      .filter((s) => s.depositDate && s.depositDate <= `${currentYear}-12-31`)
      .reduce((sum, s) => sum + s.amount, 0) || 0;

  const openingAccountsReceivable = getBal('売掛金');
  const closingAccountsReceivable = openingAccountsReceivable - prevReceivablesTotal + uncollectedSales;

  // 事業主貸・借の期末残高計算（雑収入・家事消費も事業主貸に加算しB/Sを完全一致させる）
  const jigyoushunKashi_Dr = collectedSales + prevReceivablesTotal + kajishouhi + zatsushuunyuu;
  const jigyoushunKashi_Cr = calculatedPurchasesTotal + expensesTotal;
  const jigyoushunBalance = jigyoushunKashi_Dr - jigyoushunKashi_Cr;
  const closingJigyoushunKashi = jigyoushunBalance > 0 ? jigyoushunBalance : 0;
  const closingJigyoushunKari = jigyoushunBalance < 0 ? Math.abs(jigyoushunBalance) : 0;

  const openingMotouire =
    getBal('元入金') +
    getBal('青色申告特別控除前の所得金額') +
    getBal('事業主借') -
    getBal('事業主貸');

  const bsAssets = [
    { name: '現金', start: getBal('現金'), end: getBal('現金') },
    { name: '当座預金', start: getBal('当座預金'), end: getBal('当座預金') },
    { name: '定期預金', start: getBal('定期預金'), end: getBal('定期預金') },
    { name: 'その他の預金', start: getBal('その他の預金'), end: getBal('その他の預金') },
    { name: '受取手形', start: getBal('受取手形'), end: getBal('受取手形') },
    { name: '売掛金', start: openingAccountsReceivable, end: closingAccountsReceivable },
    { name: '有価証券', start: getBal('有価証券'), end: getBal('有価証券') },
    { name: '棚卸資産', start: getBal('商品'), end: summary?.closingInventory || 0 },
    { name: '前払金', start: getBal('前払金'), end: getBal('前払金') },
    { name: '貸付金', start: getBal('貸付金'), end: getBal('貸付金') },
    { name: '建物', start: getBal('建物'), end: getBal('建物') },
    { name: '建物附属設備', start: getBal('建物附属設備'), end: getBal('建物附属設備') },
    { name: '機械装置', start: getBal('機械装置'), end: getBal('機械装置') },
    { name: '車両運搬具', start: getBal('車両運搬具'), end: getBal('車両運搬具') },
    { name: '工具・器具・備品', start: getBal('工具・器具・備品'), end: getBal('工具・器具・備品') },
    { name: '土地', start: getBal('土地'), end: getBal('土地') },
    { name: '事業主貸', start: 0, end: closingJigyoushunKashi },
  ];
  const bsAssetsTotal = bsAssets.reduce(
    (acc, curr) => ({ start: acc.start + curr.start, end: acc.end + curr.end }),
    { start: 0, end: 0 }
  );

  const bsLiabilities = [
    { name: '支払手形', start: getBal('支払手形'), end: getBal('支払手形') },
    { name: '買掛金', start: getBal('買掛金'), end: getBal('買掛金') },
    { name: '借入金', start: getBal('借入金'), end: getBal('借入金') },
    { name: '未払金', start: getBal('未払金'), end: getBal('未払金') },
    { name: '前受金', start: getBal('前受金'), end: getBal('前受金') },
    { name: '預り金', start: getBal('預り金'), end: getBal('預り金') },
    { name: '貸倒引当金', start: getBal('貸倒引当金'), end: getBal('貸倒引当金') },
    { name: '事業主借', start: 0, end: closingJigyoushunKari },
    { name: '元入金', start: openingMotouire, end: openingMotouire },
  ];
  const bsLiabilitiesTotal = {
    start: bsLiabilities.reduce((acc, curr) => acc + curr.start, 0),
    end: bsLiabilities.reduce((acc, curr) => acc + curr.end, 0) + (summary?.income || 0),
  };

  const preFilingChecks = useMemo(() => {
    if (!currentYearData) return [];
    return runPreFilingChecks(
      currentYearData,
      currentYear,
      prevYearData,
      bsAssetsTotal.end,
      bsLiabilitiesTotal.end
    );
  }, [currentYearData, currentYear, prevYearData, bsAssetsTotal.end, bsLiabilitiesTotal.end]);

  const rentDetails = currentYearData?.rentDetails || [];

  const handleUpdateCounterparty = (
    type: 'clientInfo' | 'supplierInfo',
    name: string,
    field: keyof CounterpartyInfo,
    value: string
  ) => {
    if (!currentYearData) return;
    const prevMap = currentYearData[type] || {};
    const nextMap = {
      ...prevMap,
      [name]: {
        ...prevMap[name],
        [field]: value.trim() || undefined,
      },
    };
    updateYearPatch({ [type]: nextMap });
  };

  const handleAddRentDetail = () => {
    if (!newRentLandlord.trim()) return;
    const item: RentDetail = {
      id: crypto.randomUUID(),
      propertyType: newRentProperty.trim() || '自宅兼事務所',
      landlordName: newRentLandlord.trim(),
      landlordAddress: newRentAddress.trim(),
      annualRent: parseInt(newRentAnnual.replace(/[^0-9]/g, ''), 10) || 0,
      businessExpense: parseInt(newRentBusiness.replace(/[^0-9]/g, ''), 10) || 0,
    };
    updateYearPatch({ rentDetails: [...rentDetails, item] }, '地代家賃内訳の追加');
    setNewRentLandlord('');
    setNewRentAddress('');
    setNewRentAnnual('');
    setNewRentBusiness('');
  };

  const handleUpdateRentDetail = (id: string, patch: Partial<RentDetail>) => {
    const next = rentDetails.map((r) => (r.id === id ? { ...r, ...patch } : r));
    updateYearPatch({ rentDetails: next });
  };

  const handleDeleteRentDetail = (id: string) => {
    const next = rentDetails.filter((r) => r.id !== id);
    updateYearPatch({ rentDetails: next }, '地代家賃内訳の削除');
  };

  const handlePrefillRentFromExpenses = () => {
    setNewRentAnnual(String(rawRentAnnualTotal));
    setNewRentBusiness(String(expenses.chidai));
  };

  const formatCurrency = (num: number | undefined | null) => {
    if (!isSubscribed) return '888,888';
    if (num === 0) return '0';
    if (!num) return '－';
    if (num < 0) return '△' + new Intl.NumberFormat('ja-JP').format(Math.abs(num));
    return new Intl.NumberFormat('ja-JP').format(num);
  };

  const incomeBeforeDeduction = summary?.income || 0;
  const incomeAfterDeduction = Math.max(0, incomeBeforeDeduction - deduction);
  const appliedDeduction = Math.min(deduction, Math.max(0, incomeBeforeDeduction));

  const handleDownloadCsv = () => {
    if (!isSubscribed) return;
    const rows: (string | number)[][] = [
      ['損益計算書', `${currentYear}年`],
      ['項目', '金額（円）'],
      ['売上高', calculatedSalesTotal],
      ['家事消費等', kajishouhi],
      ['雑収入', zatsushuunyuu],
      ['売上（収入）金額 合計', totalSales],
      ['期首商品棚卸高', currentYearData?.openingBalances['商品'] || 0],
      ['仕入金額', calculatedPurchasesTotal],
      ['期末商品棚卸高', summary?.closingInventory || 0],
      ['売上原価', summary?.costOfSales || 0],
      ['差引金額（売上総利益）', totalSales - (summary?.costOfSales || 0)],
      ...expenseRows.map((r) => [r.name, r.amount]),
      ['経費合計', expensesTotal],
      ['青色申告特別控除前の所得金額', incomeBeforeDeduction],
      [`青色申告特別控除額（${deduction / 10000}万円選択・適用額）`, appliedDeduction],
      ['青色申告特別控除後の所得金額（目安）', incomeAfterDeduction],
      ['（参考）源泉徴収税額 合計', summary?.totalWithholdingTax || 0],
      [],
      ['売上（収入）金額の明細', `${currentYear}年`],
      ['登録番号・法人番号', '売上先名', '所在地', '売上金額（円）'],
      ...salesDetails.map((d) => [d.registrationNumber, d.name, d.address, d.amount]),
      [],
      ['地代家賃の内訳', `${currentYear}年`],
      ['賃借物件', '支払先氏名・名称', '支払先住所', '本年中の賃借料（円）', 'うち必要経費算入額（円）'],
      ...rentDetails.map((r) => [
        r.propertyType,
        r.landlordName,
        r.landlordAddress,
        r.annualRent,
        r.businessExpense,
      ]),
      [],
      ['貸借対照表', `${currentYear}年`],
      ['区分', '科目', '期首（円）', '期末（円）'],
      ...bsAssets.map((i) => ['資産', i.name, i.start, i.end]),
      ['資産', '合計', bsAssetsTotal.start, bsAssetsTotal.end],
      ...bsLiabilities.map((i) => ['負債・資本', i.name, i.start, i.end]),
      ['負債・資本', '青色申告特別控除前の所得金額', '', incomeBeforeDeduction],
      ['負債・資本', '合計', bsLiabilitiesTotal.start, bsLiabilitiesTotal.end],
    ];
    downloadCsvFile(`決算書_${currentYear}.csv`, rows);
  };

  const amountClass = !isSubscribed ? 'blur-amount' : 'copyable-amount';

  const copyProps = (val: number | undefined | null, label?: string) => ({
    readOnly: true,
    onClick: () => copyAmount(val, label),
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        copyAmount(val, label);
      }
    },
    title: 'クリックまたはEnterで数値をコピー（e-Tax転記用）',
  });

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

  const rentDetailsExpenseTotal = rentDetails.reduce((s, r) => s + r.businessExpense, 0);

  return (
    <div className="relative">
      {copiedToast && (
        <div className="fixed bottom-6 right-6 z-50 bg-gray-900 text-white text-xs sm:text-sm font-medium px-4 py-2.5 rounded-lg shadow-lg no-print">
          ✓ {copiedToast}
        </div>
      )}

      {!isSubscribed && (
        <div className="bg-white border-t-4 border-blue-500 shadow-md p-6 rounded-lg text-center max-w-3xl mx-auto mt-4 animate-fade-in mb-8 no-print">
          <h3 className="text-2xl font-bold text-gray-900 mb-3">青色申告決算書の機能は有料です</h3>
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

      <div className="legacy-blue-return text-left">
        <style>{`
          .legacy-blue-return { background: #fff; color: #333; font-family: "Hiragino Kaku Gothic ProN", "メイリオ", "ＭＳ ゴシック", sans-serif; line-height: 180%; font-size: 14px; margin: 0; padding: 0;}
          .legacy-blue-return .container { width: 960px; max-width: 100%; margin: 0 auto; padding: 2px 10px; box-sizing: border-box;}
          .legacy-blue-return h2 { font-weight: normal; font-size: 128.6%; border-bottom: 2px dotted #ea9000; padding-bottom: 6px; margin: 40px 0 14px 0; color: #333;}
          .legacy-blue-return h3 { color: #197f4a; margin: 20px 0 10px; font-weight: normal; font-size: 120%;}
          .legacy-blue-return .area-title { color: #197f4a; font-weight: bold; font-size: 171.4%; margin: 40px 0 20px 0; border: none; }
          .legacy-blue-return .copyable-amount { cursor: pointer; transition: background-color 0.15s, border-color 0.15s; }
          .legacy-blue-return .copyable-amount:hover { background-color: #e6f4ec !important; border-color: #197f4a !important; }
          .legacy-blue-return .editable-box { background-color: #fff !important; border: 1px solid #93c5fd !important; color: #111 !important; }
          
          .legacy-blue-return .p-contentsList { display: flex; align-items: center; border-bottom: 1px dotted #ccc; padding: 8px 0; }
          .legacy-blue-return .p-contentsList.sticky { background: #f2efe4; border-top: 1px solid #ccc; border-bottom: 1px solid #ccc; font-weight: bold; }
          .legacy-blue-return .p-contentsList-2 { display: flex; align-items: center; padding: 12px 0; background: #eaf5ef; border-top: 2px solid #197f4a; border-bottom: 1px solid #ccc; font-weight: bold; }
          .legacy-blue-return .p-contentsList__leftSection { width: 25%; text-align: center; }
          .legacy-blue-return .p-contentsList__middleSection, .legacy-blue-return .p-contentsList__rightSection { width: 37.5%; text-align: center; }
          .legacy-blue-return .input-amount-inputbox { text-align: right; padding: 6px; border: 1px inset #ccc; width: 140px; font-size: 110%; background-color: #f0f0f0; border-style: solid; color: #333;}
          .legacy-blue-return .input-wrap { display: inline-flex; align-items: center; }
          .legacy-blue-return .c-unit__input { margin-left: 5px; }
          
          .legacy-blue-return .detailTableSection { border-top: 2px solid #197f4a; margin-top: 10px; background: #fff; border-bottom: 1px solid #ccc;}
          .legacy-blue-return .detailTableTitle { display: flex; background: #f2efe4; border-bottom: 1px solid #ccc; font-weight: bold; font-size: 12px; }
          .legacy-blue-return .detailTableTitle > div { padding: 12px 10px; box-sizing: border-box; border-left: 1px solid #ccc;}
          .legacy-blue-return .detailTableTitle > div:first-child { border-left: none; }
          .legacy-blue-return .detailTableContent { display: flex; border-bottom: 1px dotted #ccc; align-items: center; font-size: 13px;}
          .legacy-blue-return .detailTableContent > div { padding: 10px; box-sizing: border-box; }
          .legacy-blue-return .col-num { width: 8%; text-align: center; }
          .legacy-blue-return .col-reg { width: 25%; }
          .legacy-blue-return .col-name { width: 24%; }
          .legacy-blue-return .col-addr { width: 25%; }
          .legacy-blue-return .col-amount { width: 18%; text-align: right; }
          .legacy-blue-return .hNumber { font-weight: bold; background: #eee; padding: 2px 6px; border: 1px solid #ccc; border-radius: 2px; font-size: 11px;}
          
          .legacy-blue-return .l-calculation { border: 1px solid #ccc; margin-bottom: 20px; background: #fff;}
          .legacy-blue-return .accordion-title { background: #f2efe4; padding: 10px 15px; margin: 0; font-weight: bold; display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #ccc; }
          .legacy-blue-return .c-low { padding: 10px 15px; border-bottom: 1px dotted #ccc; display: flex; justify-content: space-between; align-items: center; }
          .legacy-blue-return .c-low:last-child { border-bottom: none; }
          .legacy-blue-return .c-subject { display: flex; align-items: center; }
          .legacy-blue-return .item-Serial { display: inline-block; width: 24px; text-align: center; background: #eee; border: 1px solid #ccc; margin-right: 10px; font-size: 12px;}
          .legacy-blue-return .input-wrap input { text-align: right; border: 1px solid #ccc; background: #f0f0f0; width: 140px; padding: 4px; color: #333;}
          .legacy-blue-return .total.fixed { border: 2px solid #197f4a; background: #eaf5ef; margin-bottom: 30px;}
          .legacy-blue-return .c-subject__total { font-weight: bold; font-size: 110%; }
          
          .legacy-blue-return .p-input__price__title { display: flex; justify-content: flex-end; padding: 10px 15px; font-weight: bold; font-size: 12px; background: #f9f9f9; border-bottom: 1px solid #ccc; }
          .legacy-blue-return .p-input__price__title__left, .legacy-blue-return .p-input__price__title__right { width: 160px; text-align: center; margin-left: 10px;}
          .legacy-blue-return .p-input__price__ultag { list-style: none; margin: 0; padding: 0; }
          .legacy-blue-return .p-input__price__ultag li { display: flex; align-items: center; justify-content: space-between; padding: 8px 15px; border-bottom: 1px dotted #ccc; }
          .legacy-blue-return .p-input__price__subtitle { width: 30%; font-size: 14px;}
          .legacy-blue-return .p-input__price__contentBox { display: flex; width: 70%; justify-content: flex-end; }
          .legacy-blue-return .p-input__price__contentBox__left, .legacy-blue-return .p-input__price__contentBox__right { width: 160px; display: flex; align-items: center; justify-content: flex-end; margin-left: 10px;}
          .legacy-blue-return .bs-input-row { display: inline-flex; align-items: center; }
          .legacy-blue-return .mobile-only-label { display: none; }
          .legacy-blue-return .c-title__content__befote { display: inline-flex; align-items: center; margin-left: 20px; font-weight: normal; font-size: 12px;}
          .legacy-blue-return .c-title__price-wrap { font-weight: bold; margin-left: 10px; font-size: 16px;}
          .legacy-blue-return .p-input__price__sum { background: #fcfaf2; font-weight: bold; }
          .legacy-blue-return .csv-download-bar { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
          .legacy-blue-return .csv-download-btn { padding: 8px 16px; background: #197f4a; color: #fff; border-radius: 6px; border: none; font-size: 14px; }
          .legacy-blue-return .print-btn { padding: 8px 16px; background: #f3f4f6; color: #374151; border-radius: 6px; border: 1px solid #d1d5db; font-size: 14px; cursor: pointer; }
          .legacy-blue-return .blue-deduction-select { padding: 6px 8px; border: 1px solid #ccc; border-radius: 4px; background: #fff; }

          .blur-amount {
            filter: blur(4px);
            color: #9ca3af !important;
            font-family: monospace;
            user-select: none;
            pointer-events: none;
          }

          @media (max-width: 767px) {
            .legacy-blue-return { font-size: 13px; line-height: 160%; }
            .legacy-blue-return .container { padding: 8px 10px; margin-top: 8px !important; }
            .legacy-blue-return .area-title { font-size: 135%; margin: 28px 0 14px 0; }
            .legacy-blue-return .csv-download-btn, .legacy-blue-return .print-btn { width: 100%; min-height: 44px; font-size: 13px; font-weight: bold; }
            .legacy-blue-return .blue-deduction-select { min-height: 40px; font-size: 16px; }
            .legacy-blue-return .mobile-only-label { display: block; font-size: 11px; color: #666; font-weight: bold; margin-bottom: 2px; }

            .legacy-blue-return .p-contentsList,
            .legacy-blue-return .p-contentsList-2 { padding: 8px 4px; gap: 4px; }
            .legacy-blue-return .p-contentsList__leftSection { width: 72px; flex-shrink: 0; font-size: 12px; text-align: left; }
            .legacy-blue-return .p-contentsList__middleSection,
            .legacy-blue-return .p-contentsList__rightSection { width: auto; flex: 1; min-width: 0; font-size: 11px; }
            .legacy-blue-return .p-contentsList .input-wrap,
            .legacy-blue-return .p-contentsList-2 .input-wrap { width: 100%; justify-content: flex-end; }
            .legacy-blue-return .p-contentsList .input-amount-inputbox,
            .legacy-blue-return .p-contentsList-2 .input-amount-inputbox { width: 100%; min-width: 0; max-width: 100%; box-sizing: border-box; font-size: 13px; padding: 5px 4px; }
            .legacy-blue-return .c-unit__input { margin-left: 3px; font-size: 11px; flex-shrink: 0; }

            .legacy-blue-return .detailTableTitle { display: none; }
            .legacy-blue-return .detailTableContent { flex-direction: column; align-items: stretch; padding: 12px; gap: 8px; }
            .legacy-blue-return .detailTableContent > div { width: 100%; padding: 0; text-align: left; }
            .legacy-blue-return .detailTableContent .input-amount-inputbox { width: 100% !important; box-sizing: border-box; font-size: 13px; }
            .legacy-blue-return .detailTableContent .input-wrap { width: 100%; justify-content: flex-start !important; }

            .legacy-blue-return .accordion-title { flex-wrap: wrap; gap: 6px; padding: 10px 12px; }
            .legacy-blue-return .c-low { flex-wrap: wrap; gap: 6px; padding: 10px 12px; }
            .legacy-blue-return .c-subject { flex: 1 1 170px; min-width: 0; line-height: 1.45; }
            .legacy-blue-return .item-Serial { flex-shrink: 0; margin-right: 6px; }
            .legacy-blue-return .c-low .input-wrap { margin-left: auto; flex-shrink: 0; }
            .legacy-blue-return .c-low .input-wrap input { width: 120px; box-sizing: border-box; font-size: 13px; }
            .legacy-blue-return .total.fixed { padding: 12px !important; }
            .legacy-blue-return .total.fixed .c-low { flex-direction: column !important; align-items: stretch !important; gap: 10px; }
            .legacy-blue-return .total.fixed .input-wrap_total { display: flex; align-items: center; justify-content: flex-end; gap: 6px; }
            .legacy-blue-return .total.fixed .input-wrap_total input { width: 100% !important; max-width: 210px; box-sizing: border-box; font-size: 115% !important; }

            .legacy-blue-return .balance-sheet .accordion-title { flex-direction: column; align-items: flex-start; gap: 6px; }
            .legacy-blue-return .c-title__price { display: flex; flex-wrap: wrap; gap: 4px 14px; }
            .legacy-blue-return .c-title__content__befote { margin-left: 0; }
            .legacy-blue-return .c-title__price-wrap { font-size: 14px; margin-left: 4px; }
            .legacy-blue-return .p-input__price__title { display: none; }
            .legacy-blue-return .p-input__price__ultag li { flex-direction: column; align-items: stretch; padding: 10px 12px; gap: 6px; }
            .legacy-blue-return .p-input__price__subtitle { width: 100%; font-weight: bold; font-size: 13px; }
            .legacy-blue-return .p-input__price__contentBox { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; width: 100%; }
            .legacy-blue-return .p-input__price__contentBox__left,
            .legacy-blue-return .p-input__price__contentBox__right { width: 100%; margin-left: 0; flex-direction: column; align-items: stretch; justify-content: flex-start; }
            .legacy-blue-return .bs-input-row { display: flex; align-items: center; gap: 4px; width: 100%; }
            .legacy-blue-return .bs-input-row .input-amount-inputbox { width: 100%; min-width: 0; box-sizing: border-box; font-size: 13px; padding: 5px 4px; }
            .legacy-blue-return .p-input__price--pricetag { font-size: 11px; flex-shrink: 0; }
          }
        `}</style>

        <div className="container" style={{ marginTop: '20px' }}>
          <div id="contents" style={{ marginBottom: '80px' }}>
            <div className="csv-download-bar no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="print-btn"
              >
                印刷 / PDF保存
              </button>
              <button
                type="button"
                onClick={handleDownloadCsv}
                disabled={!isSubscribed}
                className="csv-download-btn"
                style={{ cursor: isSubscribed ? 'pointer' : 'not-allowed', opacity: isSubscribed ? 1 : 0.5 }}
              >
                決算書CSVをダウンロード（P/L・B/S・内訳）
              </button>
            </div>

            <div className="no-print" style={{ fontSize: '12px', color: '#197f4a', background: '#eaf5ef', border: '1px solid #b7dfc9', borderRadius: '6px', padding: '8px 12px', marginBottom: '14px' }}>
              💡 <strong>e-Tax転記のコツ：</strong>グレーの金額欄をクリックすると、カンマなしの数字をワンクリックでコピーできます。そのまま確定申告書等作成コーナーへ貼り付けられます。
            </div>

            {/* 確定申告前セルフチェック */}
            {preFilingChecks.length > 0 && (
              <div className="no-print" style={{ border: '1px solid #d1d5db', borderRadius: '6px', padding: '12px 14px', marginBottom: '16px', background: '#f9fafb' }}>
                <div style={{ fontWeight: 'bold', fontSize: '13px', marginBottom: '8px', color: '#1f2937' }}>
                  確定申告前セルフチェック（{currentYear}年分）
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {preFilingChecks.map((item) => {
                    const palette =
                      item.level === 'error'
                        ? { bg: '#fef2f2', border: '#fecaca', text: '#991b1b', icon: '✕' }
                        : item.level === 'warn'
                          ? { bg: '#fffbeb', border: '#fde68a', text: '#92400e', icon: '!' }
                          : { bg: '#f0fdf4', border: '#bbf7d0', text: '#166534', icon: '✓' };
                    return (
                      <div
                        key={item.id}
                        style={{
                          background: palette.bg,
                          border: `1px solid ${palette.border}`,
                          color: palette.text,
                          borderRadius: '5px',
                          padding: '6px 10px',
                          fontSize: '12px',
                          lineHeight: 1.5,
                        }}
                      >
                        <strong>
                          [{palette.icon}] {item.title}
                        </strong>
                        <div style={{ marginTop: '2px', opacity: 0.9 }}>{item.detail}</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <details className="no-print" style={{ border: '1px solid #ccc', borderRadius: '6px', padding: '10px 14px', marginBottom: '20px', background: '#fcfaf2' }}>
              <summary style={{ cursor: 'pointer', fontWeight: 'bold' }}>
                e-Tax（確定申告書等作成コーナー）への転記ガイド
              </summary>
              <div style={{ marginTop: '8px', fontSize: '13px' }}>
                <p style={{ margin: '4px 0' }}>
                  この画面の並びは、国税庁「確定申告書等作成コーナー」の青色申告決算書の入力画面（月別の入力 → 売上・仕入の明細 → 地代家賃の内訳 → 損益計算書 → 貸借対照表）と対応しています。上から順に同じ項目へ入力してください。
                </p>
                <ol style={{ margin: '4px 0', paddingLeft: '20px' }}>
                  <li>作成コーナーで「所得税」→「青色申告決算書（一般用）」を選び、年分を指定します。</li>
                  <li>「月別の入力」：本画面の月別売上・仕入金額（雑収入がある場合は雑収入欄）を各欄に入力します。</li>
                  <li>「売上（収入）金額の明細」「仕入金額の明細」：取引先名・登録番号・所在地・金額を入力します。</li>
                  <li>「地代家賃の内訳」：自宅兼事務所などの家賃がある場合は、本画面で整理した内訳を入力します。</li>
                  <li>「損益計算書の入力」：売上原価・経費の各項目（項目番号1〜33）を同じ番号の欄へ入力します（0円の科目は空欄のままでOK。シンプル科目でまとめた経費は「31 雑費」に集計されます）。</li>
                  <li>「貸借対照表（資産負債調）の入力」：資産の部・負債・資本の部の期首／期末を入力します。</li>
                  <li>「青色申告特別控除前の所得金額」が本画面の値と一致することを確認し、控除額を選択します。源泉徴収税額がある場合は、続く確定申告書（第一表・第二表）へ転記してください。</li>
                </ol>
                <p style={{ margin: '4px 0', color: '#666' }}>
                  ※ 作成コーナーの画面構成は年度により変わることがあります。最終的な内容は必ずご自身で確認してください。
                </p>
              </div>
            </details>

            {/* 1. 月別の入力 */}
            <div style={{ marginBottom: '40px' }}>
              <h3>月別の入力</h3>
              <div className="p-contentsList sticky">
                <div className="p-contentsList__leftSection number">月</div>
                <div className="p-contentsList__middleSection name">売上（収入）金額（円）</div>
                <div className="p-contentsList__rightSection price">仕入金額（円）</div>
              </div>
              {monthlyInput.map((item, index) => (
                <div className="p-contentsList" key={index}>
                  <div className="p-contentsList__leftSection number">{item.month}月</div>
                  <div className="p-contentsList__middleSection name">
                    <span className="input-wrap">
                      <input
                        type="text"
                        className={`input-amount-inputbox ${amountClass}`}
                        value={formatCurrency(item.sales)}
                        {...copyProps(item.sales, `${item.month}月売上`)}
                      />
                      <span className="c-unit__input">円</span>
                    </span>
                  </div>
                  <div className="p-contentsList__rightSection price">
                    <span className="input-wrap">
                      <input
                        type="text"
                        className={`input-amount-inputbox ${amountClass}`}
                        value={formatCurrency(item.purchases)}
                        {...copyProps(item.purchases, `${item.month}月仕入`)}
                      />
                      <span className="c-unit__input">円</span>
                    </span>
                  </div>
                </div>
              ))}
              <div className="p-contentsList">
                <div className="p-contentsList__leftSection number">家事消費等</div>
                <div className="p-contentsList__middleSection name">
                  <span className="input-wrap">
                    <input
                      type="number"
                      min={0}
                      className="input-amount-inputbox editable-box"
                      value={kajishouhi === 0 ? '' : kajishouhi}
                      placeholder="0"
                      onChange={(e) => {
                        const val = Math.max(0, parseInt(e.target.value, 10) || 0);
                        updateYearPatch({ householdConsumption: val || undefined });
                      }}
                    />
                    <span className="c-unit__input">円</span>
                  </span>
                </div>
                <div className="p-contentsList__rightSection price" style={{ fontSize: '11px', color: '#666' }}>
                  （必要な場合のみ直接入力）
                </div>
              </div>
              <div className="p-contentsList">
                <div className="p-contentsList__leftSection number">雑収入</div>
                <div className="p-contentsList__middleSection name">
                  <span className="input-wrap">
                    <input
                      type="number"
                      min={0}
                      className="input-amount-inputbox editable-box"
                      value={zatsushuunyuu === 0 ? '' : zatsushuunyuu}
                      placeholder="0"
                      onChange={(e) => {
                        const val = Math.max(0, parseInt(e.target.value, 10) || 0);
                        updateYearPatch({ miscIncome: val || undefined });
                      }}
                    />
                    <span className="c-unit__input">円</span>
                  </span>
                </div>
                <div className="p-contentsList__rightSection price" style={{ fontSize: '11px', color: '#666' }}>
                  （補助金・還付金等があれば入力）
                </div>
              </div>
              <div className="p-contentsList-2">
                <div className="p-contentsList__leftSection number">合計</div>
                <div className="p-contentsList__middleSection name">
                  <span className="input-wrap">
                    <input
                      type="text"
                      className={`input-amount-inputbox ${amountClass}`}
                      style={{ fontWeight: 'bold', background: 'transparent', border: 'none' }}
                      value={formatCurrency(totalSales)}
                      {...copyProps(totalSales, '売上合計')}
                    />
                    <span className="c-unit__input">円</span>
                  </span>
                </div>
                <div className="p-contentsList__rightSection price">
                  <span className="input-wrap">
                    <input
                      type="text"
                      className={`input-amount-inputbox ${amountClass}`}
                      style={{ fontWeight: 'bold', background: 'transparent', border: 'none' }}
                      value={formatCurrency(calculatedPurchasesTotal)}
                      {...copyProps(calculatedPurchasesTotal, '仕入合計')}
                    />
                    <span className="c-unit__input">円</span>
                  </span>
                </div>
              </div>
            </div>

            {/* 2. 売上（収入）金額の明細 */}
            <div style={{ marginBottom: '40px' }}>
              <h3>売上（収入）金額の明細（登録番号・所在地は編集して保存できます）</h3>
              <div className="detailTableSection">
                <div className="detailTableTitle">
                  <div className="col-num"></div>
                  <div className="col-reg">登録番号又は法人番号</div>
                  <div className="col-name">売上先名</div>
                  <div className="col-addr">所在地</div>
                  <div className="col-amount">売上（収入）金額（円）</div>
                </div>
                {salesDetails.length > 0 ? (
                  salesDetails.map((detail, index) => (
                    <div className="detailTableContent" key={detail.name}>
                      <div className="col-num">
                        <span className="hNumber">{index + 1}件目</span>
                      </div>
                      <div className="col-reg">
                        <span className="mobile-only-label">登録番号又は法人番号</span>
                        <input
                          type="text"
                          className="input-amount-inputbox editable-box"
                          style={{ width: '100%', textAlign: 'left' }}
                          defaultValue={detail.registrationNumber}
                          placeholder="T1234567890123 等"
                          onBlur={(e) =>
                            handleUpdateCounterparty('clientInfo', detail.name, 'registrationNumber', e.target.value)
                          }
                        />
                      </div>
                      <div className="col-name">
                        <span className="mobile-only-label">売上先名</span>
                        <input
                          type="text"
                          className="input-amount-inputbox"
                          style={{ width: '100%', textAlign: 'left' }}
                          value={detail.name}
                          readOnly
                        />
                      </div>
                      <div className="col-addr">
                        <span className="mobile-only-label">所在地</span>
                        <input
                          type="text"
                          className="input-amount-inputbox editable-box"
                          style={{ width: '100%', textAlign: 'left' }}
                          defaultValue={detail.address}
                          placeholder="都道府県・市区町村..."
                          onBlur={(e) =>
                            handleUpdateCounterparty('clientInfo', detail.name, 'address', e.target.value)
                          }
                        />
                      </div>
                      <div className="col-amount">
                        <span className="mobile-only-label">売上（収入）金額（円）</span>
                        <span className="input-wrap w100" style={{ justifyContent: 'flex-end' }}>
                          <input
                            type="text"
                            className={`input-amount-inputbox ${amountClass}`}
                            style={{ width: '100px' }}
                            value={formatCurrency(detail.amount)}
                            {...copyProps(detail.amount, detail.name)}
                          />
                        </span>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="p-4 text-center text-gray-500">明細はありません</div>
                )}
              </div>
            </div>

            {/* 3. 仕入金額の明細（仕入がある場合のみ表示、または空で表示） */}
            {purchasesDetails.length > 0 && (
              <div style={{ marginBottom: '40px' }}>
                <h3>仕入金額の明細</h3>
                <div className="detailTableSection">
                  <div className="detailTableTitle">
                    <div className="col-num"></div>
                    <div className="col-reg">登録番号又は法人番号</div>
                    <div className="col-name">仕入先名</div>
                    <div className="col-addr">所在地</div>
                    <div className="col-amount">仕入金額（円）</div>
                  </div>
                  {purchasesDetails.map((detail, index) => (
                    <div className="detailTableContent" key={detail.name}>
                      <div className="col-num">
                        <span className="hNumber">{index + 1}件目</span>
                      </div>
                      <div className="col-reg">
                        <span className="mobile-only-label">登録番号又は法人番号</span>
                        <input
                          type="text"
                          className="input-amount-inputbox editable-box"
                          style={{ width: '100%', textAlign: 'left' }}
                          defaultValue={detail.registrationNumber}
                          placeholder="任意入力"
                          onBlur={(e) =>
                            handleUpdateCounterparty('supplierInfo', detail.name, 'registrationNumber', e.target.value)
                          }
                        />
                      </div>
                      <div className="col-name">
                        <span className="mobile-only-label">仕入先名</span>
                        <input
                          type="text"
                          className="input-amount-inputbox"
                          style={{ width: '100%', textAlign: 'left' }}
                          value={detail.name}
                          readOnly
                        />
                      </div>
                      <div className="col-addr">
                        <span className="mobile-only-label">所在地</span>
                        <input
                          type="text"
                          className="input-amount-inputbox editable-box"
                          style={{ width: '100%', textAlign: 'left' }}
                          defaultValue={detail.address}
                          placeholder="都道府県・市区町村..."
                          onBlur={(e) =>
                            handleUpdateCounterparty('supplierInfo', detail.name, 'address', e.target.value)
                          }
                        />
                      </div>
                      <div className="col-amount">
                        <span className="mobile-only-label">仕入金額（円）</span>
                        <span className="input-wrap w100" style={{ justifyContent: 'flex-end' }}>
                          <input
                            type="text"
                            className={`input-amount-inputbox ${amountClass}`}
                            style={{ width: '100px' }}
                            value={formatCurrency(detail.amount)}
                            {...copyProps(detail.amount, detail.name)}
                          />
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 3-2. 地代家賃の内訳（決算書3ページ目対応） */}
            <div style={{ marginBottom: '40px' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <h3 style={{ margin: '20px 0 6px' }}>地代家賃の内訳（決算書3ページ目・e-Tax入力用）</h3>
                {expenses.chidai > 0 && (
                  <span style={{ fontSize: '12px', color: rentDetailsExpenseTotal === expenses.chidai ? '#166534' : '#92400e' }}>
                    損益計算書の地代家賃: <strong>{expenses.chidai.toLocaleString()}円</strong> ／ 内訳計:{' '}
                    <strong>{rentDetailsExpenseTotal.toLocaleString()}円</strong>
                  </span>
                )}
              </div>

              <div className="detailTableSection" style={{ padding: '12px' }}>
                {rentDetails.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '12px' }}>
                    {rentDetails.map((r) => (
                      <div
                        key={r.id}
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                          gap: '8px',
                          padding: '10px',
                          border: '1px solid #e5e7eb',
                          borderRadius: '6px',
                          background: '#fafafa',
                          alignItems: 'end',
                        }}
                      >
                        <div>
                          <label style={{ display: 'block', fontSize: '11px', color: '#666' }}>賃借物件</label>
                          <input
                            type="text"
                            className="input-amount-inputbox editable-box"
                            style={{ width: '100%', textAlign: 'left', fontSize: '12px' }}
                            defaultValue={r.propertyType}
                            onBlur={(e) => handleUpdateRentDetail(r.id, { propertyType: e.target.value })}
                          />
                        </div>
                        <div>
                          <label style={{ display: 'block', fontSize: '11px', color: '#666' }}>支払先（大家・管理会社）</label>
                          <input
                            type="text"
                            className="input-amount-inputbox editable-box"
                            style={{ width: '100%', textAlign: 'left', fontSize: '12px' }}
                            defaultValue={r.landlordName}
                            onBlur={(e) => handleUpdateRentDetail(r.id, { landlordName: e.target.value })}
                          />
                        </div>
                        <div>
                          <label style={{ display: 'block', fontSize: '11px', color: '#666' }}>支払先住所</label>
                          <input
                            type="text"
                            className="input-amount-inputbox editable-box"
                            style={{ width: '100%', textAlign: 'left', fontSize: '12px' }}
                            defaultValue={r.landlordAddress}
                            onBlur={(e) => handleUpdateRentDetail(r.id, { landlordAddress: e.target.value })}
                          />
                        </div>
                        <div>
                          <label style={{ display: 'block', fontSize: '11px', color: '#666' }}>本年中の賃借料（按分前）</label>
                          <input
                            type="number"
                            className="input-amount-inputbox editable-box"
                            style={{ width: '100%', fontSize: '12px' }}
                            defaultValue={r.annualRent}
                            onBlur={(e) =>
                              handleUpdateRentDetail(r.id, { annualRent: parseInt(e.target.value, 10) || 0 })
                            }
                          />
                        </div>
                        <div>
                          <label style={{ display: 'block', fontSize: '11px', color: '#666' }}>うち必要経費算入額</label>
                          <input
                            type="number"
                            className="input-amount-inputbox editable-box"
                            style={{ width: '100%', fontSize: '12px' }}
                            defaultValue={r.businessExpense}
                            onBlur={(e) =>
                              handleUpdateRentDetail(r.id, {
                                businessExpense: parseInt(e.target.value, 10) || 0,
                              })
                            }
                          />
                        </div>
                        <div className="no-print" style={{ textAlign: 'right' }}>
                          <button
                            type="button"
                            onClick={() => handleDeleteRentDetail(r.id)}
                            style={{
                              fontSize: '12px',
                              color: '#dc2626',
                              background: '#fef2f2',
                              border: '1px solid #fecaca',
                              borderRadius: '4px',
                              padding: '5px 10px',
                              cursor: 'pointer',
                            }}
                          >
                            削除
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="no-print" style={{ background: '#f0f7ff', border: '1px solid #bfdbfe', borderRadius: '6px', padding: '10px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '6px' }}>
                    <span style={{ fontSize: '12px', fontWeight: 'bold', color: '#1e3a8a' }}>
                      地代家賃の内訳を追加
                    </span>
                    {expenses.chidai > 0 && (
                      <button
                        type="button"
                        onClick={handlePrefillRentFromExpenses}
                        style={{
                          fontSize: '11px',
                          background: '#fff',
                          color: '#1d4ed8',
                          border: '1px solid #93c5fd',
                          borderRadius: '4px',
                          padding: '3px 8px',
                          cursor: 'pointer',
                        }}
                      >
                        費用帳の地代家賃額をセット（按分前 {rawRentAnnualTotal.toLocaleString()}円 / 経費 {expenses.chidai.toLocaleString()}円）
                      </button>
                    )}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: '8px', alignItems: 'end' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '11px', color: '#444' }}>賃借物件</label>
                      <input
                        type="text"
                        value={newRentProperty}
                        onChange={(e) => setNewRentProperty(e.target.value)}
                        placeholder="自宅兼事務所"
                        className="input-amount-inputbox editable-box"
                        style={{ width: '100%', textAlign: 'left', fontSize: '12px' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '11px', color: '#444' }}>支払先名 *</label>
                      <input
                        type="text"
                        value={newRentLandlord}
                        onChange={(e) => setNewRentLandlord(e.target.value)}
                        placeholder="大家氏名・管理会社"
                        className="input-amount-inputbox editable-box"
                        style={{ width: '100%', textAlign: 'left', fontSize: '12px' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '11px', color: '#444' }}>支払先住所</label>
                      <input
                        type="text"
                        value={newRentAddress}
                        onChange={(e) => setNewRentAddress(e.target.value)}
                        placeholder="東京都..."
                        className="input-amount-inputbox editable-box"
                        style={{ width: '100%', textAlign: 'left', fontSize: '12px' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '11px', color: '#444' }}>年間賃借料</label>
                      <input
                        type="number"
                        value={newRentAnnual}
                        onChange={(e) => setNewRentAnnual(e.target.value)}
                        placeholder="960000"
                        className="input-amount-inputbox editable-box"
                        style={{ width: '100%', fontSize: '12px' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '11px', color: '#444' }}>必要経費算入額</label>
                      <input
                        type="number"
                        value={newRentBusiness}
                        onChange={(e) => setNewRentBusiness(e.target.value)}
                        placeholder="480000"
                        className="input-amount-inputbox editable-box"
                        style={{ width: '100%', fontSize: '12px' }}
                      />
                    </div>
                    <button
                      type="button"
                      disabled={!newRentLandlord.trim()}
                      onClick={handleAddRentDetail}
                      style={{
                        background: !newRentLandlord.trim() ? '#93c5fd' : '#2563eb',
                        color: '#fff',
                        border: 'none',
                        borderRadius: '4px',
                        padding: '7px 12px',
                        fontSize: '12px',
                        fontWeight: 'bold',
                        cursor: !newRentLandlord.trim() ? 'not-allowed' : 'pointer',
                      }}
                    >
                      内訳に追加
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* 4. 損益計算書の入力 */}
            <h2 className="area-title" style={{ marginTop: '40px' }}>
              損益計算書の入力
            </h2>

            <div className="l-calculation">
              <div className="accordion-container">
                <p className="accordion-title">
                  <span>売上（収入）金額の合計</span>
                  <span className={amountClass}>{formatCurrency(totalSales)} 円</span>
                </p>
                <div className="c-low">
                  <div className="c-subject">
                    <span className="item-Serial">1</span>売上（収入）金額（雑収入を含む）
                  </div>
                  <div className="input-wrap">
                    <input
                      type="text"
                      className={amountClass}
                      value={formatCurrency(totalSales)}
                      {...copyProps(totalSales, '1 売上（収入）金額')}
                    />{' '}
                    円
                  </div>
                </div>
              </div>
            </div>

            <div className="l-calculation">
              <div className="accordion-container">
                <p className="accordion-title">
                  <span>売上原価の合計</span>
                  <span className={amountClass}>{formatCurrency(summary?.costOfSales)} 円</span>
                </p>
                <div className="c-low">
                  <div className="c-subject">
                    <span className="item-Serial">2</span>期首商品（製品）棚卸高
                  </div>
                  <div className="input-wrap">
                    <input
                      type="text"
                      className={amountClass}
                      value={formatCurrency(currentYearData?.openingBalances['商品'] || 0)}
                      {...copyProps(currentYearData?.openingBalances['商品'] || 0, '2 期首商品棚卸高')}
                    />{' '}
                    円
                  </div>
                </div>
                <div className="c-low">
                  <div className="c-subject">
                    <span className="item-Serial">3</span>仕入金額
                  </div>
                  <div className="input-wrap">
                    <input
                      type="text"
                      className={amountClass}
                      value={formatCurrency(calculatedPurchasesTotal)}
                      {...copyProps(calculatedPurchasesTotal, '3 仕入金額')}
                    />{' '}
                    円
                  </div>
                </div>
                <div className="c-low">
                  <div className="c-subject" style={{ paddingLeft: '34px' }}>
                    製品製造原価
                  </div>
                  <div className="input-wrap">
                    <input type="text" className={amountClass} value={formatCurrency(0)} {...copyProps(0)} /> 円
                  </div>
                </div>
                <div className="c-low">
                  <div className="c-subject">
                    <span className="item-Serial">4</span>小計（2 ＋ 3）
                  </div>
                  <div className="input-wrap">
                    <input
                      type="text"
                      className={amountClass}
                      value={formatCurrency((currentYearData?.openingBalances['商品'] || 0) + calculatedPurchasesTotal)}
                      {...copyProps((currentYearData?.openingBalances['商品'] || 0) + calculatedPurchasesTotal, '4 小計')}
                    />{' '}
                    円
                  </div>
                </div>
                <div className="c-low">
                  <div className="c-subject">
                    <span className="item-Serial">5</span>期末商品（製品）棚卸高
                  </div>
                  <div className="input-wrap">
                    <input
                      type="text"
                      className={amountClass}
                      value={formatCurrency(summary?.closingInventory || 0)}
                      {...copyProps(summary?.closingInventory || 0, '5 期末商品棚卸高')}
                    />{' '}
                    円
                  </div>
                </div>
                <div className="c-low">
                  <div className="c-subject">
                    <span className="item-Serial">6</span>差引原価（4 － 5）
                  </div>
                  <div className="input-wrap">
                    <input
                      type="text"
                      className={amountClass}
                      value={formatCurrency(summary?.costOfSales)}
                      {...copyProps(summary?.costOfSales, '6 差引原価')}
                    />{' '}
                    円
                  </div>
                </div>
                <div className="c-low" style={{ background: '#fcfaf2' }}>
                  <div className="c-subject">
                    <span className="item-Serial">7</span>差引金額（1 － 6）
                  </div>
                  <div className="input-wrap">
                    <input
                      type="text"
                      className={amountClass}
                      value={formatCurrency(totalSales - (summary?.costOfSales || 0))}
                      style={{ fontWeight: 'bold', background: 'transparent' }}
                      {...copyProps(totalSales - (summary?.costOfSales || 0), '7 差引金額')}
                    />{' '}
                    円
                  </div>
                </div>
              </div>
            </div>

            <div className="l-calculation">
              <div className="accordion-container">
                <p className="accordion-title">
                  <span>
                    経費の合計
                    <label
                      className="no-print"
                      style={{ marginLeft: '14px', fontSize: '12px', fontWeight: 'normal', cursor: 'pointer', color: '#444' }}
                    >
                      <input
                        type="checkbox"
                        checked={hideZeroExpenses}
                        onChange={(e) => setHideZeroExpenses(e.target.checked)}
                        style={{ marginRight: '4px', verticalAlign: 'middle' }}
                      />
                      金額がある科目だけ表示
                    </label>
                  </span>
                  <span className={amountClass}>{formatCurrency(expensesTotal)} 円</span>
                </p>
                {visibleExpenseRows.map((row) => (
                  <div className="c-low" key={row.serial}>
                    <div className="c-subject">
                      <span className="item-Serial">{row.serial}</span>
                      {row.name}
                    </div>
                    <div className="input-wrap">
                      <input
                        type="text"
                        className={amountClass}
                        value={formatCurrency(row.amount)}
                        {...copyProps(row.amount, `${row.serial} ${row.name}`)}
                      />{' '}
                      円
                    </div>
                  </div>
                ))}
                {visibleExpenseRows.length === 0 && (
                  <div className="c-low" style={{ color: '#666' }}>
                    金額が入力されている経費科目はありません。
                  </div>
                )}
                <div className="c-low">
                  <div className="c-subject">
                    <span className="item-Serial">32</span>経費合計
                  </div>
                  <div className="input-wrap">
                    <input
                      type="text"
                      className={amountClass}
                      value={formatCurrency(expensesTotal)}
                      {...copyProps(expensesTotal, '32 経費合計')}
                    />{' '}
                    円
                  </div>
                </div>
                <div className="c-low" style={{ background: '#fcfaf2' }}>
                  <div className="c-subject">
                    <span className="item-Serial">33</span>差引金額（7 － 32）
                  </div>
                  <div className="input-wrap">
                    <input
                      type="text"
                      className={amountClass}
                      value={formatCurrency(totalSales - (summary?.costOfSales || 0) - expensesTotal)}
                      style={{ fontWeight: 'bold', background: 'transparent' }}
                      {...copyProps(totalSales - (summary?.costOfSales || 0) - expensesTotal, '33 差引金額')}
                    />{' '}
                    円
                  </div>
                </div>
              </div>
            </div>

            <div className="l-calculation">
              <div className="accordion-container">
                <p className="accordion-title" style={{ borderBottom: 'none' }}>
                  <span>繰戻額等の合計</span>
                  <span>－ 円</span>
                </p>
              </div>
            </div>

            <div className="l-calculation">
              <div className="accordion-container">
                <p className="accordion-title" style={{ borderBottom: 'none' }}>
                  <span>専従者給与・繰入額等の合計</span>
                  <span>－ 円</span>
                </p>
              </div>
            </div>

            <div className="total fixed" style={{ padding: '15px 20px' }}>
              <div
                className="c-low boNo"
                style={{ border: 'none', padding: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <div className="c-subject__total" style={{ display: 'flex', flexDirection: 'column' }}>
                  <div style={{ display: 'flex', alignItems: 'center' }}>
                    <span
                      className="item-Serial"
                      style={{ background: '#197f4a', color: '#fff', borderColor: '#197f4a', fontWeight: 'normal' }}
                    >
                      43
                    </span>
                    <span style={{ color: '#197f4a', fontSize: '120%', fontWeight: 'bold' }}>
                      青色申告特別控除前の所得金額
                    </span>
                  </div>
                  <div style={{ fontSize: '11px', color: '#666', marginTop: '5px', paddingLeft: '34px' }}>
                    (売上金額の合計 － 売上原価の合計 － 経費の合計 ＋ 繰戻額等の合計 － 専従者給与・繰入額等の合計)
                  </div>
                </div>
                <span className="input-wrap_total">
                  <input
                    type="text"
                    value={formatCurrency(summary?.income)}
                    className={`text-align_right ${amountClass}`}
                    style={{
                      fontSize: '130%',
                      fontWeight: 'bold',
                      padding: '6px',
                      background: '#fff',
                      border: '1px solid #197f4a',
                      width: '160px',
                      color: '#197f4a',
                      textAlign: 'right',
                    }}
                    {...copyProps(summary?.income, '43 控除前所得')}
                  />{' '}
                  円
                </span>
              </div>
            </div>

            <div className="l-calculation" style={{ padding: '12px 16px' }}>
              <div style={{ fontWeight: 'bold', marginBottom: '8px' }}>青色申告特別控除後の所得金額（目安）</div>
              <div style={{ marginBottom: '8px' }}>
                <label htmlFor="blue-deduction">控除額の選択：</label>
                <select
                  id="blue-deduction"
                  value={deduction}
                  onChange={(e) => setDeduction(Number(e.target.value))}
                  className="blue-deduction-select"
                >
                  <option value={650000}>65万円</option>
                  <option value={550000}>55万円</option>
                  <option value={100000}>10万円</option>
                </select>
              </div>
              <div>
                控除前の所得金額：<span className={amountClass}>{formatCurrency(incomeBeforeDeduction)}</span> 円
              </div>
              <div>
                適用される控除額：<span className={amountClass}>{formatCurrency(appliedDeduction)}</span> 円（所得金額が上限）
              </div>
              <div style={{ fontWeight: 'bold', color: '#197f4a' }}>
                控除後の所得金額：<span className={amountClass}>{formatCurrency(incomeAfterDeduction)}</span> 円
              </div>
              {(summary?.totalWithholdingTax || 0) > 0 && (
                <div style={{ marginTop: '6px', color: '#1d4ed8', fontWeight: 'bold' }}>
                  （確定申告書 第一表・第二表用）源泉徴収税額 合計：
                  <span
                    className={amountClass}
                    onClick={() => copyAmount(summary?.totalWithholdingTax, '源泉徴収税額合計')}
                  >
                    {formatCurrency(summary?.totalWithholdingTax)}
                  </span>{' '}
                  円
                </div>
              )}
              <div style={{ fontSize: '11px', color: '#666', marginTop: '6px' }}>
                ※ 参考表示です。控除額の適用可否（65万円はe-Tax提出や電子帳簿保存、複式簿記などの要件があります）は個別の状況により異なります。適用の判断は国税庁の案内を確認するか、税務署・税理士にご相談ください。
              </div>
            </div>

            {/* 5. 貸借対照表（資産負債調）の入力 */}
            <h2 className="area-title" style={{ marginTop: '40px' }}>
              貸借対照表（資産負債調）の入力
            </h2>

            <div className="balance-sheet">
              {/* 資産の部 */}
              <div className="l-calculation">
                <div className="accordion-container">
                  <div className="accordion-title">
                    <span className="c-title__content">資産の部</span>
                    <div className="c-title__price">
                      <span className="c-title__content__befote">
                        期首{' '}
                        <span className="c-title__price-wrap">
                          <span className={amountClass}>{formatCurrency(bsAssetsTotal.start)}</span>{' '}
                          <span className="c-unit">円</span>
                        </span>
                      </span>
                      <span className="c-title__content__befote">
                        期末{' '}
                        <span className="c-title__price-wrap">
                          <span className={amountClass}>{formatCurrency(bsAssetsTotal.end)}</span>{' '}
                          <span className="c-unit">円</span>
                        </span>
                      </span>
                    </div>
                  </div>
                  <div className="accordion-content no-input">
                    <div className="p-input__price__title">
                      <div className="p-input__price__title__left">期首（円）</div>
                      <div className="p-input__price__title__right">期末（円）</div>
                    </div>
                    <ul className="p-input__price__ultag">
                      {bsAssets.map((item, index) => (
                        <li key={index}>
                          <div className="p-input__price__subtitle">{item.name}</div>
                          <div className="p-input__price__contentBox">
                            <div className="p-input__price__contentBox__left">
                              <span className="mobile-only-label">期首</span>
                              <span className="bs-input-row">
                                <input
                                  type="text"
                                  className={`input-amount-inputbox ${amountClass}`}
                                  value={formatCurrency(item.start)}
                                  {...copyProps(item.start, `${item.name}(期首)`)}
                                />
                                <span className="p-input__price--pricetag u-pc_only">円</span>
                              </span>
                            </div>
                            <div className="p-input__price__contentBox__right">
                              <span className="mobile-only-label">期末</span>
                              <span className="bs-input-row">
                                <input
                                  type="text"
                                  className={`input-amount-inputbox ${amountClass}`}
                                  value={formatCurrency(item.end)}
                                  {...copyProps(item.end, `${item.name}(期末)`)}
                                />
                                <span className="p-input__price--pricetag u-pc_only">円</span>
                              </span>
                            </div>
                          </div>
                        </li>
                      ))}
                      <li className="p-input__price__sum">
                        <div className="p-input__price__subtitle">合計</div>
                        <div className="p-input__price__contentBox">
                          <div className="p-input__price__contentBox__left">
                            <span className="mobile-only-label">期首</span>
                            <span className="bs-input-row">
                              <input
                                type="text"
                                className={`input-amount-inputbox ${amountClass}`}
                                value={formatCurrency(bsAssetsTotal.start)}
                                {...copyProps(bsAssetsTotal.start, '資産合計(期首)')}
                              />
                              <span className="p-input__price--pricetag u-pc_only">円</span>
                            </span>
                          </div>
                          <div className="p-input__price__contentBox__right">
                            <span className="mobile-only-label">期末</span>
                            <span className="bs-input-row">
                              <input
                                type="text"
                                className={`input-amount-inputbox ${amountClass}`}
                                value={formatCurrency(bsAssetsTotal.end)}
                                {...copyProps(bsAssetsTotal.end, '資産合計(期末)')}
                              />
                              <span className="p-input__price--pricetag u-pc_only">円</span>
                            </span>
                          </div>
                        </div>
                      </li>
                    </ul>
                  </div>
                </div>
              </div>

              {/* 負債・資本の部 */}
              <div className="l-calculation">
                <div className="accordion-container">
                  <div className="accordion-title">
                    <span className="c-title__content">負債・資本の部</span>
                    <div className="c-title__price">
                      <span className="c-title__content__befote">
                        期首{' '}
                        <span className="c-title__price-wrap">
                          <span className={amountClass}>{formatCurrency(bsLiabilitiesTotal.start)}</span>{' '}
                          <span className="c-unit">円</span>
                        </span>
                      </span>
                      <span className="c-title__content__befote">
                        期末{' '}
                        <span className="c-title__price-wrap">
                          <span style={{ color: '#197f4a' }} className={amountClass}>
                            {formatCurrency(bsLiabilitiesTotal.end)}
                          </span>{' '}
                          <span className="c-unit">円</span>
                        </span>
                      </span>
                    </div>
                  </div>
                  <div className="accordion-content no-input">
                    <div className="p-input__price__title">
                      <div className="p-input__price__title__left">期首（円）</div>
                      <div className="p-input__price__title__right">期末（円）</div>
                    </div>
                    <ul className="p-input__price__ultag">
                      {bsLiabilities.map((item, index) => (
                        <li key={index}>
                          <div className="p-input__price__subtitle">{item.name}</div>
                          <div className="p-input__price__contentBox">
                            <div className="p-input__price__contentBox__left">
                              <span className="mobile-only-label">期首</span>
                              <span className="bs-input-row">
                                <input
                                  type="text"
                                  className={`input-amount-inputbox ${amountClass}`}
                                  value={formatCurrency(item.start)}
                                  {...copyProps(item.start, `${item.name}(期首)`)}
                                />
                                <span className="p-input__price--pricetag u-pc_only">円</span>
                              </span>
                            </div>
                            <div className="p-input__price__contentBox__right">
                              <span className="mobile-only-label">期末</span>
                              <span className="bs-input-row">
                                <input
                                  type="text"
                                  className={`input-amount-inputbox ${amountClass}`}
                                  value={formatCurrency(item.end)}
                                  {...copyProps(item.end, `${item.name}(期末)`)}
                                />
                                <span className="p-input__price--pricetag u-pc_only">円</span>
                              </span>
                            </div>
                          </div>
                        </li>
                      ))}
                      <li>
                        <div className="p-input__price__subtitle">青色申告特別控除前の所得金額</div>
                        <div className="p-input__price__contentBox">
                          <div className="p-input__price__contentBox__left" style={{ visibility: 'hidden' }}>
                            <span className="mobile-only-label">期首</span>
                            <span className="bs-input-row">
                              <input type="text" className="input-amount-inputbox" readOnly value="－" />
                            </span>
                          </div>
                          <div className="p-input__price__contentBox__right">
                            <span className="mobile-only-label">期末</span>
                            <span className="bs-input-row">
                              <input
                                type="text"
                                className={`input-amount-inputbox ${amountClass}`}
                                style={{ color: '#197f4a', fontWeight: 'bold' }}
                                value={formatCurrency(summary?.income)}
                                {...copyProps(summary?.income, '所得金額')}
                              />
                              <span className="p-input__price--pricetag u-pc_only">円</span>
                            </span>
                          </div>
                        </div>
                      </li>
                      <li className="p-input__price__sum">
                        <div className="p-input__price__subtitle">合計</div>
                        <div className="p-input__price__contentBox">
                          <div className="p-input__price__contentBox__left">
                            <span className="mobile-only-label">期首</span>
                            <span className="bs-input-row">
                              <input
                                type="text"
                                className={`input-amount-inputbox ${amountClass}`}
                                value={formatCurrency(bsLiabilitiesTotal.start)}
                                {...copyProps(bsLiabilitiesTotal.start, '負債資本合計(期首)')}
                              />
                              <span className="p-input__price--pricetag u-pc_only">円</span>
                            </span>
                          </div>
                          <div className="p-input__price__contentBox__right">
                            <span className="mobile-only-label">期末</span>
                            <span className="bs-input-row">
                              <input
                                type="text"
                                className={`input-amount-inputbox ${amountClass}`}
                                value={formatCurrency(bsLiabilitiesTotal.end)}
                                {...copyProps(bsLiabilitiesTotal.end, '負債資本合計(期末)')}
                              />
                              <span className="p-input__price--pricetag u-pc_only">円</span>
                            </span>
                          </div>
                        </div>
                      </li>
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
