import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useStore } from '../../hooks/useStore';
import type { OpeningBalances, PreviousReceivable } from '../../types';
import { calculateCarryOverBalances, createNewYearData } from '../../utils/bookkeeping';
import { validateAppDataBackup } from '../../utils/backup';
import { buildLogsCsvRows, downloadCsvFile } from '../../utils/csv';

const ASSET_ACCOUNTS = [
  '売掛金', '事業主貸', '現金', '当座預金', '定期預金', 'その他の預金', '受取手形', '有価証券',
  '棚卸資産', '前払金', '貸付金', '建物', '建物附属設備', '機械装置', '車両運搬具',
  '工具・器具・備品', '土地',
];

const LIABILITY_ACCOUNTS = [
  '支払手形', '買掛金', '借入金', '未払金', '前受金', '預り金', '貸倒引当金', '事業主借',
];

const CAPITAL_ACCOUNTS = [
  '元入金',
  '青色申告特別控除前の所得金額',
];

export const SettingsScreen: React.FC = () => {
  const appData = useStore((state) => state.appData);
  const currentYear = useStore((state) => state.currentYear);
  const setAppData = useStore((state) => state.setAppData);
  const addLog = useStore((state) => state.addLog);
  const currentYearData = appData?.years[currentYear];

  const prevYear = (parseInt(currentYear, 10) - 1).toString();
  const prevYearDataForUI = appData?.years[prevYear];
  const hasPreviousYearData = !!prevYearDataForUI;

  const uncollectedSalesFromPrevYear = useMemo(() => {
    if (!prevYearDataForUI || !prevYearDataForUI.sales) return 0;
    return prevYearDataForUI.sales
      .filter((s) => !s.depositDate || s.depositDate > `${prevYear}-12-31`)
      .reduce((sum, s) => sum + (s.amount || 0), 0);
  }, [prevYearDataForUI, prevYear]);
  const hasUncollectedSalesFromPrevYear = uncollectedSalesFromPrevYear > 0;

  const [openingBalances, setOpeningBalances] = useState<OpeningBalances>(
    currentYearData?.openingBalances || { 現金: 0, 売掛金: 0, 商品: 0, 元入金: 0 }
  );
  const [inputValues, setInputValues] = useState<Record<string, string>>({});
  const [prevReceivables, setPrevReceivables] = useState<PreviousReceivable[]>([]);
  const [newRecDate, setNewRecDate] = useState('');
  const [newRecAmount, setNewRecAmount] = useState<number | ''>('');
  const [restoreMessage, setRestoreMessage] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const backupFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (appData && !appData.years[currentYear]) {
      const prevYearStr = (parseInt(currentYear, 10) - 1).toString();
      const prevYearData = appData.years[prevYearStr];
      const nextYearData = createNewYearData(prevYearData, prevYearStr);

      setAppData({
        ...appData,
        years: {
          ...appData.years,
          [currentYear]: nextYearData,
        },
      });
    }
  }, [appData, currentYear, setAppData]);

  useEffect(() => {
    if (currentYearData) {
      const balances = currentYearData.openingBalances || { 現金: 0, 売掛金: 0, 商品: 0, 元入金: 0 };
      setOpeningBalances(balances);

      const initialInputs: Record<string, string> = {};
      Object.keys(balances).forEach((key) => {
        initialInputs[key] = balances[key] === 0 ? '' : balances[key].toString();
      });
      setInputValues(initialInputs);

      setPrevReceivables(currentYearData.previousReceivables || []);
    }
  }, [currentYearData]);

  if (!currentYearData || !appData) {
    return <div className="p-8 text-center text-gray-500">データを読み込み中です...</div>;
  }

  const saveSettings = (balances: OpeningBalances, receivables: PreviousReceivable[] = prevReceivables) => {
    const yearData = appData.years[currentYear];
    setAppData({
      ...appData,
      years: {
        ...appData.years,
        [currentYear]: {
          ...yearData,
          openingBalances: balances,
          previousReceivables: receivables,
        },
      },
    });
  };

  const handleBalanceChange = (key: string, value: string) => {
    setInputValues((prev) => ({ ...prev, [key]: value }));
  };

  const handleBalanceBlur = (key: string, value: string) => {
    let numValue = parseInt(value, 10);
    if (isNaN(numValue)) numValue = 0;

    if (openingBalances[key] !== numValue) {
      const newBalances = { ...openingBalances, [key]: numValue };
      setOpeningBalances(newBalances);
      saveSettings(newBalances, prevReceivables);
      addLog('期首残高の更新', `科目: ${key}, 金額: ${numValue}円`);
    }

    setInputValues((prev) => ({ ...prev, [key]: numValue === 0 ? '' : numValue.toString() }));
  };

  const handleAddPrevReceivable = () => {
    if (!newRecDate || newRecAmount === '') return;
    const newItems = [
      ...prevReceivables,
      { id: crypto.randomUUID(), date: newRecDate, amount: Number(newRecAmount) },
    ];
    setPrevReceivables(newItems);
    saveSettings(openingBalances, newItems);
    addLog('前年売掛金回収予定の追加', `入金日: ${newRecDate}, 金額: ${newRecAmount}円`);
    setNewRecDate('');
    setNewRecAmount('');
  };

  const handleDeletePrevReceivable = (id: string) => {
    const target = prevReceivables.find((r) => r.id === id);
    const newItems = prevReceivables.filter((r) => r.id !== id);
    setPrevReceivables(newItems);
    saveSettings(openingBalances, newItems);
    if (target) addLog('前年売掛金回収予定の削除', `入金日: ${target.date}, 金額: ${target.amount}円`);
  };

  const handleRecKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleAddPrevReceivable();
    }
  };

  const handleManualCarryOver = () => {
    const prevYearData = appData.years[prevYear];
    if (!prevYearData) {
      alert('前年のデータが存在しません。');
      return;
    }

    if (
      window.confirm(
        '前年の期末残高を再計算して、現在の入力値を上書きしますか？\n（本年の固定資産などは前年と同じ値がセットされ、売掛金や商品、元入金などは自動計算されます）'
      )
    ) {
      const calculated = calculateCarryOverBalances(prevYearData, prevYear);

      setOpeningBalances(calculated);
      const newInputs: Record<string, string> = {};
      Object.keys(calculated).forEach((k) => {
        newInputs[k] = calculated[k] === 0 ? '' : calculated[k].toString();
      });
      setInputValues(newInputs);

      setAppData({
        ...appData,
        years: {
          ...appData.years,
          [currentYear]: {
            ...currentYearData,
            openingBalances: calculated,
          },
        },
      });

      const isAllZero = Object.values(calculated).every((v) => v === 0);
      if (isAllZero) {
        alert(
          '計算完了: 繰り越す残高は「0円」でした。\n\nどんぶり帳簿では、入出金済みの売上や費用は事業主勘定で完全に相殺されるため、期末残高に残りません。未回収の売掛金や在庫等がなければ0円になるのは正常な動作です。'
        );
      } else {
        alert('前年の期末残高を計算し、画面に反映しました。');
      }
      addLog('前年データからの期首残高再計算');
    }
  };

  const handleToggleInventoryTabs = (show: boolean) => {
    setAppData({
      ...appData,
      preferences: {
        ...appData.preferences,
        showInventoryTabs: show,
      },
    });
    addLog('表示設定の変更', `仕入・棚卸タブ: ${show ? '表示' : '非表示'}`);
  };

  const handleDownloadJsonBackup = () => {
    const json = JSON.stringify(appData, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `donburi_backup_${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    addLog('JSONバックアップ出力');
  };

  const handleRestoreJsonBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRestoreMessage(null);

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const validation = validateAppDataBackup(parsed);
      if (!validation.ok) {
        setRestoreMessage({ type: 'error', text: `復元に失敗しました: ${validation.error}` });
        return;
      }
      const yearsList = Object.keys(validation.data.years).sort().join(', ');
      const confirmed = window.confirm(
        `バックアップファイルから全年度のデータを復元しますか？\n\n含まれる年度: ${yearsList}\n※現在のデータはバックアップの内容で上書きされ、Google Driveへ自動保存されます。`
      );
      if (!confirmed) return;

      setAppData(validation.data);
      setRestoreMessage({
        type: 'ok',
        text: `バックアップ（年度: ${yearsList}）を復元しました。まもなくGoogle Driveへ自動保存されます。`,
      });
    } catch {
      setRestoreMessage({
        type: 'error',
        text: 'JSONファイルの読み込みに失敗しました。正しいバックアップファイルか確認してください。',
      });
    } finally {
      if (backupFileInputRef.current) {
        backupFileInputRef.current.value = '';
      }
    }
  };

  const handleResetData = () => {
    if (
      window.confirm(
        `本当に【${currentYear}年度】のデータを初期化しますか？\n他の年度のデータは保持されますが、この年度に入力したデータは真っ新になります。`
      )
    ) {
      setAppData({
        ...appData,
        years: {
          ...appData.years,
          [currentYear]: {
            apportionRate: 1,
            openingBalances: { 現金: 0, 売掛金: 0, 商品: 0, 元入金: 0 },
            sales: [],
            expenses: [],
            purchases: [],
            inventory: [],
          },
        },
      });
      addLog('年度データの初期化', `${currentYear}年度のデータをリセットしました`);
    }
  };

  const renderAccountInput = (accountName: string) => {
    const recommended = ['売掛金', '事業主貸', '元入金', '青色申告特別控除前の所得金額'].includes(accountName);
    const displayValue = inputValues[accountName] !== undefined ? inputValues[accountName] : '';

    return (
      <div
        key={accountName}
        className="flex justify-between items-center gap-3 py-2 sm:py-1.5 border-b border-gray-100 last:border-0"
      >
        <label
          className={`block text-sm flex-1 min-w-0 leading-snug ${
            recommended ? 'font-medium text-gray-900' : 'text-gray-500'
          }`}
        >
          {accountName}
        </label>
        <div className="relative rounded-md shadow-sm w-40 sm:w-1/2 shrink-0">
          <input
            type="text"
            inputMode="numeric"
            value={displayValue}
            onChange={(e) => {
              const rawValue = e.target.value.replace(/[^-0-9]/g, '');
              handleBalanceChange(accountName, rawValue);
            }}
            onBlur={(e) => {
              const rawValue = e.target.value.replace(/[^-0-9]/g, '');
              handleBalanceBlur(accountName, rawValue);
            }}
            className={`focus:ring-blue-500 focus:border-blue-500 block w-full pl-2.5 sm:pl-3 pr-7 sm:pr-8 text-base sm:text-sm rounded-md py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 border text-right transition-colors ${
              !recommended ? 'border-gray-200 bg-gray-50 text-gray-600' : 'border-gray-300'
            }`}
            placeholder={recommended ? '0' : '0（非推奨）'}
          />
          <div className="absolute inset-y-0 right-0 pr-2.5 sm:pr-3 flex items-center pointer-events-none">
            <span className={`text-sm ${recommended ? 'text-gray-500' : 'text-gray-400'}`}>円</span>
          </div>
        </div>
      </div>
    );
  };

  const prevReceivablesTotal = prevReceivables.reduce((sum, r) => sum + r.amount, 0);
  const openingAccountsReceivable = openingBalances['売掛金'] || 0;
  const isReceivablesMismatch = !hasPreviousYearData && prevReceivablesTotal !== openingAccountsReceivable;

  const totalAssets = ASSET_ACCOUNTS.reduce((sum, account) => sum + (openingBalances[account] || 0), 0);
  const totalLiabilitiesAndCapital = [...LIABILITY_ACCOUNTS, ...CAPITAL_ACCOUNTS].reduce(
    (sum, account) => sum + (openingBalances[account] || 0),
    0
  );
  const isBalanceMatch = totalAssets === totalLiabilitiesAndCapital;

  const dataSize = new Blob([JSON.stringify(appData)]).size;
  const formatBytes = (bytes: number) => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  const showInventoryPref = appData.preferences?.showInventoryTabs !== false;
  const hasCurrentPurchaseOrInventory =
    currentYearData.purchases.length > 0 || currentYearData.inventory.length > 0;
  const logs = appData.logs || [];

  const renderDebugInfo = () => {
    const prevYearData = appData?.years[prevYear];
    if (!prevYearData) return <p className="text-gray-500">前年のデータは存在しません。</p>;

    const prevSales = prevYearData.sales || [];
    const uncollectedSales = prevSales
      .filter((s) => !s.depositDate || s.depositDate > `${prevYear}-12-31`)
      .reduce((sum, s) => sum + (s.amount || 0), 0);
    const collectedSales = prevSales
      .filter((s) => s.depositDate && s.depositDate <= `${prevYear}-12-31`)
      .reduce((sum, s) => sum + (s.amount || 0), 0);
    const calc = calculateCarryOverBalances(prevYearData, prevYear);

    return (
      <div className="mt-4 p-4 bg-gray-100 rounded text-xs font-mono text-gray-700 space-y-1">
        <p className="font-bold border-b border-gray-300 mb-2 pb-1">
          内部データ確認用：前年({prevYear})の計算状況
        </p>
        <p>未回収の売上合計 (入金日が未定のもの): {uncollectedSales.toLocaleString()} 円</p>
        <p>入金済みの売上合計: {collectedSales.toLocaleString()} 円</p>
        <p>計算された次期繰越の売掛金: {calc['売掛金'].toLocaleString()} 円</p>
        <p>計算された次期繰越の元入金: {calc['元入金'].toLocaleString()} 円</p>
        <p className="mt-2 text-gray-500">
          ※入金済みの売上は、事業主勘定と相殺されるため元入金を増加させません。
        </p>
      </div>
    );
  };

  return (
    <div className="space-y-8">
      <div className="bg-white shadow sm:rounded-lg overflow-hidden">
        <div className="px-4 py-5 sm:px-6 border-b border-gray-200 bg-gray-50">
          <h3 className="text-lg leading-6 font-medium text-gray-900">開始仕訳（期首残高）</h3>
          <p className="mt-1 text-sm text-gray-500">
            2年目以降の場合に入力してください。前年末の貸借対照表の数値を入力します。システムで自動繰越された場合はその数値が表示されています。
          </p>
        </div>
        <div className="px-4 py-5 sm:p-6">
          <div className="grid grid-cols-1 gap-12 lg:grid-cols-2">
            <div>
              <div className="flex justify-between items-center mb-4 border-b pb-2">
                <h4 className="text-md font-medium text-gray-900">資産の部</h4>
                {hasPreviousYearData && (
                  <button
                    onClick={handleManualCarryOver}
                    className="text-xs text-blue-600 hover:text-blue-800 bg-blue-50 px-2 py-1 rounded border border-blue-200 transition-colors"
                  >
                    前年から再計算
                  </button>
                )}
              </div>
              <div className="space-y-1">{ASSET_ACCOUNTS.map(renderAccountInput)}</div>
            </div>

            <div className="space-y-10">
              <div>
                <h4 className="text-md font-medium text-gray-900 mb-4 border-b pb-2">
                  前年売掛金のうち、本年入金されたもの
                </h4>
                {hasPreviousYearData ? (
                  <div className="space-y-4">
                    <div className="bg-blue-50 border border-blue-100 p-4 rounded text-sm text-blue-800 shadow-sm">
                      前年帳簿をどんぶり帳簿でつけているため、ここでの手入力は必要ありません。（自動で連携されます）
                    </div>
                    {hasUncollectedSalesFromPrevYear && (
                      <div className="bg-yellow-50 border-l-4 border-yellow-400 p-4 rounded text-sm text-yellow-800 shadow-sm">
                        <p className="font-bold mb-1 text-yellow-900">
                          【前年から繰り越された未回収の売掛金があります】
                        </p>
                        <p className="leading-relaxed">
                          前年（{prevYear}年）の帳簿に、入金日が未定（または本年以降）の売上（計{' '}
                          {uncollectedSalesFromPrevYear.toLocaleString()} 円）が残っています。
                          <br />
                          入金日が確定しだい、画面上部の「年度」を <strong>{prevYear}年</strong>{' '}
                          に切り替えて、売上帳の該当データに「入金日」を入力してください。
                          <br />
                          入力すると、本年の帳簿に自動で入金が反映されます。
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="sm:hidden space-y-3">
                      <div className="bg-blue-50/60 border border-blue-200 rounded-md p-3 space-y-2.5">
                        <div>
                          <label className="block text-xs font-medium text-blue-900 mb-1">入金日</label>
                          <input
                            type="date"
                            value={newRecDate}
                            onChange={(e) => setNewRecDate(e.target.value)}
                            onKeyDown={handleRecKeyDown}
                            className="block w-full rounded-md border border-blue-200 bg-white px-3 py-2 min-h-[44px] text-base focus:ring-2 focus:ring-blue-500"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-blue-900 mb-1">金額 (円)</label>
                          <input
                            type="number"
                            inputMode="numeric"
                            value={newRecAmount}
                            onChange={(e) => setNewRecAmount(parseInt(e.target.value, 10) || '')}
                            onKeyDown={handleRecKeyDown}
                            placeholder="0"
                            className="block w-full rounded-md border border-blue-200 bg-white px-3 py-2 min-h-[44px] text-base text-right focus:ring-2 focus:ring-blue-500"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={handleAddPrevReceivable}
                          disabled={!newRecDate || newRecAmount === ''}
                          className="w-full text-white bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 rounded-md px-4 py-2 min-h-[44px] text-sm font-bold"
                        >
                          追加
                        </button>
                      </div>
                      {prevReceivables.length > 0 && (
                        <div className="border border-gray-200 rounded-md divide-y divide-gray-200 bg-white">
                          {prevReceivables.map((r) => (
                            <div key={r.id} className="flex items-center justify-between px-3 py-2.5 gap-2">
                              <div className="text-sm text-gray-700">{r.date}</div>
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-medium text-gray-900 whitespace-nowrap">
                                  {r.amount.toLocaleString()} 円
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleDeletePrevReceivable(r.id)}
                                  className="text-gray-400 hover:text-red-600 min-h-[40px] min-w-[40px] flex items-center justify-center rounded"
                                  aria-label="削除"
                                >
                                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      strokeWidth={2}
                                      d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                                    />
                                  </svg>
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="hidden sm:block overflow-x-auto">
                      <table className="min-w-full divide-y divide-gray-200 border border-gray-200 rounded-md overflow-hidden">
                        <thead className="bg-gray-50">
                          <tr>
                            <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 w-2/5">入金日</th>
                            <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 w-2/5 border-l border-gray-200">
                              金額 (円)
                            </th>
                            <th className="px-3 py-2 text-center text-xs font-medium text-gray-500 w-1/5 border-l border-gray-200">
                              操作
                            </th>
                          </tr>
                        </thead>
                        <tbody className="bg-white divide-y divide-gray-200">
                          <tr className="bg-blue-50/50">
                            <td className="p-0">
                              <input
                                type="date"
                                value={newRecDate}
                                onChange={(e) => setNewRecDate(e.target.value)}
                                onKeyDown={handleRecKeyDown}
                                className="block w-full border-0 bg-transparent py-2 px-3 text-sm focus:ring-2 focus:ring-blue-500"
                              />
                            </td>
                            <td className="p-0 border-l border-gray-200">
                              <input
                                type="number"
                                value={newRecAmount}
                                onChange={(e) => setNewRecAmount(parseInt(e.target.value, 10) || '')}
                                onKeyDown={handleRecKeyDown}
                                placeholder="0"
                                className="block w-full border-0 bg-transparent py-2 px-3 text-sm text-right focus:ring-2 focus:ring-blue-500"
                              />
                            </td>
                            <td className="p-0 border-l border-gray-200 text-center">
                              <button
                                onClick={handleAddPrevReceivable}
                                disabled={!newRecDate || newRecAmount === ''}
                                className="text-white bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 rounded px-2 py-1 text-xs"
                              >
                                追加
                              </button>
                            </td>
                          </tr>
                          {prevReceivables.map((r) => (
                            <tr key={r.id}>
                              <td className="py-2 px-3 text-sm">{r.date}</td>
                              <td className="py-2 px-3 text-sm text-right border-l border-gray-200">
                                {r.amount.toLocaleString()}
                              </td>
                              <td className="py-2 px-3 text-center border-l border-gray-200">
                                <button
                                  onClick={() => handleDeletePrevReceivable(r.id)}
                                  className="text-gray-400 hover:text-red-600 p-1"
                                >
                                  <svg className="h-4 w-4 mx-auto" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      strokeWidth={2}
                                      d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                                    />
                                  </svg>
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {isReceivablesMismatch && (
                      <div className="text-sm text-red-600 bg-red-50 p-3 rounded border border-red-200">
                        エラー：入金金額の合計（{prevReceivablesTotal.toLocaleString()}円）が、資産の部の売掛金（
                        {openingAccountsReceivable.toLocaleString()}円）と一致しません。
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div>
                <h4 className="text-md font-medium text-gray-900 mb-4 border-b pb-2">資本の部</h4>
                <div className="space-y-1">{CAPITAL_ACCOUNTS.map(renderAccountInput)}</div>
              </div>

              <div>
                <h4 className="text-md font-medium text-gray-900 mb-4 border-b pb-2">負債の部</h4>
                <div className="space-y-1">{LIABILITY_ACCOUNTS.map(renderAccountInput)}</div>
              </div>

              <div className="bg-blue-50 border border-blue-100 p-4 rounded text-sm text-blue-800 leading-relaxed shadow-sm">
                どんぶり帳簿のロジックにより、資金の出入りは事業主勘定に集約されます。
                <br />
                そのため、売掛金、事業主貸、元入金 以外の科目（現預金や未払金など）に数値を入力して残高管理を行うことは推奨していません。
              </div>
            </div>
          </div>
        </div>

        <div className="px-4 py-4 sm:px-6 border-t border-gray-200 bg-gray-50">
          <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3 text-sm">
            <div className="flex flex-col sm:flex-row sm:space-x-6 space-y-1.5 sm:space-y-0">
              <div className="flex justify-between sm:block">
                <span className="text-gray-500 mr-2">資産の部 合計:</span>
                <span className="font-bold text-gray-900 whitespace-nowrap">
                  {totalAssets.toLocaleString()} 円
                </span>
              </div>
              <div className="flex justify-between sm:block">
                <span className="text-gray-500 mr-2">負債・資本の部 合計:</span>
                <span className="font-bold text-gray-900 whitespace-nowrap">
                  {totalLiabilitiesAndCapital.toLocaleString()} 円
                </span>
              </div>
            </div>
            <div className="flex justify-end">
              {isBalanceMatch ? (
                <span className="text-green-600 font-bold flex items-center bg-green-50 px-3 py-1 rounded-full border border-green-200">
                  <svg className="h-4 w-4 mr-1.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                  貸借一致
                </span>
              ) : (
                <span className="text-red-600 font-bold flex items-center bg-red-50 px-3 py-1 rounded-full border border-red-200">
                  <svg className="h-4 w-4 mr-1.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                    />
                  </svg>
                  差額: {Math.abs(totalAssets - totalLiabilitiesAndCapital).toLocaleString()} 円
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 表示設定（仕入・棚卸タブの切替） */}
      <div className="bg-white shadow rounded-lg p-4 sm:p-6 border-t-4 border-blue-500">
        <h3 className="text-lg font-medium text-gray-900 border-b pb-3 mb-4">表示・入力設定</h3>
        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={showInventoryPref}
            onChange={(e) => handleToggleInventoryTabs(e.target.checked)}
            className="mt-1 h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
          />
          <div className="text-sm">
            <div className="font-medium text-gray-900">「仕入」「棚卸」タブを表示する</div>
            <p className="text-xs text-gray-500 mt-0.5">
              商品の仕入・在庫がない個人事業主・副業ワーカーの方はチェックを外すと上部タブがシンプルになります。
              いつでも再表示でき、過去のデータは削除されません。
            </p>
            {!showInventoryPref && hasCurrentPurchaseOrInventory && (
              <p className="text-xs text-amber-700 mt-1">
                ※ {currentYear}年度には仕入または棚卸データが登録されているため、安全のため現在もタブを表示しています。
              </p>
            )}
          </div>
        </label>
      </div>

      {/* データバックアップ・復元・操作履歴 */}
      <div className="bg-white shadow rounded-lg p-4 sm:p-6 border-t-4 border-emerald-500 space-y-5">
        <div>
          <h3 className="text-lg font-medium text-gray-900 border-b pb-3 mb-3">
            データバックアップ・復元・操作履歴
          </h3>
          <p className="text-sm text-gray-500">
            全年度の帳簿データをJSONファイルとして手元に保存（バックアップ）したり、バックアップから復元できます。確定申告後の年次保管や別Googleアカウントへの移行にも利用できます。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleDownloadJsonBackup}
            className="px-4 py-2 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md shadow-sm transition-colors"
          >
            JSONバックアップをダウンロード
          </button>

          <label className="px-4 py-2 text-sm font-medium text-gray-700 bg-white hover:bg-gray-50 border border-gray-300 rounded-md shadow-sm cursor-pointer transition-colors">
            JSONバックアップから復元
            <input
              ref={backupFileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleRestoreJsonBackup}
              className="hidden"
            />
          </label>

          <button
            type="button"
            disabled={logs.length === 0}
            onClick={() =>
              downloadCsvFile(
                `donburi_log_${new Date().toISOString().split('T')[0]}.csv`,
                buildLogsCsvRows(logs)
              )
            }
            className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-50 hover:bg-gray-100 border border-gray-300 rounded-md disabled:opacity-50 transition-colors"
          >
            操作ログをCSV出力（{logs.length}件）
          </button>

          <span className="text-xs text-gray-500 ml-auto">全体データ容量: {formatBytes(dataSize)}</span>
        </div>

        {restoreMessage && (
          <div
            className={`text-sm p-3 rounded border ${
              restoreMessage.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {restoreMessage.text}
          </div>
        )}

        {logs.length > 0 && (
          <details className="text-xs text-gray-600">
            <summary className="cursor-pointer font-medium text-blue-700 hover:underline py-1">
              最近の操作履歴を見る（最新30件）
            </summary>
            <div className="mt-2 max-h-56 overflow-y-auto border border-gray-200 rounded-md">
              <table className="min-w-full divide-y divide-gray-200 text-xs">
                <thead className="bg-gray-50 sticky top-0">
                  <tr>
                    <th className="px-3 py-2 text-left text-gray-500">日時</th>
                    <th className="px-3 py-2 text-left text-gray-500">操作</th>
                    <th className="px-3 py-2 text-left text-gray-500">詳細</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white">
                  {[...logs]
                    .reverse()
                    .slice(0, 30)
                    .map((log) => (
                      <tr key={log.id}>
                        <td className="px-3 py-1.5 whitespace-nowrap text-gray-500">
                          {new Date(log.timestamp).toLocaleString('ja-JP')}
                        </td>
                        <td className="px-3 py-1.5 whitespace-nowrap font-medium text-gray-800">
                          {log.action}
                        </td>
                        <td className="px-3 py-1.5 text-gray-600">{log.details || ''}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </div>

      <div className="bg-white shadow rounded-lg p-4 sm:p-6 border-t-4 border-gray-300">
        <h3 className="text-lg font-medium text-gray-800 border-b pb-3 sm:pb-4 mb-4 sm:mb-6">デバッグ用情報</h3>
        {renderDebugInfo()}
      </div>

      <div className="bg-white shadow rounded-lg p-4 sm:p-6 border-t-4 border-red-500">
        <h3 className="text-lg font-medium text-red-600 border-b pb-3 sm:pb-4 mb-4 sm:mb-6">危険な操作</h3>
        <p className="text-sm text-gray-500 mb-4 sm:mb-6">
          入力した仕訳などのデータを初期化し、真っ新な状態に戻します。旧データの不整合をリセットしたい場合に使用してください。
        </p>
        <div className="flex flex-col sm:flex-row sm:items-center space-y-3 sm:space-y-0 sm:space-x-4">
          <button
            onClick={handleResetData}
            className="w-full sm:w-auto px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-red-600 hover:bg-red-700 transition-colors"
          >
            {currentYear}年度のデータを初期化する
          </button>
        </div>
      </div>
    </div>
  );
};
