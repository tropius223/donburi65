import type { OpeningBalances, YearData } from '../types/index.ts';
import { calculateApportionedExpense, calculateSummary } from './accounting.ts';
import {
  aggregateExpensesByCategory,
  resolveExpenseCategory,
  resolveExpenseColumns,
} from './accounts.ts';

export interface JournalEntry {
  id: string;
  date: string;
  debitAccount: string;
  debitAmount: number;
  creditAccount: string;
  creditAmount: number;
  memo: string;
}

export interface LedgerEntry {
  date: string;
  opponent: string;
  debit: number;
  credit: number;
  balance: number;
  memo: string;
}

export interface MonthlySummaryRow {
  month: number;
  sales: number;
  expenses: number;
  purchases: number;
  profit: number;
}

export interface PreFilingCheckItem {
  id: string;
  level: 'ok' | 'warn' | 'error';
  title: string;
  detail: string;
}

const CREDIT_PLUS_ACCOUNTS = new Set([
  '支払手形',
  '買掛金',
  '借入金',
  '未払金',
  '前受金',
  '預り金',
  '貸倒引当金',
  '事業主借',
  '元入金',
  '青色申告特別控除前の所得金額',
  '売上高',
  '雑収入',
  '家事消費等',
]);

const isDebitPlus = (account: string): boolean => !CREDIT_PLUS_ACCOUNTS.has(account);

const getEndOfMonth = (year: string, month: number): string => {
  const d = new Date(parseInt(year, 10), month, 0);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * 前年データから翌年度の期首残高を計算する
 */
export const calculateCarryOverBalances = (
  prevData: YearData,
  prevYearStr: string
): OpeningBalances => {
  const prevBal = prevData.openingBalances || { 現金: 0, 売掛金: 0, 商品: 0, 元入金: 0 };
  const prevSales = prevData.sales || [];
  const prevPurchases = prevData.purchases || [];
  const prevExpenses = prevData.expenses || [];
  const prevInventory = prevData.inventory || [];
  const prevRec = prevData.previousReceivables || [];

  const totalSales = prevSales.reduce((sum, sale) => sum + (sale.amount || 0), 0);
  const miscIncome = prevData.miscIncome || 0;
  const householdConsumption = prevData.householdConsumption || 0;
  const totalPurchases = prevPurchases.reduce((sum, p) => sum + (p.amount || 0), 0);
  const totalExpenses = prevExpenses.reduce((sum, exp) => {
    return (
      sum +
      calculateApportionedExpense(
        exp.amount || 0,
        exp.isApportioned,
        prevData.apportionRate || 1,
        exp.apportionRate
      )
    );
  }, 0);
  const closingInventory = prevInventory.reduce((sum, item) => sum + (item.totalAmount || 0), 0);

  const costOfSales = (prevBal['商品'] || 0) + totalPurchases - closingInventory;
  const income = totalSales + miscIncome + householdConsumption - costOfSales - totalExpenses;

  const uncollectedSales = prevSales
    .filter((s) => !s.depositDate || s.depositDate > `${prevYearStr}-12-31`)
    .reduce((sum, s) => sum + (s.amount || 0), 0);
  const collectedSales = prevSales
    .filter((s) => s.depositDate && s.depositDate <= `${prevYearStr}-12-31`)
    .reduce((sum, s) => sum + (s.amount || 0), 0);
  const prevRecTotal = prevRec.reduce((sum, r) => sum + (r.amount || 0), 0);

  const closingAccountsReceivable = (prevBal['売掛金'] || 0) - prevRecTotal + uncollectedSales;

  const jigyoDr = collectedSales + prevRecTotal + miscIncome + householdConsumption;
  const jigyoCr = totalPurchases + totalExpenses;
  const jigyoBalance = jigyoDr - jigyoCr;
  const closingJigyoKashi = jigyoBalance > 0 ? jigyoBalance : 0;
  const closingJigyoKari = jigyoBalance < 0 ? Math.abs(jigyoBalance) : 0;

  const openingMotouire =
    (prevBal['元入金'] || 0) +
    (prevBal['青色申告特別控除前の所得金額'] || 0) +
    (prevBal['事業主借'] || 0) -
    (prevBal['事業主貸'] || 0);
  const nextMotouire = openingMotouire + income + closingJigyoKari - closingJigyoKashi;

  return {
    ...prevBal,
    売掛金: closingAccountsReceivable,
    商品: closingInventory,
    元入金: nextMotouire,
    青色申告特別控除前の所得金額: 0,
    事業主貸: 0,
    事業主借: 0,
  };
};

/**
 * 新年度の初期YearDataを生成する。
 * 前年データがある場合は期首残高に加え、費用列・按分率・科目モード・取引先詳細・地代家賃契約先も引き継ぐ。
 */
export const createNewYearData = (prevYearData?: YearData, prevYearStr?: string): YearData => {
  if (!prevYearData || !prevYearStr) {
    return {
      apportionRate: 1,
      openingBalances: { 現金: 0, 売掛金: 0, 商品: 0, 元入金: 0 },
      sales: [],
      expenses: [],
      purchases: [],
      inventory: [],
    };
  }

  const openingBalances = calculateCarryOverBalances(prevYearData, prevYearStr);
  const inheritedColumns = resolveExpenseColumns(prevYearData).map((col) => ({ ...col }));
  const inheritedClientInfo = prevYearData.clientInfo
    ? Object.fromEntries(
        Object.entries(prevYearData.clientInfo).map(([k, v]) => [k, { ...v }])
      )
    : undefined;
  const inheritedSupplierInfo = prevYearData.supplierInfo
    ? Object.fromEntries(
        Object.entries(prevYearData.supplierInfo).map(([k, v]) => [k, { ...v }])
      )
    : undefined;
  const inheritedRentDetails = prevYearData.rentDetails
    ? prevYearData.rentDetails.map((r) => ({
        ...r,
        id: crypto.randomUUID(),
        annualRent: 0,
        businessExpense: 0,
      }))
    : undefined;

  return {
    apportionRate: prevYearData.apportionRate ?? 1,
    openingBalances,
    sales: [],
    expenses: [],
    purchases: [],
    inventory: [],
    expenseColumns: inheritedColumns,
    accountMode: prevYearData.accountMode,
    clientInfo: inheritedClientInfo,
    supplierInfo: inheritedSupplierInfo,
    rentDetails: inheritedRentDetails,
  };
};

/**
 * 年度データから仕訳帳と総勘定元帳を生成する
 */
export const generateJournalAndLedger = (
  currentYearData: YearData,
  currentYear: string,
  prevYearData?: YearData
): { entries: JournalEntry[]; ledgerMap: Map<string, LedgerEntry[]> } => {
  const resolvedColumns = resolveExpenseColumns(currentYearData);
  const journal: JournalEntry[] = [];

  currentYearData.sales.forEach((sale) => {
    const memoSuffix = sale.memo ? `（${sale.memo}）` : '';
    journal.push({
      id: `sale-${sale.id}-1`,
      date: sale.salesDate,
      debitAccount: '売掛金',
      debitAmount: sale.amount,
      creditAccount: '売上高',
      creditAmount: sale.amount,
      memo: `${sale.client || '売上'}${memoSuffix}`,
    });
    if (sale.depositDate && sale.depositDate <= `${currentYear}-12-31`) {
      journal.push({
        id: `sale-${sale.id}-2`,
        date: sale.depositDate,
        debitAccount: '事業主貸',
        debitAmount: sale.amount,
        creditAccount: '売掛金',
        creditAmount: sale.amount,
        memo: `${sale.client || '売上'} 入金${sale.withholdingTax ? `（源泉税 ${sale.withholdingTax.toLocaleString()}円含）` : ''}`,
      });
    }
  });

  if (prevYearData && prevYearData.sales) {
    prevYearData.sales.forEach((sale) => {
      if (
        sale.depositDate &&
        sale.depositDate >= `${currentYear}-01-01` &&
        sale.depositDate <= `${currentYear}-12-31`
      ) {
        journal.push({
          id: `prev-sale-${sale.id}`,
          date: sale.depositDate,
          debitAccount: '事業主貸',
          debitAmount: sale.amount,
          creditAccount: '売掛金',
          creditAmount: sale.amount,
          memo: `${sale.client || '前年売上'} 入金 (自動連携)`,
        });
      }
    });
  }

  const prevReceivables = currentYearData.previousReceivables || [];
  prevReceivables.forEach((r) => {
    journal.push({
      id: `prev-rec-${r.id}`,
      date: r.date,
      debitAccount: '事業主貸',
      debitAmount: r.amount,
      creditAccount: '売掛金',
      creditAmount: r.amount,
      memo: '前年売掛金回収',
    });
  });

  currentYearData.purchases.forEach((p) => {
    journal.push({
      id: `purchase-${p.id}`,
      date: p.date,
      debitAccount: '仕入高',
      debitAmount: p.amount,
      creditAccount: '事業主貸',
      creditAmount: p.amount,
      memo: p.supplier || '仕入',
    });
  });

  currentYearData.expenses.forEach((e) => {
    const resolvedCategory = resolveExpenseCategory(e, resolvedColumns);
    if (e.details && e.details.length > 0) {
      e.details.forEach((detail) => {
        const apportioned = calculateApportionedExpense(
          detail.amount,
          e.isApportioned,
          currentYearData.apportionRate,
          e.apportionRate
        );
        if (apportioned > 0) {
          const baseLabel = e.colLabel || resolvedCategory;
          const memoText = detail.memo ? `${baseLabel}：${detail.memo}` : baseLabel;
          journal.push({
            id: `expense-${e.id}-${detail.id}`,
            date: detail.date,
            debitAccount: resolvedCategory,
            debitAmount: apportioned,
            creditAccount: '事業主貸',
            creditAmount: apportioned,
            memo: memoText,
          });
        }
      });
    } else {
      const apportioned = calculateApportionedExpense(
        e.amount,
        e.isApportioned,
        currentYearData.apportionRate,
        e.apportionRate
      );
      if (apportioned > 0) {
        journal.push({
          id: `expense-${e.id}`,
          date: getEndOfMonth(currentYear, e.month),
          debitAccount: resolvedCategory,
          debitAmount: apportioned,
          creditAccount: '事業主貸',
          creditAmount: apportioned,
          memo: e.colLabel || resolvedCategory,
        });
      }
    }
  });

  const endOfYear = `${currentYear}-12-31`;

  if ((currentYearData.miscIncome || 0) > 0) {
    journal.push({
      id: 'adj-misc-income',
      date: endOfYear,
      debitAccount: '事業主貸',
      debitAmount: currentYearData.miscIncome!,
      creditAccount: '雑収入',
      creditAmount: currentYearData.miscIncome!,
      memo: '雑収入計上',
    });
  }

  if ((currentYearData.householdConsumption || 0) > 0) {
    journal.push({
      id: 'adj-household-consumption',
      date: endOfYear,
      debitAccount: '事業主貸',
      debitAmount: currentYearData.householdConsumption!,
      creditAccount: '家事消費等',
      creditAmount: currentYearData.householdConsumption!,
      memo: '家事消費等計上',
    });
  }

  const openingInventory = currentYearData.openingBalances['商品'] || 0;
  const closingInventory = currentYearData.inventory.reduce(
    (sum, item) => sum + item.totalAmount,
    0
  );

  if (openingInventory > 0) {
    journal.push({
      id: 'adj-inv-open',
      date: endOfYear,
      debitAccount: '売上原価',
      debitAmount: openingInventory,
      creditAccount: '商品',
      creditAmount: openingInventory,
      memo: '期首商品振替',
    });
  }

  const totalPurchases = currentYearData.purchases.reduce((sum, p) => sum + p.amount, 0);
  if (totalPurchases > 0) {
    journal.push({
      id: 'adj-pur',
      date: endOfYear,
      debitAccount: '売上原価',
      debitAmount: totalPurchases,
      creditAccount: '仕入高',
      creditAmount: totalPurchases,
      memo: '当期仕入高振替',
    });
  }

  if (closingInventory > 0) {
    journal.push({
      id: 'adj-inv-close',
      date: endOfYear,
      debitAccount: '商品',
      debitAmount: closingInventory,
      creditAccount: '売上原価',
      creditAmount: closingInventory,
      memo: '期末商品振替',
    });
  }

  let jigyoDr = 0;
  let jigyoCr = 0;
  journal.forEach((entry) => {
    if (entry.debitAccount === '事業主貸') jigyoDr += entry.debitAmount;
    if (entry.creditAccount === '事業主貸') jigyoCr += entry.creditAmount;
  });
  const jigyoBalance = jigyoDr - jigyoCr;
  if (jigyoBalance < 0) {
    const absBal = Math.abs(jigyoBalance);
    journal.push({
      id: 'adj-jigyo',
      date: endOfYear,
      debitAccount: '事業主貸',
      debitAmount: absBal,
      creditAccount: '事業主借',
      creditAmount: absBal,
      memo: '事業主勘定振替（マイナス調整）',
    });
  }

  journal.sort((a, b) => a.date.localeCompare(b.date));

  const accounts = new Set<string>();
  Object.keys(currentYearData.openingBalances).forEach((k) => accounts.add(k));
  journal.forEach((e) => {
    accounts.add(e.debitAccount);
    accounts.add(e.creditAccount);
  });

  const ledgerMap = new Map<string, LedgerEntry[]>();
  for (const account of Array.from(accounts)) {
    const ledgerEntries: LedgerEntry[] = [];
    let balance = currentYearData.openingBalances[account] || 0;

    if (balance !== 0) {
      ledgerEntries.push({
        date: `${currentYear}-01-01`,
        opponent: '前期繰越',
        debit: isDebitPlus(account) && balance > 0 ? balance : 0,
        credit: !isDebitPlus(account) && balance > 0 ? balance : 0,
        balance,
        memo: '開始残高',
      });
    }

    journal.forEach((e) => {
      if (e.debitAccount === account) {
        balance += isDebitPlus(account) ? e.debitAmount : -e.debitAmount;
        ledgerEntries.push({
          date: e.date,
          opponent: e.creditAccount,
          debit: e.debitAmount,
          credit: 0,
          balance,
          memo: e.memo,
        });
      }
      if (e.creditAccount === account) {
        balance += isDebitPlus(account) ? -e.creditAmount : e.creditAmount;
        ledgerEntries.push({
          date: e.date,
          opponent: e.debitAccount,
          debit: 0,
          credit: e.creditAmount,
          balance,
          memo: e.memo,
        });
      }
    });

    if (ledgerEntries.length > 0) {
      ledgerMap.set(account, ledgerEntries);
    }
  }

  return { entries: journal, ledgerMap };
};

/**
 * 月別の売上・経費・仕入・収支を集計する
 */
export const calculateMonthlySummary = (yearData: YearData): MonthlySummaryRow[] => {
  const rows: MonthlySummaryRow[] = Array.from({ length: 12 }, (_, idx) => ({
    month: idx + 1,
    sales: 0,
    expenses: 0,
    purchases: 0,
    profit: 0,
  }));

  yearData.sales.forEach((s) => {
    const m = parseInt((s.salesDate || '').split('-')[1] || '', 10);
    if (m >= 1 && m <= 12) {
      rows[m - 1].sales += s.amount || 0;
    }
  });

  yearData.purchases.forEach((p) => {
    const m = parseInt((p.date || '').split('-')[1] || '', 10);
    if (m >= 1 && m <= 12) {
      rows[m - 1].purchases += p.amount || 0;
    }
  });

  yearData.expenses.forEach((e) => {
    if (e.month >= 1 && e.month <= 12) {
      rows[e.month - 1].expenses += calculateApportionedExpense(
        e.amount,
        e.isApportioned,
        yearData.apportionRate,
        e.apportionRate
      );
    }
  });

  rows.forEach((r) => {
    r.profit = r.sales - r.purchases - r.expenses;
  });

  return rows;
};


/**
 * 会社に知られやすい／税務調査で説明を求められやすいラインへの接近アラート。
 * 一般的な制度情報の提示であり、個別の税務判断ではない。
 */
export const runThresholdAlerts = (yearData: YearData, currentYear: string): PreFilingCheckItem[] => {
  const alerts: PreFilingCheckItem[] = [];
  const summary = calculateSummary(yearData);
  const byCategory = aggregateExpensesByCategory(yearData);
  const yen = (n: number) => `${Math.round(n).toLocaleString()}円`;

  // 1. 給与以外の所得20万円ライン（所得税の申告要否・住民税で会社に知られるきっかけ）
  if (summary.income > 200000) {
    alerts.push({
      id: 'line-income-200k',
      level: 'warn',
      title: `所得が20万円を超えています（現在 ${yen(summary.income)}）`,
      detail:
        '給与所得者でも、給与以外の所得が20万円を超えると所得税の確定申告が必要です。申告時は住民税の徴収方法（普通徴収＝自分で納付）の選択欄を確認してください。選択しないと副業分の住民税が給与天引きに上乗せされ、勤務先に知られるきっかけになります。あわせて勤務先の就業規則（副業の可否・申請要否）も確認してください。',
    });
  } else if (summary.income >= 160000) {
    alerts.push({
      id: 'line-income-200k',
      level: 'warn',
      title: `所得が20万円ラインに近づいています（現在 ${yen(summary.income)}）`,
      detail:
        '給与以外の所得が20万円を超えると、給与所得者でも所得税の確定申告が必要になります。20万円以下でも住民税の申告は別途必要で、申告時に住民税を普通徴収（自分で納付）にしないと、副業分の住民税が給与天引きに上乗せされて勤務先に知られるきっかけになります。',
    });
  }

  // 2. 収入300万円ライン（事業所得か雑所得かの判定で帳簿保存が重要になる目安）
  if (summary.totalRevenue > 3000000) {
    alerts.push({
      id: 'line-revenue-3m',
      level: 'warn',
      title: `収入が300万円を超えています（現在 ${yen(summary.totalRevenue)}）`,
      detail:
        '事業所得か業務に係る雑所得かの判定では、帳簿書類の保存があるかが大きな分かれ目になります。売上帳・経費帳に加え、請求書・領収書・契約書・入金明細などの保存を整えてください。',
    });
  } else if (summary.totalRevenue >= 2400000) {
    alerts.push({
      id: 'line-revenue-3m',
      level: 'warn',
      title: `収入が300万円ラインに近づいています（現在 ${yen(summary.totalRevenue)}）`,
      detail:
        '収入300万円は、事業所得か雑所得かの判定や書類保存の要否で目安になる金額です。請求書・領収書・契約書・入金明細などの保存を早めに整えてください。',
    });
  }

  // 3. 課税売上1,000万円ライン（消費税の課税事業者）
  if (summary.totalRevenue > 10000000) {
    alerts.push({
      id: 'line-revenue-10m',
      level: 'warn',
      title: `収入が1,000万円を超えています（現在 ${yen(summary.totalRevenue)}）`,
      detail: `基準期間（前々年）の課税売上高が1,000万円を超えると、翌々年（${parseInt(currentYear, 10) + 2}年分）から消費税の課税事業者になり、消費税の申告・納税が必要になります。特定期間（前年1〜6月）の判定もあるため、早めに税務署または税理士へ確認してください。`,
    });
  } else if (summary.totalRevenue >= 8000000) {
    alerts.push({
      id: 'line-revenue-10m',
      level: 'warn',
      title: `収入が1,000万円ラインに近づいています（現在 ${yen(summary.totalRevenue)}）`,
      detail:
        '課税売上高が1,000万円を超えると、翌々年から消費税の課税事業者になります。価格設定やインボイス登録の要否を含め、早めに確認してください。',
    });
  }

  // 4. 経費率・赤字（税務調査で事業関連性・営利性の説明を求められやすい）
  if (summary.totalRevenue > 0) {
    const expenseRatio = (summary.totalExpenses + summary.costOfSales) / summary.totalRevenue;
    if (summary.income < 0) {
      alerts.push({
        id: 'line-loss',
        level: 'warn',
        title: `所得が赤字です（現在 ${yen(summary.income)}）`,
        detail:
          '赤字が続くと、事業としての営利性が問われ、事業所得ではなく雑所得と判定される材料になります（雑所得の赤字は給与所得と損益通算できません）。経費の事業関連性を説明できる領収書・メモを整えてください。',
      });
    } else if (expenseRatio >= 0.8) {
      alerts.push({
        id: 'line-expense-ratio',
        level: 'warn',
        title: `経費率が${Math.round(expenseRatio * 100)}%と高めです`,
        detail:
          '収入に対して経費の割合が高いと、税務調査で経費の事業関連性の説明を求められやすくなります。領収書の保存と、日別メモへの用途の記録を徹底してください。',
      });
    }
  }

  // 5. 雑費の割合
  const miscTotal = byCategory['雑費'] || 0;
  if (summary.totalExpenses > 0 && miscTotal / summary.totalExpenses >= 0.5) {
    alerts.push({
      id: 'line-misc-ratio',
      level: 'warn',
      title: `雑費が経費の${Math.round((miscTotal / summary.totalExpenses) * 100)}%を占めています`,
      detail:
        '雑費の割合が大きいと、税務調査で内訳の説明を求められやすくなります。列の名称や日別メモで内訳を残し、金額の大きいものは詳細科目への振り分けも検討してください。',
    });
  }

  // 6. 家事按分率が高い列
  const highApportionCols = resolveExpenseColumns(yearData).filter(
    (col) => col.apportionRate !== undefined && col.apportionRate >= 90 && col.apportionRate < 100
  );
  const fullApportionRentCols = resolveExpenseColumns(yearData).filter(
    (col) => col.category === '地代家賃' && (col.apportionRate ?? 100) >= 100
  );
  if (highApportionCols.length > 0) {
    alerts.push({
      id: 'line-apportion-rate',
      level: 'warn',
      title: `家事按分率が90%以上の列があります（${highApportionCols.map((c) => `${c.label} ${c.apportionRate}%`).join('、')}）`,
      detail:
        '自宅兼事務所などの按分率が高いと、税務調査で根拠（面積・使用時間など）の説明を求められやすくなります。按分の根拠を記録しておいてください。',
    });
  }
  if (fullApportionRentCols.length > 0 && (byCategory['地代家賃'] || 0) > 0) {
    alerts.push({
      id: 'line-rent-full',
      level: 'warn',
      title: '地代家賃が按分なし（100%）で計上されています',
      detail:
        '自宅を事務所として使う場合、家賃の全額を経費にすると私的利用分まで含んでいるとみなされやすくなります。事業使用割合で家事按分し、根拠（面積・使用時間など）を記録してください。事業専用の物件であれば、その旨をメモに残してください。',
    });
  }

  // 7. 接待交際費の割合
  const entertainmentTotal = byCategory['接待交際費'] || 0;
  if (summary.totalRevenue > 0 && entertainmentTotal / summary.totalRevenue >= 0.1) {
    alerts.push({
      id: 'line-entertainment-ratio',
      level: 'warn',
      title: `接待交際費が収入の${Math.round((entertainmentTotal / summary.totalRevenue) * 100)}%と高めです`,
      detail:
        '接待交際費は税務調査で相手先・目的の説明を求められやすい科目です。日別メモに相手先と目的を記録してください。',
    });
  }

  return alerts;
};

/**
 * 確定申告前の不備・整合性セルフチェックを実行する
 */
export const runPreFilingChecks = (
  yearData: YearData,
  currentYear: string,
  prevYearData?: YearData,
  bsAssetsEnd?: number,
  bsLiabilitiesEnd?: number
): PreFilingCheckItem[] => {
  const checks: PreFilingCheckItem[] = [];
  const summary = calculateSummary(yearData);
  const byCategory = aggregateExpensesByCategory(yearData);

  // 1. 貸借一致チェック
  if (bsAssetsEnd !== undefined && bsLiabilitiesEnd !== undefined) {
    if (bsAssetsEnd === bsLiabilitiesEnd) {
      checks.push({
        id: 'bs-balance',
        level: 'ok',
        title: '貸借対照表のバランス一致',
        detail: `資産合計（${bsAssetsEnd.toLocaleString()}円）と負債・資本合計（${bsLiabilitiesEnd.toLocaleString()}円）が一致しています。`,
      });
    } else {
      checks.push({
        id: 'bs-balance',
        level: 'error',
        title: '貸借対照表に差額があります',
        detail: `資産合計（${bsAssetsEnd.toLocaleString()}円）と負債・資本合計（${bsLiabilitiesEnd.toLocaleString()}円）の差額は ${Math.abs(bsAssetsEnd - bsLiabilitiesEnd).toLocaleString()}円 です。開始仕訳の期首残高を確認してください。`,
      });
    }
  }

  // 2. 地代家賃の内訳チェック
  const rentTotal = byCategory['地代家賃'] || 0;
  const rentDetails = yearData.rentDetails || [];
  if (rentTotal > 0) {
    const detailsExpenseSum = rentDetails.reduce((s, r) => s + (r.businessExpense || 0), 0);
    if (rentDetails.length === 0) {
      checks.push({
        id: 'rent-details',
        level: 'warn',
        title: '「地代家賃の内訳」が未入力です',
        detail: `地代家賃が ${rentTotal.toLocaleString()}円 計上されています。e-Tax青色申告決算書では支払先・住所・必要経費算入額の内訳入力が必要です。`,
      });
    } else if (detailsExpenseSum !== rentTotal) {
      checks.push({
        id: 'rent-details',
        level: 'warn',
        title: '地代家賃の内訳合計と経費計上額に差があります',
        detail: `経費計上額: ${rentTotal.toLocaleString()}円 ／ 内訳の必要経費算入額合計: ${detailsExpenseSum.toLocaleString()}円（差額 ${Math.abs(rentTotal - detailsExpenseSum).toLocaleString()}円）`,
      });
    } else {
      checks.push({
        id: 'rent-details',
        level: 'ok',
        title: '地代家賃の内訳が一致しています',
        detail: `${rentDetails.length}件の内訳合計（${detailsExpenseSum.toLocaleString()}円）が損益計算書の地代家賃と一致しています。`,
      });
    }
  }

  // 3. 前年の未回収売掛金チェック
  if (prevYearData?.sales) {
    const prevYearStr = String(parseInt(currentYear, 10) - 1);
    const prevUncollected = prevYearData.sales
      .filter((s) => !s.depositDate || s.depositDate > `${prevYearStr}-12-31`)
      .filter((s) => !s.depositDate)
      .reduce((sum, s) => sum + (s.amount || 0), 0);
    if (prevUncollected > 0) {
      checks.push({
        id: 'prev-uncollected',
        level: 'warn',
        title: `前年（${prevYearStr}年）に入金日未入力の売上があります`,
        detail: `計 ${prevUncollected.toLocaleString()}円 の入金日が空欄です。本年に入金済みであれば、年度を${prevYearStr}年に切り替えて入金日を入力してください。`,
      });
    }
  }

  // 4. 当期の未回収売掛金チェック
  const currentUncollected = yearData.sales
    .filter((s) => !s.depositDate || s.depositDate > `${currentYear}-12-31`)
    .reduce((sum, s) => sum + (s.amount || 0), 0);
  if (currentUncollected > 0) {
    checks.push({
      id: 'current-uncollected',
      level: 'ok',
      title: `期末売掛金（未回収・翌年入金）: ${currentUncollected.toLocaleString()}円`,
      detail: '入金日が空欄または翌年以降の売上は、自動的に期末売掛金として貸借対照表へ計上されています。入金済みのものがあれば売上帳で入金日を入力してください。',
    });
  }

  // 5. 源泉徴収税額の確認
  if (summary.totalWithholdingTax > 0) {
    checks.push({
      id: 'withholding-tax',
      level: 'ok',
      title: `源泉徴収税額の合計: ${summary.totalWithholdingTax.toLocaleString()}円`,
      detail: '確定申告書（第一表・第二表）の「源泉徴収税額」欄にこの金額を転記すると、納め過ぎた所得税の還付を受けられます。',
    });
  }

  // 6. ライン接近アラート（会社バレ・税務調査）
  checks.push(...runThresholdAlerts(yearData, currentYear));

  return checks;
};
