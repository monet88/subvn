const FuguangSidepanelLanguage = (() => {
  const TARGET_LANGUAGES = Object.freeze([
    { code: "vi", labelKeys: { vi: "targetVietnamese", zh: "targetVietnamese", en: "targetVietnamese" } },
    { code: "zh-CN", labelKeys: { vi: "targetChinese", zh: "targetChinese", en: "targetChinese" } },
    { code: "en", labelKeys: { vi: "targetEnglish", zh: "targetEnglish", en: "targetEnglish" } },
    { code: "ja", labelKeys: { vi: "langJapanese", zh: "langJapanese", en: "langJapanese" } },
    { code: "fr", labelKeys: { vi: "langFrench", zh: "langFrench", en: "langFrench" } },
    { code: "ko", labelKeys: { vi: "langKorean", zh: "langKorean", en: "langKorean" } },
    { code: "de", labelKeys: { vi: "langGerman", zh: "langGerman", en: "langGerman" } },
    { code: "ru", labelKeys: { vi: "langRussian", zh: "langRussian", en: "langRussian" } }
  ]);
  const SOURCE_LANGUAGES = Object.freeze([
    { code: "auto", labelKeys: { vi: "sourceAuto", zh: "sourceAuto", en: "sourceAuto" } },
    { code: "zh", labelKeys: { vi: "langChinese", zh: "langChinese", en: "langChinese" } },
    { code: "en", labelKeys: { vi: "langEnglish", zh: "langEnglish", en: "langEnglish" } },
    { code: "ja", labelKeys: { vi: "langJapanese", zh: "langJapanese", en: "langJapanese" } },
    { code: "ko", labelKeys: { vi: "langKorean", zh: "langKorean", en: "langKorean" } },
    { code: "fr", labelKeys: { vi: "langFrench", zh: "langFrench", en: "langFrench" } },
    { code: "de", labelKeys: { vi: "langGerman", zh: "langGerman", en: "langGerman" } },
    { code: "ru", labelKeys: { vi: "langRussian", zh: "langRussian", en: "langRussian" } },
    { code: "es", labelKeys: { vi: "langSpanish", zh: "langSpanish", en: "langSpanish" } },
    { code: "pt", labelKeys: { vi: "langPortuguese", zh: "langPortuguese", en: "langPortuguese" } },
    { code: "it", labelKeys: { vi: "langItalian", zh: "langItalian", en: "langItalian" } }
  ]);
  const TARGET_LANGUAGE_CODES = new Set(TARGET_LANGUAGES.map(language => language.code));
  const SOURCE_LANGUAGE_CODES = new Set(SOURCE_LANGUAGES.map(language => language.code));

  function normalizeTargetLanguageValue(value, fallback = "vi") {
    const text = String(value || "").trim();
    if (!text) {
      return fallback;
    }
    return TARGET_LANGUAGE_CODES.has(text) ? text : fallback;
  }

  function normalizeSourceLanguageValue(value, fallback = "auto") {
    const text = String(value || "").trim();
    if (!text) {
      return fallback;
    }
    return SOURCE_LANGUAGE_CODES.has(text) ? text : fallback;
  }

  return {
    targetLanguages: TARGET_LANGUAGES,
    sourceLanguages: SOURCE_LANGUAGES,
    normalizeTargetLanguageValue,
    normalizeSourceLanguageValue
  };
})();
