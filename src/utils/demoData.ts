import type { AppData, Expense, Sale, YearData } from '../types';
import { DEFAULT_EXPENSE_COLUMNS } from './accounts';

/** URLに ?demo=1 が付いているときだけデモモードにする */
export const isDemoMode = (): boolean => {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('demo') === '1';
};

const pad = (n: number) => String(n).padStart(2, '0');

const makeYear = (year: number, scale: number): YearData => {
  const sales: Sale[] = [];
  const expenses: Expense[] = [];

  for (let month = 1; month <= 12; month++) {
    const amount = Math.round((90000 + month * 7000) * scale);
    sales.push({
      id: `demo-sale-${year}-${month}`,
      salesDate: `${year}-${pad(month)}-25`,
      amount,
      depositDate: month === 12 ? '' : `${year}-${pad(month + 1)}-10`,
      client: month % 2 === 0 ? 'サンプル商事' : 'デモ制作会社',
      memo: '業務委託報酬（サンプル）',
      withholdingTax: Math.round(amount * 0.1021),
    });

    expenses.push(
      {
        id: `demo-exp-rent-${year}-${month}`,
        month,
        colLabel: '家賃',
        category: '地代家賃',
        amount: 80000,
        isApportioned: true,
        apportionRate: 50,
      },
      {
        id: `demo-exp-home-${year}-${month}`,
        month,
        colLabel: '自宅按分経費',
        category: '雑費',
        amount: 12000,
        isApportioned: true,
        apportionRate: 50,
        details: [
          {
            id: `demo-detail-home-${year}-${month}`,
            date: `${year}-${pad(month)}-15`,
            amount: 12000,
            memo: '電気・通信費（サンプル）',
          },
        ],
      },
      {
        id: `demo-exp-biz-${year}-${month}`,
        month,
        colLabel: '事業経費まとめ',
        category: '雑費',
        amount: 6500,
        isApportioned: false,
        apportionRate: 100,
        details: [
          {
            id: `demo-detail-biz-${year}-${month}`,
            date: `${year}-${pad(month)}-08`,
            amount: 6500,
            memo: 'ソフト利用料・交通費（サンプル）',
          },
        ],
      },
    );
  }

  return {
    apportionRate: 0.5,
    apportionType: 'area',
    apportionTotal: 40,
    apportionBusiness: 20,
    openingBalances: { 売掛金: 80000, 商品: 0, 元入金: 80000 },
    sales,
    expenses,
    purchases: [],
    inventory: [],
    expenseColumns: DEFAULT_EXPENSE_COLUMNS.map((c) => ({ ...c })),
    accountMode: 'minimal',
    miscIncome: 5000,
    householdConsumption: 0,
    rentDetails: [
      {
        id: `demo-rent-${year}`,
        propertyType: '自宅兼事務所',
        landlordName: 'サンプル不動産',
        landlordAddress: '東京都（サンプル）',
        annualRent: 960000,
        businessExpense: 480000,
      },
    ],
    clientInfo: {
      サンプル商事: { address: '東京都（サンプル）' },
      デモ制作会社: { address: '大阪府（サンプル）' },
    },
  };
};

/**
 * ログインなしで画面を確認するためのサンプルデータ。
 * 実データとは別物で、Driveへは保存されない。
 */
export const createDemoAppData = (): AppData => {
  const thisYear = new Date().getFullYear();
  return {
    version: 'demo',
    userId: 'demo',
    years: {
      [String(thisYear - 1)]: makeYear(thisYear - 1, 0.8),
      [String(thisYear)]: makeYear(thisYear, 1),
    },
    logs: [],
    preferences: { showInventoryTabs: false },
  };
};
