/**
 * 金額欄での電卓数式入力を安全に評価するパーサー（eval不使用）
 * 対応: 四則演算 (+ - * / × ÷)、括弧、カンマ区切り、全角数字・記号
 * 戻り値: 非負整数（四捨五入）、解釈不能な場合は null
 */

type Token =
  | { type: 'num'; value: number }
  | { type: 'op'; value: '+' | '-' | '*' | '/' }
  | { type: 'lparen' }
  | { type: 'rparen' };

/** 全角数字・記号・通貨記号・カンマを正規化する */
export const normalizeAmountInput = (raw: string): string => {
  return raw
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[＋]/g, '+')
    .replace(/[－ー−]/g, '-')
    .replace(/[＊×✕]/g, '*')
    .replace(/[／÷]/g, '/')
    .replace(/[（]/g, '(')
    .replace(/[）]/g, ')')
    .replace(/[．]/g, '.')
    .replace(/[,，、¥￥円\s]/g, '');
};

/** 入力文字列に演算子が含まれるか判定 */
export const hasFormulaOperator = (raw: string): boolean => {
  const normalized = normalizeAmountInput(raw);
  return /[+\-*/()]/.test(normalized);
};

const tokenize = (expr: string): Token[] | null => {
  const tokens: Token[] = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];
    if ((ch >= '0' && ch <= '9') || ch === '.') {
      let numStr = '';
      let dotCount = 0;
      while (i < expr.length && ((expr[i] >= '0' && expr[i] <= '9') || expr[i] === '.')) {
        if (expr[i] === '.') dotCount += 1;
        if (dotCount > 1) return null;
        numStr += expr[i];
        i += 1;
      }
      const num = Number(numStr);
      if (!Number.isFinite(num)) return null;
      tokens.push({ type: 'num', value: num });
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i += 1;
      continue;
    }

    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i += 1;
      continue;
    }

    return null;
  }

  return tokens;
};

/**
 * 金額または四則演算式を評価して非負整数を返す。
 * 空文字は 0、構文エラー・0除算は null を返す。
 */
export const evaluateAmountExpression = (raw: string): number | null => {
  const cleaned = normalizeAmountInput(raw).replace(/^\[|\]$/g, '');
  if (!cleaned) return 0;

  const tokens = tokenize(cleaned);
  if (!tokens || tokens.length === 0) return null;

  let pos = 0;

  const parseExpression = (): number | null => {
    let left = parseTerm();
    if (left === null) return null;

    while (pos < tokens.length) {
      const t = tokens[pos];
      if (t.type === 'op' && (t.value === '+' || t.value === '-')) {
        pos += 1;
        const right = parseTerm();
        if (right === null) return null;
        left = t.value === '+' ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  };

  const parseTerm = (): number | null => {
    let left = parseFactor();
    if (left === null) return null;

    while (pos < tokens.length) {
      const t = tokens[pos];
      if (t.type === 'op' && (t.value === '*' || t.value === '/')) {
        pos += 1;
        const right = parseFactor();
        if (right === null) return null;
        if (t.value === '/') {
          if (right === 0) return null;
          left = left / right;
        } else {
          left = left * right;
        }
      } else {
        break;
      }
    }
    return left;
  };

  const parseFactor = (): number | null => {
    const t = tokens[pos];
    if (!t) return null;

    if (t.type === 'op' && (t.value === '+' || t.value === '-')) {
      pos += 1;
      const val = parseFactor();
      if (val === null) return null;
      return t.value === '-' ? -val : val;
    }

    if (t.type === 'num') {
      pos += 1;
      return t.value;
    }

    if (t.type === 'lparen') {
      pos += 1;
      const val = parseExpression();
      if (val === null) return null;
      const closing = tokens[pos];
      if (!closing || closing.type !== 'rparen') return null;
      pos += 1;
      return val;
    }

    return null;
  };

  const result = parseExpression();
  if (result === null || pos !== tokens.length || !Number.isFinite(result)) {
    return null;
  }

  return Math.max(0, Math.round(result));
};
