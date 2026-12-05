export type TranslationStatusTier = 'Primary' | 'Beta' | 'Experimental' | 'Unsupported';

export interface LanguageOption {
  code: string;
  name: string;
  nativeName: string;
  isLocallySupported: boolean;
  statusTier: TranslationStatusTier;
}

export const SUPPORTED_LANGUAGES_MATRIX: LanguageOption[] = [
  { code: 'amh', name: 'Amharic', nativeName: 'አማርኛ', isLocallySupported: true, statusTier: 'Beta' },
  { code: 'en', name: 'English', nativeName: 'English', isLocallySupported: false, statusTier: 'Primary' },
  { code: 'orm', name: 'Afaan Oromo', nativeName: 'Afaan Oromoo', isLocallySupported: false, statusTier: 'Experimental' },
  { code: 'tir', name: 'Tigrinya', nativeName: 'ትግርኛ', isLocallySupported: false, statusTier: 'Experimental' },
  { code: 'ara', name: 'Arabic', nativeName: 'العربية', isLocallySupported: false, statusTier: 'Unsupported' },
  { code: 'fra', name: 'French', nativeName: 'Français', isLocallySupported: false, statusTier: 'Unsupported' },
  { code: 'spa', name: 'Spanish', nativeName: 'Español', isLocallySupported: false, statusTier: 'Unsupported' },
  { code: 'por', name: 'Portuguese', nativeName: 'Português', isLocallySupported: false, statusTier: 'Unsupported' },
  { code: 'deu', name: 'German', nativeName: 'Deutsch', isLocallySupported: false, statusTier: 'Unsupported' },
  { code: 'ita', name: 'Italian', nativeName: 'Italiano', isLocallySupported: false, statusTier: 'Unsupported' },
  { code: 'nld', name: 'Dutch', nativeName: 'Nederlands', isLocallySupported: false, statusTier: 'Unsupported' },
  { code: 'tur', name: 'Turkish', nativeName: 'Türkçe', isLocallySupported: false, statusTier: 'Unsupported' },
  { code: 'rus', name: 'Russian', nativeName: 'Русский', isLocallySupported: false, statusTier: 'Unsupported' },
  { code: 'ukr', name: 'Ukrainian', nativeName: 'Українська', isLocallySupported: false, statusTier: 'Unsupported' },
  { code: 'zho-hans', name: 'Chinese (Simplified)', nativeName: '简体中文', isLocallySupported: false, statusTier: 'Unsupported' },
  { code: 'zho-hant', name: 'Chinese (Traditional)', nativeName: '繁體中文', isLocallySupported: false, statusTier: 'Unsupported' },
  { code: 'jpn', name: 'Japanese', nativeName: '日本語', isLocallySupported: false, statusTier: 'Unsupported' },
  { code: 'kor', name: 'Korean', nativeName: '한국어', isLocallySupported: false, statusTier: 'Unsupported' },
  { code: 'hin', name: 'Hindi', nativeName: 'हिन्दी', isLocallySupported: false, statusTier: 'Unsupported' },
  { code: 'ben', name: 'Bengali', nativeName: 'বাংলা', isLocallySupported: false, statusTier: 'Unsupported' },
  { code: 'urd', name: 'Urdu', nativeName: 'اردو', isLocallySupported: false, statusTier: 'Unsupported' },
  { code: 'fas', name: 'Persian', nativeName: 'فارسی', isLocallySupported: false, statusTier: 'Unsupported' },
  { code: 'swa', name: 'Swahili', nativeName: 'Kiswahili', isLocallySupported: false, statusTier: 'Unsupported' },
  { code: 'som', name: 'Somali', nativeName: 'Soomaali', isLocallySupported: false, statusTier: 'Unsupported' },
  { code: 'ell', name: 'Greek', nativeName: 'Ελληνικά', isLocallySupported: false, statusTier: 'Unsupported' },
];

export const SUPPORTED_TRANSLATION_LANGUAGES = SUPPORTED_LANGUAGES_MATRIX;

export function getLanguageInfo(code: string): LanguageOption | undefined {
  return SUPPORTED_LANGUAGES_MATRIX.find(
    (language) => language.code.toLowerCase() === code.toLowerCase() || language.code.toLowerCase().startsWith(code.toLowerCase())
  );
}

export function getTranslationEngine(): TranslationProvider {
  return new LocalRuleBasedTranslationProvider();
}

export interface TranslationResultPayload {
  translatedText: string;
  isSupported: boolean;
  unsupportedMessage?: string;
  engineLabel: string;
  matchedTermsCount: number;
}

export interface TranslationProvider {
  providerName: string;
  isLocalOnly: boolean;
  supportedLanguages(): LanguageOption[];
  translateText(
    text: string,
    sourceLang: string,
    targetLangCode: string
  ): Promise<TranslationResultPayload>;
}

/**
 * A bounded terminology substitution engine, not a general machine-translation
 * system. It replaces known English terms with their Amharic glossary entries
 * and reports the number of occurrences changed.
 */
export class LocalRuleBasedTranslationProvider implements TranslationProvider {
  providerName = 'Local English–Amharic Glossary (Rule-Based)';
  isLocalOnly = true;

  supportedLanguages(): LanguageOption[] {
    return SUPPORTED_LANGUAGES_MATRIX;
  }

  async translateText(
    text: string,
    sourceLang: string,
    targetLangCode: string
  ): Promise<TranslationResultPayload> {
    const langNormalized = targetLangCode.toLowerCase().trim();

    if (langNormalized === 'amh' || langNormalized === 'amharic') {
      const amharicGlossary: Record<string, string> = {
        unit: 'ምዕራፍ',
        chapter: 'ምዕራፍ',
        lesson: 'ትምህርት',
        section: 'ክፍል',
        introduction: 'መግቢያ',
        summary: 'ማጠቃለያ',
        biology: 'ሥነ-ህይወት',
        science: 'ሳይንስ',
        cell: 'ህዋስ',
        genetics: 'ዘረ-መል',
        definition: 'ትርጓሜ',
        question: 'ጥያቄ',
        questions: 'ጥያቄዎች',
        exercise: 'መልመጃ',
        table: 'ሠንጠረዥ',
        report: 'ሪፖርት',
        page: 'ገጽ',
        pages: 'ገጾች',
        author: 'ደራሲ',
        conclusion: 'መደምደሚያ',
        overview: 'አጠቃላይ እይታ',
      };

      let translatedText = text;
      let matchedTermsCount = 0;

      for (const [englishTerm, amharicTerm] of Object.entries(amharicGlossary)) {
        const expression = new RegExp('\\b' + englishTerm + '\\b', 'gi');
        const matches = translatedText.match(expression);
        if (matches?.length) {
          matchedTermsCount += matches.length;
          translatedText = translatedText.replace(expression, amharicTerm);
        }
      }

      if (matchedTermsCount === 0) {
        return {
          translatedText: '',
          isSupported: false,
          matchedTermsCount: 0,
          unsupportedMessage:
            'No matching terminology was found for the local Amharic glossary. The original English text was not presented as a translation.',
          engineLabel: this.providerName,
        };
      }

      return {
        translatedText,
        isSupported: true,
        matchedTermsCount,
        engineLabel: this.providerName + ' (' + matchedTermsCount + ' term occurrence(s) replaced)',
      };
    }

    const targetOption = SUPPORTED_LANGUAGES_MATRIX.find(
      (language) => language.code.toLowerCase() === langNormalized || language.name.toLowerCase() === langNormalized
    );
    const targetLabel = targetOption ? targetOption.name + ' (' + targetOption.nativeName + ')' : targetLangCode;

    return {
      translatedText: '',
      isSupported: false,
      matchedTermsCount: 0,
      unsupportedMessage: 'Language ' + targetLabel + ' is not available in this local glossary. Amharic is the only implemented target language.',
      engineLabel: this.providerName,
    };
  }
}

let activeTranslationProvider: TranslationProvider = new LocalRuleBasedTranslationProvider();

export function getTranslationProvider(): TranslationProvider {
  return activeTranslationProvider;
}

export function setTranslationProvider(provider: TranslationProvider): void {
  activeTranslationProvider = provider;
}
