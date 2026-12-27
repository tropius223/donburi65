import type { AppData, YearData } from '../types/index.ts';

export type BackupValidationResult =
  | { ok: true; data: AppData }
  | { ok: false; error: string };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isValidYearData = (v: unknown): v is YearData => {
  if (!isRecord(v)) return false;
  if (!isRecord(v.openingBalances)) return false;
  if (!Array.isArray(v.sales)) return false;
  if (!Array.isArray(v.expenses)) return false;
  if (!Array.isArray(v.purchases)) return false;
  if (!Array.isArray(v.inventory)) return false;
  return true;
};

/**
 * インポートされたJSONがどんぶり帳簿のAppData構造として妥当か検証する。
 * 既存・旧バージョンのデータ構造も許容しつつ、破損データによる上書きを防止する。
 */
export const validateAppDataBackup = (raw: unknown): BackupValidationResult => {
  if (!isRecord(raw)) {
    return { ok: false, error: 'JSONのルートがオブジェクトではありません。' };
  }

  if (typeof raw.version !== 'string' || !raw.version.trim()) {
    return { ok: false, error: 'バージョン情報（version）が見つかりません。' };
  }

  if (!isRecord(raw.years)) {
    return { ok: false, error: '年度データ（years）が見つかりません。' };
  }

  const yearKeys = Object.keys(raw.years);
  if (yearKeys.length === 0) {
    return { ok: false, error: '年度データが空です。' };
  }

  for (const key of yearKeys) {
    if (!/^\d{4}$/.test(key)) {
      return { ok: false, error: `不正な年度キー「${key}」が含まれています。` };
    }
    if (!isValidYearData(raw.years[key])) {
      return { ok: false, error: `${key}年度のデータ構造が不正です。` };
    }
  }

  if (raw.logs !== undefined && !Array.isArray(raw.logs)) {
    return { ok: false, error: '操作ログ（logs）の形式が不正です。' };
  }

  const normalized: AppData = {
    ...(raw as unknown as AppData),
    userId: typeof raw.userId === 'string' ? raw.userId : 'imported_user',
  };

  return { ok: true, data: normalized };
};
