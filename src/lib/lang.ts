/** 系统语言选项（同时作为翻译目标语言） */
export const LANGUAGES = ["简体中文", "繁體中文", "English", "日本語", "한국어"] as const;

function counts(text: string) {
  const s = text.slice(0, 3000);
  const n = (re: RegExp) => (s.match(re) ?? []).length;
  return {
    han: n(/[一-鿿]/g),
    kana: n(/[぀-ヿ]/g),
    hangul: n(/[가-힯]/g),
    latin: n(/[A-Za-z]/g),
  };
}

/** 粗略判断一段文字是否使用了指定的系统语言 */
export function isInLanguage(text: string, language: string): boolean {
  const c = counts(text);
  const total = c.han + c.kana + c.hangul + c.latin;
  if (!total) return true;
  switch (language) {
    case "简体中文":
    case "繁體中文":
      return c.han / total > 0.15 && c.kana < c.han * 0.2;
    case "日本語":
      return c.kana / total > 0.05;
    case "한국어":
      return c.hangul / total > 0.15;
    default: // English 等拉丁语言
      return c.latin / total > 0.6;
  }
}

/** 邮件是否为外语（相对系统语言） */
export const isForeign = (text: string, language: string) => !!text.trim() && !isInLanguage(text, language);
