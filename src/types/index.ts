// どんぶり帳簿の各データの型定義

export interface OpeningBalances {
  売掛金: number;
  商品: number; // 期首商品棚卸高
  元入金: number;
  // 手入力による追加科目を許容する場合のインデックスシグネチャ
  [key: string]: number;
}

export interface Sale {
  id: string;
  salesDate: string; // 売上日
  amount: number; // 金額（源泉徴収前の総額）
  depositDate: string; // 入金日
  client: string; // 売上先
  memo?: string; // 摘要・案件メモ（任意）
  withholdingTax?: number; // 源泉徴収税額（任意・確定申告転記用）
}

export interface ExpenseDetail {
  id: string;
  date: string;
  amount: number;
  memo?: string; // 摘要・支払先メモ（任意）
}

export interface ExpenseColumn {
  label: string;
  category: string;
  isApportioned: boolean;
  apportionRate?: number; // 費目ごとの按分率 (1-100)
  apportionBasis?: string; // 家事按分の根拠メモ（例: 面積 8㎡ / 40㎡）
}

export interface Expense {
  id: string;
  month: number; // 発生月 (1-12)
  colLabel: string; // 列の名称 (例: 家賃)
  category: string; // 勘定科目 (例: 地代家賃)
  amount: number; // 金額
  isApportioned: boolean; // 按分有無
  apportionRate?: number; // 費目ごとの按分率 (1-100)
  details?: ExpenseDetail[]; // 日別明細データ
}

export interface Purchase {
  id: string;
  date: string; // 仕入日
  amount: number; // 金額
  supplier: string; // 仕入先
}

export interface InventoryItem {
  id: string;
  itemName: string; // 商品名
  unitPrice: number; // 仕入単価
  quantity: number; // 数量
  totalAmount: number; // 合計金額
}

export interface PreviousReceivable {
  id: string;
  date: string;
  amount: number;
}

/** 青色申告決算書「地代家賃の内訳」の1行 */
export interface RentDetail {
  id: string;
  propertyType: string; // 賃借物件（例: 自宅兼事務所）
  landlordName: string; // 支払先の氏名・名称
  landlordAddress: string; // 支払先の住所・所在地
  annualRent: number; // 本年中の賃借料（按分前）
  businessExpense: number; // 左のうち必要経費算入額（按分後）
}

/** 売上先・仕入先の補足情報（青色申告決算書明細用） */
export interface CounterpartyInfo {
  registrationNumber?: string; // 登録番号または法人番号
  address?: string; // 所在地
}

export interface YearData {
  apportionRate: number; // 事業用按分比率 (例: 0.5)
  apportionType?: 'area' | 'time' | 'manual'; // 按分の根拠
  apportionTotal?: number; // 全体の数値（面積・時間など）
  apportionBusiness?: number; // 事業用の数値
  openingBalances: OpeningBalances;
  sales: Sale[];
  expenses: Expense[];
  purchases: Purchase[];
  inventory: InventoryItem[];
  previousReceivables?: PreviousReceivable[]; // 前年売掛金の当期回収明細
  expenseColumns?: ExpenseColumn[]; // 列のカスタマイズ設定
  accountMode?: 'minimal' | 'full'; // 勘定科目の表示モード（未設定時は 'minimal'）
  miscIncome?: number; // 雑収入（任意）
  householdConsumption?: number; // 家事消費等（任意）
  rentDetails?: RentDetail[]; // 地代家賃の内訳（任意）
  clientInfo?: Record<string, CounterpartyInfo>; // 売上先の登録番号・所在地
  supplierInfo?: Record<string, CounterpartyInfo>; // 仕入先の登録番号・所在地
}

export interface OperationLog {
  id: string;
  timestamp: string; // ISO 8601形式の日時
  action: string;    // 操作内容（例: "売上データの追加"）
  details?: string;  // 補足情報（オプション）
}

export interface AppPreferences {
  /** 仕入・棚卸タブを表示するか（未設定時は既存互換のため true） */
  showInventoryTabs?: boolean;
}

export interface AppData {
  version: string;
  userId: string;
  years: Record<string, YearData>;
  logs?: OperationLog[]; // ログを格納する配列（古いデータとの互換性のためオプショナル）
  preferences?: AppPreferences; // 表示設定（オプショナル）
}
