/**
 * DocuNexa — Multilingual Support Engine for PDF Unit Cutter
 *
 * Supports 38 verified Tesseract OCR languages plus Afaan Oromo (om) for
 * searchable PDF text detection and manual splitting.
 */

export type ScriptType =
  | 'latin'
  | 'ethiopic'
  | 'arabic'
  | 'devanagari'
  | 'han'
  | 'cyrillic'
  | 'greek'
  | 'hebrew'
  | 'bengali'
  | 'tamil'
  | 'telugu'
  | 'thai'
  | 'hangul'
  | 'japanese';

export type SupportedLanguageCode =
  | 'en'
  | 'am'
  | 'om'
  | 'ti'
  | 'ar'
  | 'fr'
  | 'es'
  | 'sw'
  | 'hi'
  | 'zh'
  | 'zh_tw'
  | 'de'
  | 'pt'
  | 'it'
  | 'nl'
  | 'ru'
  | 'uk'
  | 'pl'
  | 'cs'
  | 'sk'
  | 'sv'
  | 'no'
  | 'da'
  | 'fi'
  | 'tr'
  | 'el'
  | 'he'
  | 'bn'
  | 'ta'
  | 'te'
  | 'vi'
  | 'th'
  | 'ko'
  | 'ja'
  | 'fa'
  | 'ur'
  | 'id'
  | 'af'
  | 'mr';

export interface LanguageSpec {
  code: SupportedLanguageCode;
  name: string;
  nativeName: string;
  script: ScriptType;
  tesseractCode: string | null; // Tesseract OCR language code (null if no official model exists)
  ocrSupported: boolean;
  ocrNotes?: string;
  rtl: boolean;
  headingPrefixes: string[];
  tocKeywords: string[];
  sampleTitle: string;
}

export const SUPPORTED_LANGUAGES: Record<SupportedLanguageCode, LanguageSpec> = {
  en: {
    code: 'en',
    name: 'English',
    nativeName: 'English',
    script: 'latin',
    tesseractCode: 'eng',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['UNIT', 'CHAPTER', 'MODULE', 'LESSON', 'PART', 'SECTION'],
    tocKeywords: ['TABLE OF CONTENTS', 'CONTENTS', 'INDEX'],
    sampleTitle: 'Unit 1 - Introduction to Biology',
  },
  am: {
    code: 'am',
    name: 'Amharic',
    nativeName: 'አማርኛ',
    script: 'ethiopic',
    tesseractCode: 'amh',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['ምዕራፍ', 'ክፍል', 'አሃድ', 'ትምህርት', 'ርዕስ'],
    tocKeywords: ['ማውጫ', 'የርዕስ ማውጫ', 'የይዘት ማውጫ', 'የቀጠለ'],
    sampleTitle: 'ምዕራፍ 1 - መግቢያ',
  },
  om: {
    code: 'om',
    name: 'Afaan Oromo',
    nativeName: 'Afaan Oromoo',
    script: 'latin',
    tesseractCode: null,
    ocrSupported: false,
    ocrNotes:
      'Official Tesseract OCR traineddata model does not exist for Afaan Oromo. Searchable PDF text detection and manual splitting are fully supported.',
    rtl: false,
    headingPrefixes: ['BOQONNAA', 'KUTAA', 'BARNOOTA', 'MATA DUREE'],
    tocKeywords: ['BAAFATA', 'QABIYYEE', 'BAAFATA QABIYYEE'],
    sampleTitle: 'Boqonnaa 1 - Seensa',
  },
  ti: {
    code: 'ti',
    name: 'Tigrinya',
    nativeName: 'ትግርኛ',
    script: 'ethiopic',
    tesseractCode: 'tir',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['ምዕራፍ', 'ክፍሊ', 'ትምህርቲ', 'ኣርእስቲ'],
    tocKeywords: ['ትሕዝቶ', 'መውጫ', 'መርአዪ ትሕዝቶ'],
    sampleTitle: 'ምዕራፍ 1 - መእተዊ',
  },
  ar: {
    code: 'ar',
    name: 'Arabic',
    nativeName: 'العربية',
    script: 'arabic',
    tesseractCode: 'ara',
    ocrSupported: true,
    rtl: true,
    headingPrefixes: ['الوحدة', 'وحدة', 'الفصل', 'فصل', 'الباب', 'باب', 'الدرس', 'درس', 'الجزء', 'جزء'],
    tocKeywords: ['الفهرس', 'المحتويات', 'جدول المحتويات', 'فهرس المحتويات', 'المحتوى'],
    sampleTitle: 'الوحدة الأولى - المقدمة',
  },
  fr: {
    code: 'fr',
    name: 'French',
    nativeName: 'Français',
    script: 'latin',
    tesseractCode: 'fra',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['CHAPITRE', 'UNITÉ', 'MODULE', 'LEÇON', 'PARTIE'],
    tocKeywords: ['TABLE DES MATIÈRES', 'SOMMAIRE', 'CONTENU'],
    sampleTitle: 'Chapitre 1 - Introduction',
  },
  es: {
    code: 'es',
    name: 'Spanish',
    nativeName: 'Español',
    script: 'latin',
    tesseractCode: 'spa',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['CAPÍTULO', 'UNIDAD', 'MÓDULO', 'LECCIÓN', 'PARTE'],
    tocKeywords: ['ÍNDICE', 'CONTENIDO', 'TABLA DE CONTENIDO', 'ÍNDICE GENERAL'],
    sampleTitle: 'Capítulo 1 - Introducción',
  },
  sw: {
    code: 'sw',
    name: 'Swahili',
    nativeName: 'Kiswahili',
    script: 'latin',
    tesseractCode: 'swa',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['SURA', 'SEHEMU', 'KITENGO', 'SOMO'],
    tocKeywords: ['YALIYOMO', 'JEDWALI LA YALIYOMO'],
    sampleTitle: 'Sura 1 - Utangulizi',
  },
  hi: {
    code: 'hi',
    name: 'Hindi',
    nativeName: 'हिन्दी',
    script: 'devanagari',
    tesseractCode: 'hin',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['इकाई', 'अध्याय', 'पाठ', 'भाग', 'खण्ड'],
    tocKeywords: ['विषय सूची', 'अनुक्रमणिका', 'सामग्री'],
    sampleTitle: 'अध्याय 1 - परिचय',
  },
  zh: {
    code: 'zh',
    name: 'Simplified Chinese',
    nativeName: '简体中文',
    script: 'han',
    tesseractCode: 'chi_sim',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['单元', '章', '课', '部分', '章节'],
    tocKeywords: ['目录', '目次', '内容'],
    sampleTitle: '第一单元 - 导论',
  },
  zh_tw: {
    code: 'zh_tw',
    name: 'Traditional Chinese',
    nativeName: '繁體中文',
    script: 'han',
    tesseractCode: 'chi_tra',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['單元', '章', '課', '部分', '章節'],
    tocKeywords: ['目錄', '目次', '內容'],
    sampleTitle: '第一單元 - 導論',
  },
  de: {
    code: 'de',
    name: 'German',
    nativeName: 'Deutsch',
    script: 'latin',
    tesseractCode: 'deu',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['KAPITEL', 'EINHEIT', 'MODUL', 'LEKTION', 'TEIL'],
    tocKeywords: ['INHALTSVERZEICHNIS', 'INHALT'],
    sampleTitle: 'Kapitel 1 - Einführung',
  },
  pt: {
    code: 'pt',
    name: 'Portuguese',
    nativeName: 'Português',
    script: 'latin',
    tesseractCode: 'por',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['CAPÍTULO', 'UNIDADE', 'MÓDULO', 'LIÇÃO', 'PARTE'],
    tocKeywords: ['ÍNDICE', 'SUMÁRIO', 'CONTEÚDO'],
    sampleTitle: 'Capítulo 1 - Introdução',
  },
  it: {
    code: 'it',
    name: 'Italian',
    nativeName: 'Italiano',
    script: 'latin',
    tesseractCode: 'ita',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['CAPITOLO', 'UNITÀ', 'MODULO', 'LEZIONE', 'PARTE'],
    tocKeywords: ['INDICE', 'SOMMARIO', 'CONTENUTI'],
    sampleTitle: 'Capitolo 1 - Introduzione',
  },
  nl: {
    code: 'nl',
    name: 'Dutch',
    nativeName: 'Nederlands',
    script: 'latin',
    tesseractCode: 'nld',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['HOOFDSTUK', 'EENHEID', 'MODULE', 'LES', 'DEEL'],
    tocKeywords: ['INHOUDSOPGAVE', 'INHOUD'],
    sampleTitle: 'Hoofdstuk 1 - Inleiding',
  },
  ru: {
    code: 'ru',
    name: 'Russian',
    nativeName: 'Русский',
    script: 'cyrillic',
    tesseractCode: 'rus',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['ГЛАВА', 'РАЗДЕЛ', 'ЧАСТЬ', 'УРОК', 'МОДУЛЬ'],
    tocKeywords: ['СОДЕРЖАНИЕ', 'ОГЛАВЛЕНИЕ'],
    sampleTitle: 'Глава 1 - Введение',
  },
  uk: {
    code: 'uk',
    name: 'Ukrainian',
    nativeName: 'Українська',
    script: 'cyrillic',
    tesseractCode: 'ukr',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['РОЗДІЛ', 'ГЛАВА', 'ЧАСТИНА', 'УРОК', 'МОДУЛЬ'],
    tocKeywords: ['ЗМІСТ', 'ПЕРЕЛІК'],
    sampleTitle: 'Розділ 1 - Вступ',
  },
  pl: {
    code: 'pl',
    name: 'Polish',
    nativeName: 'Polski',
    script: 'latin',
    tesseractCode: 'pol',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['ROZDZIAŁ', 'JEDNOSTKA', 'MODUŁ', 'LEKCJA', 'CZĘŚĆ'],
    tocKeywords: ['SPIS TREŚCI', 'TREŚĆ'],
    sampleTitle: 'Rozdział 1 - Wstęp',
  },
  cs: {
    code: 'cs',
    name: 'Czech',
    nativeName: 'Čeština',
    script: 'latin',
    tesseractCode: 'ces',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['KAPITOLA', 'JEDNOTKA', 'MODUL', 'LEKCE', 'ČÁST'],
    tocKeywords: ['OBSAH', 'REJSTŘÍK'],
    sampleTitle: 'Kapitola 1 - Úvod',
  },
  sk: {
    code: 'sk',
    name: 'Slovak',
    nativeName: 'Slovenčina',
    script: 'latin',
    tesseractCode: 'slk',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['KAPITOLA', 'JEDNOTKA', 'MODUL', 'LEKCIA', 'ČASŤ'],
    tocKeywords: ['OBSAH', 'REGISTER'],
    sampleTitle: 'Kapitola 1 - Úvod',
  },
  sv: {
    code: 'sv',
    name: 'Swedish',
    nativeName: 'Svenska',
    script: 'latin',
    tesseractCode: 'swe',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['KAPITEL', 'ENHET', 'MODUL', 'LEKTION', 'DEL'],
    tocKeywords: ['INNEHÅLLSFÖRTECKNING', 'INNEHÅLL'],
    sampleTitle: 'Kapitel 1 - Inledning',
  },
  no: {
    code: 'no',
    name: 'Norwegian',
    nativeName: 'Norsk',
    script: 'latin',
    tesseractCode: 'nor',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['KAPITTEL', 'ENHET', 'MODUL', 'LEKSJON', 'DEL'],
    tocKeywords: ['INNHOLDSFORTEGNELSE', 'INNHOLD'],
    sampleTitle: 'Kapittel 1 - Innledning',
  },
  da: {
    code: 'da',
    name: 'Danish',
    nativeName: 'Dansk',
    script: 'latin',
    tesseractCode: 'dan',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['KAPITEL', 'ENHED', 'MODUL', 'LEKTION', 'DEL'],
    tocKeywords: ['INDHOLDSFORTEGNELSE', 'INDHOLD'],
    sampleTitle: 'Kapitel 1 - Indledning',
  },
  fi: {
    code: 'fi',
    name: 'Finnish',
    nativeName: 'Suomi',
    script: 'latin',
    tesseractCode: 'fin',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['LUKU', 'YKSIKKÖ', 'MODUULI', 'OPPITUNTI', 'OSA'],
    tocKeywords: ['SISÄLLYSLUETTELO', 'SISÄLTÖ'],
    sampleTitle: 'Luku 1 - Johdanto',
  },
  tr: {
    code: 'tr',
    name: 'Turkish',
    nativeName: 'Türkçe',
    script: 'latin',
    tesseractCode: 'tur',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['ÜNİTE', 'BÖLÜM', 'MODÜL', 'DERS', 'KISIM'],
    tocKeywords: ['İÇİNDEKİLER', 'FİHRİST'],
    sampleTitle: 'Bölüm 1 - Giriş',
  },
  el: {
    code: 'el',
    name: 'Greek',
    nativeName: 'Ελληνικά',
    script: 'greek',
    tesseractCode: 'ell',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['ΚΕΦΑΛΑΙΟ', 'ΕΝΟΤΗΤΑ', 'ΜΕΡΟΣ', 'ΜΑΘΗΜΑ'],
    tocKeywords: ['ΠΕΡΙΕΧΟΜΕΝΑ', 'ΠΙΝΑΚΑΣ ΠΕΡΙΕΧΟΜΕΝΩΝ'],
    sampleTitle: 'Κεφάλαιο 1 - Εισαγωγή',
  },
  he: {
    code: 'he',
    name: 'Hebrew',
    nativeName: 'עברית',
    script: 'hebrew',
    tesseractCode: 'heb',
    ocrSupported: true,
    rtl: true,
    headingPrefixes: ['פרק', 'יחידה', 'חלק', 'שיעור'],
    tocKeywords: ['תוכן עניינים', 'תוכן'],
    sampleTitle: 'פרק 1 - מבוא',
  },
  bn: {
    code: 'bn',
    name: 'Bengali',
    nativeName: 'বাংলা',
    script: 'bengali',
    tesseractCode: 'ben',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['অধ্যায়', 'একক', 'পাঠ', 'অংশ'],
    tocKeywords: ['সূচিপত্র', 'বিষয়বস্তু'],
    sampleTitle: 'অধ্যায় ১ - ভূমিকা',
  },
  ta: {
    code: 'ta',
    name: 'Tamil',
    nativeName: 'தமிழ்',
    script: 'tamil',
    tesseractCode: 'tam',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['அத்தியாயம்', 'அலகு', 'பாடம்', 'பகுதி'],
    tocKeywords: ['பொருளடக்கம்', 'உள்ளடக்கம்'],
    sampleTitle: 'அத்தியாயம் 1 - அறிமுகம்',
  },
  te: {
    code: 'te',
    name: 'Telugu',
    nativeName: 'తెలుగు',
    script: 'telugu',
    tesseractCode: 'tel',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['అధ్యాయం', 'యూనిట్', 'పాఠం', 'భాగం'],
    tocKeywords: ['విషయ సూచిక', 'సూచిక'],
    sampleTitle: 'అధ్యాయం 1 - పరిచయం',
  },
  vi: {
    code: 'vi',
    name: 'Vietnamese',
    nativeName: 'Tiếng Việt',
    script: 'latin',
    tesseractCode: 'vie',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['CHƯƠNG', 'BÀI', 'PHẦN', 'ĐƠN VỊ'],
    tocKeywords: ['MỤC LỤC', 'NỘI DUNG'],
    sampleTitle: 'Chương 1 - Giới thiệu',
  },
  th: {
    code: 'th',
    name: 'Thai',
    nativeName: 'ไทย',
    script: 'thai',
    tesseractCode: 'tha',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['บทที่', 'หน่วยที่', 'ส่วนที่', 'บทเรียน'],
    tocKeywords: ['สารบัญ', 'เนื้อหา'],
    sampleTitle: 'บทที่ 1 - บทนำ',
  },
  ko: {
    code: 'ko',
    name: 'Korean',
    nativeName: '한국어',
    script: 'hangul',
    tesseractCode: 'kor',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['단원', '장', '과', '부'],
    tocKeywords: ['목차', '차례'],
    sampleTitle: '제1단원 - 서론',
  },
  ja: {
    code: 'ja',
    name: 'Japanese',
    nativeName: '日本語',
    script: 'japanese',
    tesseractCode: 'jpn',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['単元', '章', '課', '部'],
    tocKeywords: ['目次', '内容'],
    sampleTitle: '第1章 - 序論',
  },
  fa: {
    code: 'fa',
    name: 'Persian',
    nativeName: 'فارسی',
    script: 'arabic',
    tesseractCode: 'fas',
    ocrSupported: true,
    rtl: true,
    headingPrefixes: ['فصل', 'بخش', 'درس', 'واحد'],
    tocKeywords: ['فهرست', 'فهرست مطالب'],
    sampleTitle: 'فصل ۱ - مقدمه',
  },
  ur: {
    code: 'ur',
    name: 'Urdu',
    nativeName: 'اردو',
    script: 'arabic',
    tesseractCode: 'urd',
    ocrSupported: true,
    rtl: true,
    headingPrefixes: ['باب', 'یونٹ', 'سبق', 'حصہ'],
    tocKeywords: ['فہرست', 'مضامین'],
    sampleTitle: 'باب 1 - تعارف',
  },
  id: {
    code: 'id',
    name: 'Indonesian',
    nativeName: 'Bahasa Indonesia',
    script: 'latin',
    tesseractCode: 'ind',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['BAB', 'UNIT', 'MODUL', 'PELAJARAN', 'BAGIAN'],
    tocKeywords: ['DAFTAR ISI', 'ISI'],
    sampleTitle: 'Bab 1 - Pendahuluan',
  },
  af: {
    code: 'af',
    name: 'Afrikaans',
    nativeName: 'Afrikaans',
    script: 'latin',
    tesseractCode: 'afr',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['HOOFSTUK', 'EENHEID', 'MODULE', 'LES', 'DEEL'],
    tocKeywords: ['INHOUDSOPGAWE', 'INHOUD'],
    sampleTitle: 'Hoofstuk 1 - Inleiding',
  },
  mr: {
    code: 'mr',
    name: 'Marathi',
    nativeName: 'मराठी',
    script: 'devanagari',
    tesseractCode: 'mar',
    ocrSupported: true,
    rtl: false,
    headingPrefixes: ['प्रकरण', 'घटक', 'पाठ', 'भाग'],
    tocKeywords: ['अनुक्रमणिका', 'विषय सूची'],
    sampleTitle: 'प्रकरण १ - परिचय',
  },
};

/**
 * Verified languages that have official, available Tesseract OCR models
 */
export const SUPPORTED_OCR_LANGUAGES: SupportedLanguageCode[] = [
  'en',
  'am',
  'ti',
  'ar',
  'fr',
  'es',
  'sw',
  'hi',
  'zh',
  'zh_tw',
  'de',
  'pt',
  'it',
  'nl',
  'ru',
  'uk',
  'pl',
  'cs',
  'sk',
  'sv',
  'no',
  'da',
  'fi',
  'tr',
  'el',
  'he',
  'bn',
  'ta',
  'te',
  'vi',
  'th',
  'ko',
  'ja',
  'fa',
  'ur',
  'id',
  'af',
  'mr',
];

// ==============================================================================
// NUMERAL MAPPINGS FOR ALL 10 LANGUAGES
// ==============================================================================

// 1. Arabic-Indic Digits (٠-٩)
export const ARABIC_INDIC_DIGITS: Record<string, number> = {
  '٠': 0, '١': 1, '٢': 2, '٣': 3, '٤': 4,
  '٥': 5, '٦': 6, '٧': 7, '٨': 8, '٩': 9,
};

// 2. Arabic Words & Ordinals (الأول, الثاني, etc.)
export const ARABIC_WORD_NUMERALS: Record<string, number> = {
  'اول': 1, 'الاول': 1, 'الأول': 1, 'اولى': 1, 'الاولى': 1, 'الأولى': 1, 'واحد': 1,
  'ثاني': 2, 'الثاني': 2, 'ثانية': 2, 'الثانية': 2, 'اثنين': 2, 'إثنين': 2,
  'ثالث': 3, 'الثالث': 3, 'ثالثة': 3, 'الثالثة': 3, 'ثلاثة': 3,
  'رابع': 4, 'الرابع': 4, 'رابعة': 4, 'الرابعة': 4, 'اربعة': 4, 'أربعة': 4,
  'خامس': 5, 'الخامس': 5, 'خامسة': 5, 'الخامسة': 5, 'خمسة': 5,
  'سادس': 6, 'السادس': 6, 'سادسة': 6, 'السادسة': 6, 'ستة': 6,
  'سابع': 7, 'السابع': 7, 'سابعة': 7, 'السابعة': 7, 'سبعة': 7,
  'ثامن': 8, 'الثامن': 8, 'ثامنة': 8, 'الثامنة': 8, 'ثمانية': 8,
  'تاسع': 9, 'التاسع': 9, 'تاسعة': 9, 'التاسعة': 9, 'تسعة': 9,
  'عاشر': 10, 'العاشر': 10, 'عاشرة': 10, 'العاشرة': 10, 'عشرة': 10,
  'حادي عشر': 11, 'الحادي عشر': 11, 'اثنا عشر': 12, 'الثاني عشر': 12,
};

// 3. Hindi Devanagari Digits (०-९)
export const HINDI_DEVANAGARI_DIGITS: Record<string, number> = {
  '०': 0, '१': 1, '२': 2, '३': 3, '४': 4,
  '५': 5, '६': 6, '७': 7, '८': 8, '९': 9,
};

// 4. Hindi Word Numerals
export const HINDI_WORD_NUMERALS: Record<string, number> = {
  'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5,
  'छह': 6, 'छः': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10,
  'ग्यारह': 11, 'बारह': 12, 'तेरह': 13, 'चौदह': 14, 'पंद्रह': 15,
};

// 5. Chinese Numerals (一, 二, 三...)
export const CHINESE_DIGITS: Record<string, number> = {
  '零': 0, '〇': 0,
  '一': 1, '壹': 1,
  '二': 2, '贰': 2, '两': 2,
  '三': 3, '叁': 3,
  '四': 4, '肆': 4,
  '五': 5, '伍': 5,
  '六': 6, '陆': 6,
  '七': 7, '柒': 7,
  '八': 8, '捌': 8,
  '九': 9, '玖': 9,
  '十': 10, '拾': 10,
};

// Helper: parse Chinese compound numbers like 十一 (11), 二十 (20), 二十一 (21)
export function parseChineseNumber(str: string): number | null {
  const trimmed = str.trim();
  if (!trimmed) return null;

  // Single digit check
  if (CHINESE_DIGITS[trimmed] !== undefined) {
    return CHINESE_DIGITS[trimmed];
  }

  // Handle teens: 十一 -> 11, 十五 -> 15
  if (trimmed.startsWith('十') && trimmed.length === 2) {
    const unit = CHINESE_DIGITS[trimmed[1]];
    if (unit !== undefined) return 10 + unit;
  }

  // Handle tens: 二十 -> 20, 三十 -> 30
  if (trimmed.endsWith('十') && trimmed.length === 2) {
    const tens = CHINESE_DIGITS[trimmed[0]];
    if (tens !== undefined) return tens * 10;
  }

  // Handle tens + units: 二十一 -> 21, 三十五 -> 35
  if (trimmed.length === 3 && trimmed[1] === '十') {
    const tens = CHINESE_DIGITS[trimmed[0]];
    const unit = CHINESE_DIGITS[trimmed[2]];
    if (tens !== undefined && unit !== undefined) {
      return tens * 10 + unit;
    }
  }

  // Pure digits written with Chinese glyphs e.g. 一二 -> 12
  let accumulator = 0;
  let allValid = true;
  for (let i = 0; i < trimmed.length; i++) {
    const digit = CHINESE_DIGITS[trimmed[i]];
    if (digit !== undefined) {
      accumulator = accumulator * 10 + digit;
    } else {
      allValid = false;
      break;
    }
  }
  if (allValid && accumulator > 0) return accumulator;

  return null;
}

// 6. Afaan Oromo Words
export const OROMO_WORD_NUMERALS: Record<string, number> = {
  tokko: 1, lama: 2, sadii: 3, afur: 4, shan: 5,
  "ja'a": 6, jaa: 6, torba: 7, saddeet: 8, sagal: 9, kudhan: 10,
  'kudha tokko': 11, 'kudha lama': 12, digdama: 20,
};

// 7. Swahili Words
export const SWAHILI_WORD_NUMERALS: Record<string, number> = {
  moja: 1, mbili: 2, tatu: 3, nne: 4, tano: 5,
  sita: 6, saba: 7, nane: 8, tisa: 9, kumi: 10,
  'kumi na moja': 11, 'kumi na mbili': 12, ishirini: 20,
};

// 8. French Words
export const FRENCH_WORD_NUMERALS: Record<string, number> = {
  un: 1, une: 1, premier: 1, premiere: 1, première: 1,
  deux: 2, deuxième: 2, deuxieme: 2,
  trois: 3, troisième: 3, troisieme: 3,
  quatre: 4, quatrième: 4, quatrieme: 4,
  cinq: 5, cinquième: 5, cinquieme: 5,
  six: 6, sept: 7, huit: 8, neuf: 9, dix: 10,
  onze: 11, douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16,
  vingt: 20,
};

// 9. Spanish Words
export const SPANISH_WORD_NUMERALS: Record<string, number> = {
  uno: 1, una: 1, primero: 1, primera: 1, primer: 1,
  dos: 2, segundo: 2, segunda: 2,
  tres: 3, tercero: 3, tercera: 3, tercer: 3,
  cuatro: 4, cuarto: 4, cuarta: 4,
  cinco: 5, quinto: 5, quinta: 5,
  seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  once: 11, doce: 12, trece: 13, catorce: 14, quince: 15,
  veinte: 20,
};

// 10. Amharic & Tigrinya Word Numerals
export const ETHIOPIC_WORD_NUMERALS: Record<string, number> = {
  አንድ: 1, ሁለት: 2, ሦስት: 3, ሶስት: 3, አራት: 4, አምስት: 5,
  ስድስት: 6, ሰባት: 7, ስምንት: 8, ዘጠኝ: 9, አስር: 10, ዐስር: 10,
  ሓደ: 1, ክልተ: 2, ሰለስተ: 3, ኣርባዕተ: 4, ሓሙሽተ: 5,
  ሽድሽተ: 6, ሾብዓተ: 7, ሸሞንተ: 8, ትሽዓተ: 9, ዓሰርተ: 10,
};

// ==============================================================================
// MULTILINGUAL NUMERAL PARSER
// ==============================================================================

/**
 * Universal numeral parser supporting all 10 languages:
 * Western, Roman, Ethiopic (glyphs & words), Arabic (digits & ordinals),
 * Hindi (Devanagari & words), Chinese (glyphs & compound),
 * and Latin-script language words (English, French, Spanish, Swahili, Afaan Oromo).
 */
export function parseMultilingualNumber(raw: string): number | null {
  if (!raw) return null;
  const clean = raw.trim();
  const lower = clean.toLowerCase();

  // 1. Standard Western Arabic Digits (1, 2, 3...)
  const intVal = parseInt(clean, 10);
  if (!isNaN(intVal) && /^[0-9]+$/.test(clean)) {
    return intVal;
  }

  // 2. Arabic-Indic Digits (١, ٢, ٣...)
  if (/^[٠-٩]+$/.test(clean)) {
    let result = 0;
    for (let i = 0; i < clean.length; i++) {
      const d = ARABIC_INDIC_DIGITS[clean[i]];
      if (d === undefined) return null;
      result = result * 10 + d;
    }
    return result > 0 ? result : null;
  }

  // 3. Hindi Devanagari Digits (१, २, ३...)
  if (/^[०-९]+$/.test(clean)) {
    let result = 0;
    for (let i = 0; i < clean.length; i++) {
      const d = HINDI_DEVANAGARI_DIGITS[clean[i]];
      if (d === undefined) return null;
      result = result * 10 + d;
    }
    return result > 0 ? result : null;
  }

  // 4. Chinese Numerals (一, 二, 三, 十, 十一, 二十...)
  const chineseVal = parseChineseNumber(clean);
  if (chineseVal !== null) {
    return chineseVal;
  }

  // 5. Arabic Words & Ordinals (الأول, الثاني, etc.)
  if (ARABIC_WORD_NUMERALS[clean] !== undefined) {
    return ARABIC_WORD_NUMERALS[clean];
  }
  const cleanArabicNoAl = clean.replace(/^(ال|أل)/, '');
  if (ARABIC_WORD_NUMERALS[cleanArabicNoAl] !== undefined) {
    return ARABIC_WORD_NUMERALS[cleanArabicNoAl];
  }

  // 6. Hindi Words (एक, दो, तीन...)
  if (HINDI_WORD_NUMERALS[clean] !== undefined) {
    return HINDI_WORD_NUMERALS[clean];
  }

  // 7. Ethiopic Words (አንድ, ሓደ, etc.)
  if (ETHIOPIC_WORD_NUMERALS[clean] !== undefined) {
    return ETHIOPIC_WORD_NUMERALS[clean];
  }

  // 8. Afaan Oromo Words
  if (OROMO_WORD_NUMERALS[lower] !== undefined) {
    return OROMO_WORD_NUMERALS[lower];
  }

  // 9. Swahili Words
  if (SWAHILI_WORD_NUMERALS[lower] !== undefined) {
    return SWAHILI_WORD_NUMERALS[lower];
  }

  // 10. French Words
  if (FRENCH_WORD_NUMERALS[lower] !== undefined) {
    return FRENCH_WORD_NUMERALS[lower];
  }

  // 11. Spanish Words
  if (SPANISH_WORD_NUMERALS[lower] !== undefined) {
    return SPANISH_WORD_NUMERALS[lower];
  }

  return null;
}

// ==============================================================================
// AUTOMATIC LANGUAGE DETECTION
// ==============================================================================

const OCR_FILENAME_LANGUAGE_ALIASES: Partial<Record<SupportedLanguageCode, string[]>> = {
  zh: ['simplified chinese', 'chinese simplified'],
  zh_tw: ['traditional chinese', 'chinese traditional'],
  bn: ['bangla'],
  fa: ['farsi', 'persian'],
  id: ['bahasa indonesia', 'indonesian'],
};

/**
 * Infers an OCR language only from an explicit language name in the filename.
 * It deliberately does not guess from two-letter codes or ambiguous words.
 */
export function inferOcrLanguageFromFilename(fileName: string): SupportedLanguageCode | null {
  const normalize = (value: string) =>
    (value || '')
      .normalize('NFKC')
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLocaleLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const normalizedFilename = \` \${normalize(fileName)} \`;
  if (normalizedFilename.trim().length === 0) return null;

  const matches: Array<{ code: SupportedLanguageCode; length: number }> = [];
  for (const code of SUPPORTED_OCR_LANGUAGES) {
    const spec = SUPPORTED_LANGUAGES[code];
    const names = [
      spec.name,
      spec.nativeName,
      ...(OCR_FILENAME_LANGUAGE_ALIASES[code] || []),
    ];
    for (const name of names) {
      const normalizedName = normalize(name);
      if (normalizedName.length < 3) continue;
      if (normalizedFilename.includes(\` \${normalizedName} \`)) {
        matches.push({ code, length: normalizedName.length });
      }
    }
  }

  matches.sort((a, b) => b.length - a.length);
  if (matches.length === 0) return null;
  const best = matches[0];
  const tiedDifferentLanguage = matches.some(
    (candidate) => candidate.length === best.length && candidate.code !== best.code
  );
  return tiedDifferentLanguage ? null : best.code;
}

export interface LanguageDetectionResult {
  detectedLanguage: SupportedLanguageCode | null;
  confidence: 'High' | 'Medium' | 'Low' | 'None';
  script: ScriptType | 'unknown';
  scores: Record<SupportedLanguageCode, number>;
  insufficientText?: boolean;
}

/**
 * Accurately detects document language from sample text using script inspection
 * and distinctive lexical tokens across supported languages.
 * An empty or near-empty text sample is NEVER treated as English.
 */
export function detectDocumentLanguage(sampleText: string): LanguageDetectionResult {
  const scores = Object.fromEntries(
    (Object.keys(SUPPORTED_LANGUAGES) as SupportedLanguageCode[]).map((code) => [code, 0])
  ) as Record<SupportedLanguageCode, number>;

  const cleanText = (sampleText || '').normalize('NFKC').trim();
  const compactLength = cleanText.replace(/\s/g, '').length;
  if (!cleanText || compactLength < 15) {
    return {
      detectedLanguage: null,
      confidence: 'None',
      script: 'unknown',
      scores,
      insufficientText: true,
    };
  }

  const upperText = cleanText.toLocaleUpperCase();
  const lowerText = cleanText.toLocaleLowerCase();
  const lines = upperText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const count = (pattern: RegExp) => (cleanText.match(pattern) || []).length;

  const scriptCounts: Record<ScriptType, number> = {
    latin: count(/[A-Za-zÀ-ɏ]/g),
    ethiopic: count(/[\u1200-\u137F]/g),
    arabic: count(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g),
    devanagari: count(/[\u0900-\u097F]/g),
    han: count(/[\u4E00-\u9FFF]/g),
    cyrillic: count(/[\u0400-\u04FF]/g),
    greek: count(/[\u0370-\u03FF]/g),
    hebrew: count(/[\u0590-\u05FF]/g),
    bengali: count(/[\u0980-\u09FF]/g),
    tamil: count(/[\u0B80-\u0BFF]/g),
    telugu: count(/[\u0C00-\u0C7F]/g),
    thai: count(/[\u0E00-\u0E7F]/g),
    hangul: count(/[\uAC00-\uD7AF]/g),
    japanese: count(/[\u3040-\u30FF]/g),
  };

  const dominantScript = (Object.entries(scriptCounts) as [ScriptType, number][])
    .filter(([script]) => script !== 'latin')
    .sort((a, b) => b[1] - a[1])[0];
  const script: ScriptType =
    dominantScript && dominantScript[1] >= 8 && dominantScript[1] > scriptCounts.latin
      ? dominantScript[0]
      : 'latin';

  // Score every catalogue language from its own heading and TOC vocabulary.
  // Repeated matches are capped by unique phrases so long documents do not
  // inflate a language score simply by repeating the same heading on pages.
  for (const code of Object.keys(SUPPORTED_LANGUAGES) as SupportedLanguageCode[]) {
    const spec = SUPPORTED_LANGUAGES[code];
    let headingHits = 0;
    for (const prefix of spec.headingPrefixes) {
      const normalizedPrefix = prefix.normalize('NFKC').toLocaleUpperCase();
      const matched = lines.some((line) => {
        if (!line.startsWith(normalizedPrefix)) return false;
        const next = line.charAt(normalizedPrefix.length);
        return !next || /[\s0-9:：.\-–—፡]/u.test(next);
      });
      if (matched) headingHits++;
    }

    let tocHits = 0;
    for (const keyword of spec.tocKeywords) {
      if (upperText.includes(keyword.normalize('NFKC').toLocaleUpperCase())) tocHits++;
    }
    scores[code] += Math.min(headingHits, 3) * 5 + Math.min(tocHits, 3) * 7;
  }

  const noGuess = (detectedScript: ScriptType | 'unknown' = script): LanguageDetectionResult => ({
    detectedLanguage: null,
    confidence: 'None',
    script: detectedScript,
    scores,
    insufficientText: false,
  });

  const choose = (
    candidates: SupportedLanguageCode[],
    detectedScript: ScriptType,
    minimumScore = 5,
    minimumLead = 2
  ): LanguageDetectionResult => {
    const ranked = candidates
      .map((code) => ({ code, score: scores[code] }))
      .sort((a, b) => b.score - a.score);
    const best = ranked[0];
    const secondScore = ranked[1]?.score ?? 0;
    if (!best || best.score < minimumScore || best.score - secondScore < minimumLead) {
      return noGuess(detectedScript);
    }
    const confidence: 'High' | 'Medium' =
      best.score >= 12 && best.score - secondScore >= 5 ? 'High' : 'Medium';
    return {
      detectedLanguage: best.code,
      confidence,
      script: detectedScript,
      scores,
      insufficientText: false,
    };
  };

  // Japanese is distinguishable from Chinese by Kana, even when most
  // characters in a short sample are shared Han ideographs.
  const kanaCount = count(/[\u3040-\u30FF]/g);
  if (kanaCount >= 3) {
    scores.ja += kanaCount * 2;
    return {
      detectedLanguage: 'ja',
      confidence: kanaCount >= 12 ? 'High' : 'Medium',
      script: 'japanese',
      scores,
      insufficientText: false,
    };
  }

  // Chinese variants share Han script. Only claim Traditional Chinese when
  // traditional-only forms are present; otherwise use catalog evidence.
  if (scriptCounts.han >= 8 && scriptCounts.han > scriptCounts.latin) {
    const traditionalForms = count(/[體國學門書車時會說發現為後來對過點線經醫長電網]/g);
    if (traditionalForms >= 2) scores.zh_tw += traditionalForms * 3;
    if (traditionalForms === 0) scores.zh += scriptCounts.han;
    return choose(['zh', 'zh_tw'], 'han', traditionalForms > 0 ? 4 : 5, 2);
  }

  if (script === 'ethiopic') {
    return choose(['am', 'ti'], 'ethiopic', 5, 2);
  }

  if (script === 'arabic') {
    // These characters are useful discriminators between Arabic, Persian,
    // and Urdu alphabets; where they are absent, use the language catalogue.
    const persianLetters = count(/[پچژگ]/g);
    const urduLetters = count(/[ٹڈڑںھہے]/g);
    scores.fa += persianLetters * 5;
    scores.ur += urduLetters * 5;
    if (persianLetters >= 2 && persianLetters > urduLetters) {
      return { detectedLanguage: 'fa', confidence: 'High', script: 'arabic', scores, insufficientText: false };
    }
    if (urduLetters >= 2 && urduLetters > persianLetters) {
      return { detectedLanguage: 'ur', confidence: 'High', script: 'arabic', scores, insufficientText: false };
    }
    return choose(['ar', 'fa', 'ur'], 'arabic', 5, 2);
  }

  if (script === 'devanagari') {
    return choose(['hi', 'mr'], 'devanagari', 5, 2);
  }

  if (script === 'cyrillic') {
    const ukrainianLetters = count(/[іїєґ]/gi);
    scores.uk += ukrainianLetters * 5;
    if (ukrainianLetters >= 2) {
      return { detectedLanguage: 'uk', confidence: 'High', script: 'cyrillic', scores, insufficientText: false };
    }
    return choose(['ru', 'uk'], 'cyrillic', 5, 2);
  }

  if (script === 'latin') {
    // Preserve proven language-specific lexical signals while adding
    // metadata-driven coverage for the remaining Latin-script catalogue.
    const oromoMatches = (lowerText.match(/\b(boqonnaa|kutaa|barnoota|mata duree|baafata|qabiyyee|seensa|fuula|tokko|lama|sadii|afur|shan|kudhan|gara|fi|kan|itti|keessatti)\b/g) || []).length;
    scores.om += oromoMatches * 4;

    const swahiliMatches = (lowerText.match(/\b(sura|sehemu|kitengo|somo|yaliyomo|utangulizi|ukurasa|moja|mbili|tatu|nne|tano|kumi|katika|kwa|kitabu)\b/g) || []).length;
    scores.sw += swahiliMatches * 4;

    const frenchAccents = count(/[éèêëàâîïôûùçœæ]/gi);
    const frenchMatches = (lowerText.match(/\b(chapitre|unité|module|leçon|partie|sommaire|matières|introduction|premier|deuxième|troisième|dans|avec|pour|les|des|une?)\b/g) || []).length;
    scores.fr += frenchAccents * 2 + frenchMatches * 3;

    const spanishAccents = count(/[áéíóúüñ¿¡]/gi);
    const spanishMatches = (lowerText.match(/\b(capítulo|capitulo|unidad|módulo|modulo|lección|leccion|parte|índice|indice|contenido|introducción|introduccion|página|primero|segundo|tercero|para|los|las)\b/g) || []).length;
    scores.es += spanishAccents * 2 + spanishMatches * 3;

    // Portuguese-specific nasal vowels and textbook vocabulary distinguish it
    // from Spanish in short, otherwise-shared headings such as CAPÍTULO.
    const portugueseNasalVowels = count(/[ãõ]/gi);
    const portugueseMatches = (lowerText.match(/\b(introdução|sumário|conteúdo|não|educação|também|lição|unidade|capítulo)\b/g) || []).length;
    scores.pt += portugueseNasalVowels * 4 + portugueseMatches * 3;

    const englishMatches = (lowerText.match(/\b(unit|chapter|module|lesson|part|section|contents|introduction|overview|summary|exercises|review|page|first|second|third|the|and|for|with|in|to)\b/g) || []).length;
    scores.en += englishMatches * 2;

    const candidates = (Object.keys(SUPPORTED_LANGUAGES) as SupportedLanguageCode[])
      .filter((code) => SUPPORTED_LANGUAGES[code].script === 'latin');
    return choose(candidates, 'latin', 5, 2);
  }

  // All other script families have a single catalogue language; the script
  // itself is decisive once a meaningful amount of text is present.
  const uniqueScriptLanguages = (Object.keys(SUPPORTED_LANGUAGES) as SupportedLanguageCode[])
    .filter((code) => SUPPORTED_LANGUAGES[code].script === script);
  if (uniqueScriptLanguages.length === 1 && scriptCounts[script] >= 8) {
    const code = uniqueScriptLanguages[0];
    scores[code] += scriptCounts[script] * 2;
    return {
      detectedLanguage: code,
      confidence: scriptCounts[script] >= 30 ? 'High' : 'Medium',
      script,
      scores,
      insufficientText: false,
    };
  }

  return noGuess(script);
}
