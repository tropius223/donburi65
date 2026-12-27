import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { YearData } from '../src/types/index.ts';
import { calculateSummary } from '../src/utils/accounting.ts';
import {
  calculateCarryOverBalances,
  calculateMonthlySummary,
  createNewYearData,
  generateJournalAndLedger,
  runPreFilingChecks,
} from '../src/utils/bookkeeping.ts';
import { evaluateAmountExpression, hasFormulaOperator } from '../src/utils/formula.ts';
import {
  buildExpensesCsvRows,
  buildJournalCsvRows,
  buildLedgerCsvRows,
  buildSalesCsvRows,
  detectCsvColumns,
  parseAmountCell,
  parseCsvText,
  parseDateToIso,
} from '../src/utils/csv.ts';
import { validateAppDataBackup } from '../src/utils/backup.ts';

const makeYearData = (overrides: Partial<YearData> = {}): YearData => ({
  apportionRate: 0.5,
  openingBalances: { 現金: 0, 売掛金: 0, 商品: 0, 元入金: 0 },
  sales: [],
  expenses: [],
  purchases: [],
  inventory: [],
  ...overrides,
});

describe('formula parser (evaluateAmountExpression)', () => {
  it('evaluates basic integers, commas, and full-width digits', () => {
    assert.equal(evaluateAmountExpression(''), 0);
    assert.equal(evaluateAmountExpression('12,345'), 12345);
    assert.equal(evaluateAmountExpression('１２，０００円'), 12000);
    assert.equal(evaluateAmountExpression('[80,000]'), 80000);
  });

  it('evaluates arithmetic expressions with operator precedence and parentheses', () => {
    assert.equal(evaluateAmountExpression('1200+3500'), 4700);
    assert.equal(evaluateAmountExpression('1000+500*3'), 2500);
    assert.equal(evaluateAmountExpression('(1000+500)*3'), 4500);
    assert.equal(evaluateAmountExpression('10000/3'), 3333);
    assert.equal(evaluateAmountExpression('１５００＋８００×２'), 3100);
    assert.equal(evaluateAmountExpression('12000÷4'), 3000);
    assert.equal(evaluateAmountExpression('5000-1200'), 3800);
    assert.equal(hasFormulaOperator('1200+300'), true);
    assert.equal(hasFormulaOperator('12,000'), false);
  });

  it('rejects invalid expressions and division by zero safely', () => {
    assert.equal(evaluateAmountExpression('100/0'), null);
    assert.equal(evaluateAmountExpression('100+'), null);
    assert.equal(evaluateAmountExpression('abc'), null);
    assert.equal(evaluateAmountExpression('100-500'), 0); // clamped to non-negative
  });
});

describe('bookkeeping (summary, journal, ledger, carry-over, pre-filing checks)', () => {
  it('keeps backwards compatibility with legacy YearData without optional fields', () => {
    const legacy = makeYearData({
      sales: [{ id: 's1', salesDate: '2026-03-10', depositDate: '2026-03-31', client: 'A社', amount: 100000 }],
      expenses: [
        { id: 'e1', month: 3, colLabel: '家賃', category: '地代家賃', amount: 80000, isApportioned: true, apportionRate: 50 },
      ],
    });
    const summary = calculateSummary(legacy);
    assert.equal(summary.totalSales, 100000);
    assert.equal(summary.miscIncome, 0);
    assert.equal(summary.householdConsumption, 0);
    assert.equal(summary.totalRevenue, 100000);
    assert.equal(summary.totalWithholdingTax, 0);
    assert.equal(summary.totalExpenses, 40000);
    assert.equal(summary.income, 60000);
  });

  it('includes miscIncome, householdConsumption, withholdingTax, and detail memos in journal & summary', () => {
    const yearData = makeYearData({
      sales: [
        {
          id: 's1',
          salesDate: '2026-02-20',
          depositDate: '2026-03-20',
          client: 'デザイン案件A',
          amount: 100000,
          memo: 'LP制作',
          withholdingTax: 10210,
        },
      ],
      expenses: [
        {
          id: 'e1',
          month: 2,
          colLabel: '事業経費まとめ',
          category: '雑費',
          amount: 5500,
          isApportioned: false,
          apportionRate: 100,
          details: [
            { id: 'd1', date: '2026-02-10', amount: 3000, memo: '技術書籍' },
            { id: 'd2', date: '2026-02-15', amount: 2500, memo: 'サーバー代' },
          ],
        },
      ],
      miscIncome: 10000,
      householdConsumption: 2000,
    });

    const summary = calculateSummary(yearData);
    assert.equal(summary.totalRevenue, 112000);
    assert.equal(summary.totalWithholdingTax, 10210);
    assert.equal(summary.income, 112000 - 5500);

    const { entries, ledgerMap } = generateJournalAndLedger(yearData, '2026');
    assert.ok(entries.some((e) => e.memo === '事業経費まとめ：技術書籍' && e.debitAmount === 3000));
    assert.ok(entries.some((e) => e.memo === '事業経費まとめ：サーバー代' && e.debitAmount === 2500));
    assert.ok(entries.some((e) => e.creditAccount === '雑収入' && e.creditAmount === 10000));
    assert.ok(entries.some((e) => e.creditAccount === '家事消費等' && e.creditAmount === 2000));
    assert.ok(ledgerMap.has('雑費'));
    assert.ok(ledgerMap.has('事業主貸'));

    // Verify B/S balance: 事業主貸 closing = 100000 + 10000 + 2000 - 5500 = 106500 = income
    const jigyoEntries = ledgerMap.get('事業主貸')!;
    const closingJigyo = jigyoEntries[jigyoEntries.length - 1].balance;
    assert.equal(closingJigyo, summary.income);
  });

  it('carries over balances, expense columns, clientInfo, and rentDetails cleanly to next year', () => {
    const prev = makeYearData({
      sales: [
        { id: 's1', salesDate: '2025-12-20', depositDate: '', client: 'B社', amount: 50000 },
        { id: 's2', salesDate: '2025-11-10', depositDate: '2025-11-30', client: 'A社', amount: 100000 },
      ],
      expenses: [
        { id: 'e1', month: 11, colLabel: '家賃', category: '地代家賃', amount: 80000, isApportioned: true, apportionRate: 30 },
      ],
      expenseColumns: [
        { label: '家賃', category: '地代家賃', isApportioned: true, apportionRate: 30, apportionBasis: '面積 9㎡ / 30㎡' },
        { label: 'SaaS', category: '雑費', isApportioned: false, apportionRate: 100 },
      ],
      accountMode: 'full',
      clientInfo: { 'A社': { registrationNumber: 'T1234567890123', address: '東京都渋谷区' } },
      rentDetails: [
        {
          id: 'r1',
          propertyType: '自宅兼事務所',
          landlordName: '大家太郎',
          landlordAddress: '東京都新宿区',
          annualRent: 960000,
          businessExpense: 288000,
        },
      ],
    });

    const carried = calculateCarryOverBalances(prev, '2025');
    assert.equal(carried['売掛金'], 50000);
    assert.equal(carried['元入金'], 50000); // assets(AR 50000) == capital(50000)

    const nextYear = createNewYearData(prev, '2025');
    assert.equal(nextYear.expenseColumns?.length, 2);
    assert.equal(nextYear.expenseColumns?.[0].apportionBasis, '面積 9㎡ / 30㎡');
    assert.equal(nextYear.accountMode, 'full');
    assert.equal(nextYear.clientInfo?.['A社']?.address, '東京都渋谷区');
    assert.equal(nextYear.rentDetails?.length, 1);
    assert.equal(nextYear.rentDetails?.[0].landlordName, '大家太郎');
    assert.equal(nextYear.rentDetails?.[0].annualRent, 0); // amounts reset for new year
  });

  it('computes monthly summary and pre-filing checks accurately', () => {
    const yearData = makeYearData({
      sales: [
        { id: 's1', salesDate: '2026-01-15', depositDate: '2026-01-31', client: 'A社', amount: 200000, withholdingTax: 20420 },
      ],
      expenses: [
        { id: 'e1', month: 1, colLabel: '家賃', category: '地代家賃', amount: 100000, isApportioned: true, apportionRate: 50 },
      ],
    });

    const monthly = calculateMonthlySummary(yearData);
    assert.equal(monthly[0].sales, 200000);
    assert.equal(monthly[0].expenses, 50000);
    assert.equal(monthly[0].profit, 150000);

    const checks = runPreFilingChecks(yearData, '2026', undefined, 150000, 150000);
    assert.ok(checks.some((c) => c.id === 'bs-balance' && c.level === 'ok'));
    assert.ok(checks.some((c) => c.id === 'rent-details' && c.level === 'warn'));
    assert.ok(checks.some((c) => c.id === 'withholding-tax' && c.level === 'ok'));
  });
});

describe('CSV parsing, column detection, and export helpers', () => {
  it('parses quoted CSV and tab-separated TSV text cleanly', () => {
    const csv = '利用日,利用店名,利用金額\r\n2026/1/5,"Amazon, Co.","3,280"\r\n2026/02/10,スターバックス,650';
    const rows = parseCsvText(csv);
    assert.equal(rows.length, 3);
    assert.deepEqual(rows[1], ['2026/1/5', 'Amazon, Co.', '3,280']);

    const detected = detectCsvColumns(rows);
    assert.equal(detected.hasHeader, true);
    assert.equal(detected.dateCol, 0);
    assert.equal(detected.memoCol, 1);
    assert.equal(detected.amountCol, 2);

    const tsv = '2026-03-01\tクラウドワークス\t55000\n2026-03-15\tランサーズ\t32000';
    const tsvRows = parseCsvText(tsv);
    assert.equal(tsvRows.length, 2);
    assert.equal(tsvRows[0][2], '55000');
  });

  it('normalizes Japanese date formats and amounts', () => {
    assert.equal(parseDateToIso('2026/1/5'), '2026-01-05');
    assert.equal(parseDateToIso('2026年12月3日'), '2026-12-03');
    assert.equal(parseDateToIso('20260409'), '2026-04-09');
    assert.equal(parseDateToIso('3/8', '2026'), '2026-03-08');
    assert.equal(parseAmountCell('¥12,500'), 12500);
    assert.equal(parseAmountCell('-3,000円'), -3000);
  });

  it('builds CSV rows for journal, ledger, sales, and expenses', () => {
    const yearData = makeYearData({
      sales: [{ id: 's1', salesDate: '2026-01-10', depositDate: '2026-01-31', client: 'A社', amount: 100000, memo: '案件1', withholdingTax: 10210 }],
      expenses: [
        {
          id: 'e1',
          month: 1,
          colLabel: '事業経費まとめ',
          category: '雑費',
          amount: 5000,
          isApportioned: false,
          apportionRate: 100,
          details: [{ id: 'd1', date: '2026-01-12', amount: 5000, memo: '名刺印刷' }],
        },
      ],
    });
    const { entries, ledgerMap } = generateJournalAndLedger(yearData, '2026');
    assert.equal(buildJournalCsvRows(entries).length, entries.length + 1);
    assert.ok(buildLedgerCsvRows(ledgerMap).length > 2);
    assert.equal(buildSalesCsvRows(yearData.sales).length, 2);
    assert.equal(buildExpensesCsvRows(yearData, '2026').length, 2);
  });
});

describe('backup validation', () => {
  it('accepts valid AppData JSON and rejects corrupted structures', () => {
    const valid = {
      version: '1.4',
      userId: 'test@example.com',
      years: {
        '2026': makeYearData(),
      },
    };
    const res = validateAppDataBackup(valid);
    assert.equal(res.ok, true);

    assert.equal(validateAppDataBackup(null).ok, false);
    assert.equal(validateAppDataBackup({ version: '1.4', years: {} }).ok, false);
    assert.equal(validateAppDataBackup({ version: '1.4', years: { bad: makeYearData() } }).ok, false);
    assert.equal(validateAppDataBackup({ version: '1.4', years: { '2026': { sales: 'not-array' } } }).ok, false);
  });
});
