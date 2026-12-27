import type { Expense, ExpenseColumn, YearData } from '../types/index.ts';
import { calculateApportionedExpense } from './accounting.ts';

export type AccountCategoryGroup = 'aggregated' | 'core_tax' | 'detailed';

export interface AccountCategoryMeta {
  /** 青色申告決算書（一般用）・e-Tax準拠の正式勘定科目名（保存値・互換キー） */
  value: string;
  /** シンプル科目モードでの表示名 */
  minimalLabel: string;
  /** 科目区分 */
  group: AccountCategoryGroup;
  /** 用途の短い説明 */
  description: string;
}

/** 税務上区別が不要な一般経費の集約先（e-Tax項目31に対応） */
export const DEFAULT_AGGREGATED_CATEGORY = '雑費';

/**
 * 個人事業主（青色申告決算書・一般用）の最小勘定科目（7科目）
 * - 税務計算・申告の内訳記載や確認で区別が必要な6科目（地代家賃・接待交際費・給料賃金・外注工賃・減価償却費・租税公課）
 * - それ以外の一般経費（ソフト利用料・通信費・水道光熱費・消耗品・旅費交通費・支払手数料等）をまとめる「雑費」
 * ※法人の「役員報酬」は個人事業主の青色申告決算書には存在しないため、労務費は「給料賃金」「外注工賃」で管理する。
 */
export const MINIMAL_ACCOUNT_CATEGORY_META: readonly AccountCategoryMeta[] = [
  {
    value: '雑費',
    minimalLabel: '雑費（その他経費まとめ）',
    group: 'aggregated',
    description: 'ソフト利用料・通信費・光熱費・消耗品・交通費・支払手数料などをまとめて計上',
  },
  {
    value: '地代家賃',
    minimalLabel: '地代家賃',
    group: 'core_tax',
    description: '事務所・自宅兼事務所の家賃（決算書「地代家賃の内訳」に記載）',
  },
  {
    value: '接待交際費',
    minimalLabel: '接待交際費',
    group: 'core_tax',
    description: '取引先との飲食・贈答など（税務上、事業関連性の確認対象）',
  },
  {
    value: '給料賃金',
    minimalLabel: '給料賃金（給与・労務費）',
    group: 'core_tax',
    description: '従業員への給与（決算書「給料賃金の内訳」・源泉徴収に連動）',
  },
  {
    value: '外注工賃',
    minimalLabel: '外注工賃（外注・業務委託）',
    group: 'core_tax',
    description: '外部への業務委託費（源泉徴収・支払調書の確認に連動）',
  },
  {
    value: '減価償却費',
    minimalLabel: '減価償却費',
    group: 'core_tax',
    description: '固定資産の減価償却費（決算書「減価償却費の計算」に連動）',
  },
  {
    value: '租税公課',
    minimalLabel: '租税公課',
    group: 'core_tax',
    description: '個人事業税・印紙税など（経費不算入の所得税・住民税等と区別）',
  },
] as const;

/** 詳細分類したい場合・既存データ互換用の11科目 */
export const DETAILED_ACCOUNT_CATEGORY_META: readonly AccountCategoryMeta[] = [
  { value: '水道光熱費', minimalLabel: '水道光熱費', group: 'detailed', description: '電気・ガス・水道代' },
  { value: '通信費', minimalLabel: '通信費', group: 'detailed', description: 'インターネット・電話・クラウド/ソフト利用料等' },
  { value: '消耗品費', minimalLabel: '消耗品費', group: 'detailed', description: '10万円未満のPC・文具・事務用品等' },
  { value: '旅費交通費', minimalLabel: '旅費交通費', group: 'detailed', description: '電車・バス・出張旅費等' },
  { value: '荷造運賃', minimalLabel: '荷造運賃', group: 'detailed', description: '送料・梱包資材等' },
  { value: '広告宣伝費', minimalLabel: '広告宣伝費', group: 'detailed', description: 'Web広告・名刺・宣伝費等' },
  { value: '損害保険料', minimalLabel: '損害保険料', group: 'detailed', description: '事業用の火災・賠償責任保険料等' },
  { value: '修繕費', minimalLabel: '修繕費', group: 'detailed', description: '機材・事務所の修理費等' },
  { value: '福利厚生費', minimalLabel: '福利厚生費', group: 'detailed', description: '従業員の福利厚生費等' },
  { value: '利子割引料', minimalLabel: '利子割引料', group: 'detailed', description: '事業用借入金の支払利息等' },
  { value: '貸倒金', minimalLabel: '貸倒金', group: 'detailed', description: '回収不能となった売掛金等' },
] as const;

/** e-Tax（青色申告決算書・一般用）項目8〜24・31に対応する全18科目 */
export const ALL_ACCOUNT_CATEGORIES: readonly string[] = [
  '租税公課',
  '荷造運賃',
  '水道光熱費',
  '旅費交通費',
  '通信費',
  '広告宣伝費',
  '接待交際費',
  '損害保険料',
  '修繕費',
  '消耗品費',
  '減価償却費',
  '福利厚生費',
  '給料賃金',
  '外注工賃',
  '利子割引料',
  '地代家賃',
  '貸倒金',
  '雑費',
] as const;

export const MINIMAL_ACCOUNT_CATEGORIES: readonly string[] = MINIMAL_ACCOUNT_CATEGORY_META.map((m) => m.value);
export const DETAILED_ACCOUNT_CATEGORIES: readonly string[] = DETAILED_ACCOUNT_CATEGORY_META.map((m) => m.value);
export const TAX_DISTINGUISHED_CATEGORIES: readonly string[] = MINIMAL_ACCOUNT_CATEGORY_META
  .filter((m) => m.group === 'core_tax')
  .map((m) => m.value);

const ALL_CATEGORY_SET = new Set<string>(ALL_ACCOUNT_CATEGORIES);
const MINIMAL_CATEGORY_SET = new Set<string>(MINIMAL_ACCOUNT_CATEGORIES);
const DETAILED_CATEGORY_SET = new Set<string>(DETAILED_ACCOUNT_CATEGORIES);
const META_BY_VALUE = new Map<string, AccountCategoryMeta>(
  [...MINIMAL_ACCOUNT_CATEGORY_META, ...DETAILED_ACCOUNT_CATEGORY_META].map((m) => [m.value, m])
);

/** 新規年度向けの最小構成デフォルト列（科目を絞って迷わず入力できる構成） */
export const DEFAULT_EXPENSE_COLUMNS: ExpenseColumn[] = [
  { label: '家賃', category: '地代家賃', isApportioned: true, apportionRate: 50 },
  { label: '自宅按分経費', category: '雑費', isApportioned: true, apportionRate: 50 },
  { label: '事業経費まとめ', category: '雑費', isApportioned: false, apportionRate: 100 },
  { label: '交際費', category: '接待交際費', isApportioned: false, apportionRate: 100 },
];

/** 既存データ互換用：旧バージョンのデフォルト列（expenseColumns未保存かつ費用データありの場合に復元） */
export const LEGACY_DEFAULT_EXPENSE_COLUMNS: ExpenseColumn[] = [
  { label: '家賃', category: '地代家賃', isApportioned: true, apportionRate: 50 },
  { label: '光熱費', category: '水道光熱費', isApportioned: true, apportionRate: 50 },
  { label: 'インターネット料金', category: '通信費', isApportioned: false, apportionRate: 100 },
  { label: 'Adobe', category: '通信費', isApportioned: false, apportionRate: 100 },
  { label: '10万未満PC購入', category: '消耗品費', isApportioned: false, apportionRate: 100 },
];

export const isStandardAccountCategory = (category: string): boolean => ALL_CATEGORY_SET.has(category);
export const isMinimalAccountCategory = (category: string): boolean => MINIMAL_CATEGORY_SET.has(category);
export const isDetailedAccountCategory = (category: string): boolean => DETAILED_CATEGORY_SET.has(category);

export const getAccountDisplayLabel = (category: string, minimalMode: boolean): string => {
  const meta = META_BY_VALUE.get(category);
  if (!meta) return category;
  return minimalMode ? meta.minimalLabel : meta.value;
};

/**
 * 既存データとの互換性を保ちながら費用列を解決する。
 * - expenseColumns が保存されていればそのまま使用
 * - 未保存かつ既存 expenses がある場合は、旧デフォルト列＋データ内の未知 colLabel を復元（データ消失・非表示を防止）
 * - 新規年度（expenses も空）の場合は最小構成の DEFAULT_EXPENSE_COLUMNS を使用
 */
export const resolveExpenseColumns = (
  yearData?: Pick<YearData, 'expenseColumns' | 'expenses'> | null
): ExpenseColumn[] => {
  if (yearData?.expenseColumns) {
    return yearData.expenseColumns;
  }

  const existingExpenses = yearData?.expenses ?? [];
  if (existingExpenses.length === 0) {
    return DEFAULT_EXPENSE_COLUMNS.map((c) => ({ ...c }));
  }

  const columns: ExpenseColumn[] = LEGACY_DEFAULT_EXPENSE_COLUMNS.map((c) => ({ ...c }));
  const knownLabels = new Set(columns.map((c) => c.label));

  for (const exp of existingExpenses) {
    const label = exp.colLabel || exp.category;
    if (!label || knownLabels.has(label)) continue;
    knownLabels.add(label);
    const category = isStandardAccountCategory(exp.category)
      ? exp.category
      : DEFAULT_AGGREGATED_CATEGORY;
    columns.push({
      label,
      category,
      isApportioned: Boolean(exp.isApportioned),
      apportionRate: exp.apportionRate ?? (exp.isApportioned ? 50 : 100),
    });
  }

  return columns;
};

/**
 * 1件の費用レコードを標準勘定科目（全18科目のいずれか）へ一意に解決する。
 * 既存の壊れたデータ（categoryに列名や未選択プレースホルダー「勘定科目」が入った状態）も
 * 欠落や二重計上なく安全に集計できるようにする。
 */
export const resolveExpenseCategory = (
  expense: Pick<Expense, 'category' | 'colLabel'>,
  columns: ReadonlyArray<Pick<ExpenseColumn, 'label' | 'category'>>
): string => {
  if (isStandardAccountCategory(expense.category)) {
    return expense.category;
  }

  // 旧データ互換：category欄に列名が保存されている場合や、colLabelから列定義を逆引きできる場合
  const matchedCol = columns.find(
    (col) =>
      (expense.colLabel && col.label === expense.colLabel) ||
      (expense.category && col.label === expense.category)
  );
  if (matchedCol && isStandardAccountCategory(matchedCol.category)) {
    return matchedCol.category;
  }

  return DEFAULT_AGGREGATED_CATEGORY;
};

/**
 * 年度データの費用を標準18科目ごとに按分後金額で集計する。
 * 全科目の合計は必ず calculateSummary(yearData).totalExpenses と一致する。
 */
export const aggregateExpensesByCategory = (yearData: YearData): Record<string, number> => {
  const totals: Record<string, number> = {};
  for (const cat of ALL_ACCOUNT_CATEGORIES) {
    totals[cat] = 0;
  }

  const columns = resolveExpenseColumns(yearData);
  for (const exp of yearData.expenses) {
    const category = resolveExpenseCategory(exp, columns);
    const apportioned = calculateApportionedExpense(
      exp.amount,
      exp.isApportioned,
      yearData.apportionRate,
      exp.apportionRate
    );
    totals[category] = (totals[category] || 0) + apportioned;
  }

  return totals;
};

/** 詳細科目（税務上区別が必須ではない11科目）が使用されているか判定 */
export const hasDetailedCategoriesInUse = (
  columns: ReadonlyArray<Pick<ExpenseColumn, 'category'>>,
  expenses: ReadonlyArray<Pick<Expense, 'category'>>
): boolean => {
  return (
    columns.some((col) => isDetailedAccountCategory(col.category)) ||
    expenses.some((exp) => isDetailedAccountCategory(exp.category))
  );
};

/**
 * オプトインの非破壊集約ヘルパー：
 * 列名・按分率・金額・日別明細は一切変更せず、詳細11科目だけを「雑費」へ集約する。
 * 税務上区別が必要な6科目（地代家賃・接待交際費・給料賃金・外注工賃・減価償却費・租税公課）は維持する。
 */
export const consolidateDetailedCategories = (
  columns: readonly ExpenseColumn[],
  expenses: readonly Expense[]
): { columns: ExpenseColumn[]; expenses: Expense[]; changedColumnsCount: number } => {
  let changedColumnsCount = 0;

  const nextColumns = columns.map((col) => {
    if (isDetailedAccountCategory(col.category)) {
      changedColumnsCount += 1;
      return { ...col, category: DEFAULT_AGGREGATED_CATEGORY };
    }
    return { ...col };
  });

  const nextExpenses = expenses.map((exp) => {
    if (isDetailedAccountCategory(exp.category)) {
      return { ...exp, category: DEFAULT_AGGREGATED_CATEGORY };
    }
    return { ...exp };
  });

  return {
    columns: nextColumns,
    expenses: nextExpenses,
    changedColumnsCount,
  };
};

/** 列追加時に既存の列名と重複しないデフォルト名を生成する */
export const generateUniqueColumnLabel = (
  columns: ReadonlyArray<Pick<ExpenseColumn, 'label'>>,
  baseLabel = 'その他経費'
): string => {
  const existing = new Set(columns.map((c) => c.label));
  if (!existing.has(baseLabel)) return baseLabel;
  let index = 2;
  while (existing.has(`${baseLabel}${index}`)) {
    index += 1;
  }
  return `${baseLabel}${index}`;
};
