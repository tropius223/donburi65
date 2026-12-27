import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Expense, ExpenseColumn, YearData } from '../src/types/index.ts';
import { calculateSummary } from '../src/utils/accounting.ts';
import {
  ALL_ACCOUNT_CATEGORIES,
  DEFAULT_AGGREGATED_CATEGORY,
  DEFAULT_EXPENSE_COLUMNS,
  DETAILED_ACCOUNT_CATEGORIES,
  LEGACY_DEFAULT_EXPENSE_COLUMNS,
  MINIMAL_ACCOUNT_CATEGORIES,
  TAX_DISTINGUISHED_CATEGORIES,
  aggregateExpensesByCategory,
  consolidateDetailedCategories,
  generateUniqueColumnLabel,
  hasDetailedCategoriesInUse,
  resolveExpenseCategory,
  resolveExpenseColumns,
} from '../src/utils/accounts.ts';

const makeYearData = (overrides: Partial<YearData> = {}): YearData => ({
  apportionRate: 0.5,
  openingBalances: { 売掛金: 0, 商品: 0, 元入金: 0 },
  sales: [],
  expenses: [],
  purchases: [],
  inventory: [],
  ...overrides,
});

describe('accounts catalog', () => {
  it('partitions all 18 blue return categories into minimal (7) and detailed (11) without overlap', () => {
    assert.equal(ALL_ACCOUNT_CATEGORIES.length, 18);
    assert.equal(MINIMAL_ACCOUNT_CATEGORIES.length, 7);
    assert.equal(TAX_DISTINGUISHED_CATEGORIES.length, 6);
    assert.equal(DETAILED_ACCOUNT_CATEGORIES.length, 11);

    const combined = new Set([...MINIMAL_ACCOUNT_CATEGORIES, ...DETAILED_ACCOUNT_CATEGORIES]);
    assert.equal(combined.size, 18);
    for (const cat of ALL_ACCOUNT_CATEGORIES) {
      assert.ok(combined.has(cat), `missing category: ${cat}`);
    }
    assert.ok(MINIMAL_ACCOUNT_CATEGORIES.includes(DEFAULT_AGGREGATED_CATEGORY));
  });

  it('uses only minimal categories in default columns for new years', () => {
    assert.equal(DEFAULT_EXPENSE_COLUMNS.length, 4);
    for (const col of DEFAULT_EXPENSE_COLUMNS) {
      assert.ok(
        MINIMAL_ACCOUNT_CATEGORIES.includes(col.category),
        `default column "${col.label}" uses non-minimal category "${col.category}"`
      );
    }
  });
});

describe('resolveExpenseColumns (backwards compatibility)', () => {
  it('returns minimal default columns for brand new empty year', () => {
    const cols = resolveExpenseColumns(makeYearData());
    assert.deepEqual(cols, DEFAULT_EXPENSE_COLUMNS);
  });

  it('preserves saved expenseColumns verbatim even with detailed categories', () => {
    const saved: ExpenseColumn[] = [
      { label: '家賃', category: '地代家賃', isApportioned: true, apportionRate: 40 },
      { label: 'SaaS', category: '通信費', isApportioned: false, apportionRate: 100 },
    ];
    const cols = resolveExpenseColumns(makeYearData({ expenseColumns: saved }));
    assert.deepEqual(cols, saved);
  });

  it('restores legacy default columns + unknown colLabels when expenseColumns is undefined but expenses exist', () => {
    const legacyExpenses: Expense[] = [
      {
        id: '1',
        month: 1,
        colLabel: '光熱費',
        category: '水道光熱費',
        amount: 10000,
        isApportioned: true,
        apportionRate: 50,
      },
      {
        id: '2',
        month: 2,
        colLabel: 'Adobe',
        category: '通信費',
        amount: 7780,
        isApportioned: false,
        apportionRate: 100,
      },
      {
        id: '3',
        month: 3,
        colLabel: '電車代',
        category: '旅費交通費',
        amount: 2400,
        isApportioned: false,
        apportionRate: 100,
      },
    ];
    const cols = resolveExpenseColumns(makeYearData({ expenses: legacyExpenses }));
    assert.equal(cols.length, LEGACY_DEFAULT_EXPENSE_COLUMNS.length + 1);
    assert.ok(cols.some((c) => c.label === '光熱費' && c.category === '水道光熱費'));
    assert.ok(cols.some((c) => c.label === 'Adobe' && c.category === '通信費'));
    assert.ok(cols.some((c) => c.label === '電車代' && c.category === '旅費交通費'));
  });
});

describe('resolveExpenseCategory & aggregateExpensesByCategory', () => {
  it('resolves standard, legacy label-in-category, and unset placeholder categories without dropping or double counting', () => {
    const columns: ExpenseColumn[] = [
      { label: '家賃', category: '地代家賃', isApportioned: true, apportionRate: 50 },
      { label: '事業経費まとめ', category: '雑費', isApportioned: false, apportionRate: 100 },
      { label: '未設定列', category: '勘定科目', isApportioned: false, apportionRate: 100 },
    ];

    assert.equal(resolveExpenseCategory({ category: '通信費', colLabel: 'Adobe' }, columns), '通信費');
    assert.equal(resolveExpenseCategory({ category: '家賃', colLabel: '家賃' }, columns), '地代家賃');
    assert.equal(resolveExpenseCategory({ category: '勘定科目', colLabel: '未設定列' }, columns), '雑費');

    const yearData = makeYearData({
      expenseColumns: columns,
      expenses: [
        { id: 'e1', month: 1, colLabel: '家賃', category: '家賃', amount: 100000, isApportioned: true, apportionRate: 50 },
        { id: 'e2', month: 1, colLabel: '事業経費まとめ', category: '雑費', amount: 12000, isApportioned: false, apportionRate: 100 },
        { id: 'e3', month: 2, colLabel: '未設定列', category: '勘定科目', amount: 3000, isApportioned: false, apportionRate: 100 },
      ],
    });

    const totals = aggregateExpensesByCategory(yearData);
    assert.equal(totals['地代家賃'], 50000);
    assert.equal(totals['雑費'], 15000);

    const sumOfCategories = Object.values(totals).reduce((a, b) => a + b, 0);
    const summary = calculateSummary(yearData);
    assert.equal(sumOfCategories, summary.totalExpenses);
  });
});

describe('consolidateDetailedCategories (non-destructive opt-in)', () => {
  it('consolidates only detailed categories into 雑費 while keeping tax-distinguished categories, labels, rates, and details', () => {
    const columns: ExpenseColumn[] = [
      { label: '家賃', category: '地代家賃', isApportioned: true, apportionRate: 50 },
      { label: '交際費', category: '接待交際費', isApportioned: false, apportionRate: 100 },
      { label: '外注さん', category: '外注工賃', isApportioned: false, apportionRate: 100 },
      { label: '光熱費', category: '水道光熱費', isApportioned: true, apportionRate: 30 },
      { label: 'Adobe', category: '通信費', isApportioned: false, apportionRate: 100 },
      { label: 'PC周辺機器', category: '消耗品費', isApportioned: false, apportionRate: 100 },
    ];
    const expenses: Expense[] = [
      { id: '1', month: 1, colLabel: '家賃', category: '地代家賃', amount: 80000, isApportioned: true, apportionRate: 50 },
      { id: '2', month: 1, colLabel: '交際費', category: '接待交際費', amount: 5000, isApportioned: false, apportionRate: 100 },
      { id: '3', month: 1, colLabel: '外注さん', category: '外注工賃', amount: 30000, isApportioned: false, apportionRate: 100 },
      {
        id: '4',
        month: 1,
        colLabel: '光熱費',
        category: '水道光熱費',
        amount: 10000,
        isApportioned: true,
        apportionRate: 30,
        details: [{ id: 'd1', date: '2026-01-25', amount: 10000 }],
      },
      { id: '5', month: 1, colLabel: 'Adobe', category: '通信費', amount: 7780, isApportioned: false, apportionRate: 100 },
      { id: '6', month: 2, colLabel: 'PC周辺機器', category: '消耗品費', amount: 15000, isApportioned: false, apportionRate: 100 },
    ];

    assert.equal(hasDetailedCategoriesInUse(columns, expenses), true);

    const beforeTotal = calculateSummary(makeYearData({ expenseColumns: columns, expenses })).totalExpenses;
    const result = consolidateDetailedCategories(columns, expenses);

    assert.equal(result.changedColumnsCount, 3);
    assert.equal(hasDetailedCategoriesInUse(result.columns, result.expenses), false);

    // Tax-distinguished categories unchanged
    assert.equal(result.columns[0].category, '地代家賃');
    assert.equal(result.columns[1].category, '接待交際費');
    assert.equal(result.columns[2].category, '外注工賃');

    // Detailed categories consolidated into 雑費 while keeping label & apportionRate & details
    assert.equal(result.columns[3].label, '光熱費');
    assert.equal(result.columns[3].category, '雑費');
    assert.equal(result.columns[3].apportionRate, 30);
    assert.equal(result.columns[4].label, 'Adobe');
    assert.equal(result.columns[4].category, '雑費');
    assert.equal(result.columns[5].label, 'PC周辺機器');
    assert.equal(result.columns[5].category, '雑費');
    assert.deepEqual(result.expenses[3].details, [{ id: 'd1', date: '2026-01-25', amount: 10000 }]);

    // Total expenses identical before and after consolidation
    const afterYear = makeYearData({ expenseColumns: result.columns, expenses: result.expenses });
    const afterTotal = calculateSummary(afterYear).totalExpenses;
    assert.equal(afterTotal, beforeTotal);

    const afterByCat = aggregateExpensesByCategory(afterYear);
    assert.equal(afterByCat['地代家賃'], 40000);
    assert.equal(afterByCat['接待交際費'], 5000);
    assert.equal(afterByCat['外注工賃'], 30000);
    assert.equal(afterByCat['雑費'], 3000 + 7780 + 15000);
    assert.equal(afterByCat['水道光熱費'], 0);
    assert.equal(afterByCat['通信費'], 0);
    assert.equal(afterByCat['消耗品費'], 0);
  });
});

describe('generateUniqueColumnLabel', () => {
  it('generates non-colliding labels when adding columns', () => {
    assert.equal(generateUniqueColumnLabel([]), 'その他経費');
    assert.equal(generateUniqueColumnLabel([{ label: 'その他経費' }]), 'その他経費2');
    assert.equal(
      generateUniqueColumnLabel([{ label: 'その他経費' }, { label: 'その他経費2' }]),
      'その他経費3'
    );
  });
});
