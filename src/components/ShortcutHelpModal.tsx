import React, { useEffect } from 'react';

interface ShortcutHelpModalProps {
  onClose: () => void;
}

const ShortcutRow = ({ keys, desc }: { keys: string[]; desc: string }) => (
  <div className="flex items-center justify-between gap-3 py-2 border-b border-gray-100 last:border-0 text-sm">
    <span className="text-gray-700">{desc}</span>
    <span className="flex items-center gap-1 shrink-0">
      {keys.map((k, idx) => (
        <React.Fragment key={idx}>
          {idx > 0 && <span className="text-gray-400 text-xs">+</span>}
          <kbd className="px-2 py-0.5 text-xs font-mono font-semibold text-gray-800 bg-gray-100 border border-gray-300 rounded shadow-xs">
            {k}
          </kbd>
        </React.Fragment>
      ))}
    </span>
  </div>
);

export const ShortcutHelpModal: React.FC<ShortcutHelpModalProps> = ({ onClose }) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 no-print"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="キーボードショートカット一覧"
    >
      <div
        className="bg-white rounded-xl shadow-2xl w-full max-w-xl overflow-hidden flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-gray-200 bg-gray-50 flex justify-between items-center">
          <div>
            <h3 className="font-bold text-base text-gray-900">キーボードショートカット一覧</h3>
            <p className="text-xs text-gray-500 mt-0.5">マウスを使わずキーボードだけで素早く記帳できます</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 p-1.5 rounded"
            aria-label="閉じる"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          <section>
            <h4 className="text-xs font-bold text-blue-700 uppercase tracking-wider mb-2">共通操作</h4>
            <ShortcutRow keys={['Alt', '1〜7']} desc="表示中のタブを番号で切り替え" />
            <ShortcutRow keys={['Alt', 'S']} desc="Google Drive へ今すぐ保存" />
            <ShortcutRow keys={['?']} desc="このショートカット一覧を開く（入力欄の外で）" />
            <ShortcutRow keys={['Esc']} desc="開いているモーダルを閉じる" />
          </section>

          <section>
            <h4 className="text-xs font-bold text-blue-700 uppercase tracking-wider mb-2">費用帳（マトリクス入力）</h4>
            <ShortcutRow keys={['↑', '↓', '←', '→']} desc="上下左右のセルへ移動" />
            <ShortcutRow keys={['Enter']} desc="数式を確定して下の月へ移動" />
            <ShortcutRow keys={['Shift', 'Enter']} desc="数式を確定して上の月へ移動" />
            <ShortcutRow keys={['+']} desc="前月（上のセル）の金額をコピー" />
            <ShortcutRow keys={['Alt', 'D']} desc="現在の金額を12月まで一括コピー（固定費向け）" />
            <ShortcutRow keys={['Space']} desc="日別明細・摘要メモの入力モーダルを開く" />
            <ShortcutRow keys={['1200+3500']} desc="金額欄で四則演算（+ - * /）を直接計算" />
            <ShortcutRow keys={['Ctrl', 'Enter']} desc="日別明細モーダルを保存して閉じる" />
          </section>

          <section>
            <h4 className="text-xs font-bold text-blue-700 uppercase tracking-wider mb-2">売上帳</h4>
            <ShortcutRow keys={['Tab']} desc="売上日 → 入金日 → 売上先 → 摘要 → 金額 → 源泉税へ移動" />
            <ShortcutRow keys={['Enter']} desc="新規売上を追加し、売上日欄へ自動でフォーカス復帰" />
          </section>
        </div>

        <div className="px-5 py-3 border-t border-gray-200 bg-gray-50 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md"
          >
            閉じる (Esc)
          </button>
        </div>
      </div>
    </div>
  );
};
