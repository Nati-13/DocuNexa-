import { DetectedPart, ConfidenceLevel, PageTextData } from '@/types';
import { DocumentSection } from '@/types/structure';
import {
  parseMultilingualNumber,
  SUPPORTED_LANGUAGES,
} from './multilingual';

// Map of word numbers to integers
const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
};

const ROMAN_NUMERALS: Record<string, number> = {
  i: 1,
  ii: 2,
  iii: 3,
  iv: 4,
  v: 5,
  vi: 6,
  vii: 7,
  viii: 8,
  ix: 9,
  x: 10,
  xi: 11,
  xii: 12,
  xiii: 13,
  xiv: 14,
  xv: 15,
  xvi: 16,
  xvii: 17,
  xviii: 18,
  xix: 19,
  xx: 20,
};

export const ETHIOPIC_NUMERALS: Record<string, number> = {
  '፩': 1,
  '፪': 2,
  '፫': 3,
  '፬': 4,
  '፭': 5,
  '፮': 6,
  '፯': 7,
  '፰': 8,
  '፱': 9,
  '፲': 10,
  '፲፩': 11,
  '፲፪': 12,
  '፲፫': 13,
  '፲፬': 14,
  '፲፭': 15,
  '፲፮': 16,
  '፲፯': 17,
  '፲፰': 18,
  '፲፱': 19,
  '፳': 20,
  '፴': 30,
  '፵': 40,
  '፶': 50,
};

export type HeadingHierarchyLevel = 1 | 2 | 3;

/**
 * The language catalogue is the source of truth for localized heading
 * vocabulary. Unknown catalogue prefixes default to Level 2 so they cannot
 * silently create a top-level PDF boundary without an explicit classification.
 */
const CATALOG_LEVEL1_BY_LANGUAGE: Record<string, string[]> = {
  en: ['UNIT', 'CHAPTER', 'MODULE'],
  am: ['ምዕራፍ', 'አሃድ'],
  om: ['BOQONNAA'],
  ti: ['ምዕራፍ'],
  ar: ['الوحدة', 'وحدة', 'الفصل', 'فصل', 'الباب', 'باب'],
  fr: ['CHAPITRE', 'UNITÉ'],
  es: ['CAPÍTULO', 'CAPITULO', 'UNIDAD', 'MÓDULO', 'MODULO'],
  sw: ['SURA', 'KITENGO'],
  hi: ['इकाई', 'अध्याय'],
  zh: ['单元', '章'],
  zh_tw: ['單元', '章'],
  de: ['KAPITEL', 'EINHEIT', 'MODUL', 'TEIL'],
  pt: ['CAPÍTULO', 'UNIDADE', 'MÓDULO', 'MODULO', 'PARTE'],
  it: ['CAPITOLO', 'UNITÀ', 'MODULO', 'PARTE'],
  nl: ['HOOFDSTUK', 'EENHEID', 'MODULE', 'DEEL'],
  ru: ['ГЛАВА', 'ЧАСТЬ', 'МОДУЛЬ'],
  uk: ['РОЗДІЛ', 'ГЛАВА', 'ЧАСТИНА'],
  pl: ['ROZDZIAŁ', 'JEDNOSTKA', 'MODUŁ', 'CZĘŚĆ'],
  cs: ['KAPITOLA', 'JEDNOTKA', 'MODUL', 'ČÁST'],
  sk: ['KAPITOLA', 'JEDNOTKA', 'MODUL', 'ČASŤ'],
  sv: ['KAPITEL', 'ENHET', 'MODUL', 'DEL'],
  no: ['KAPITTEL', 'ENHET', 'MODUL', 'DEL'],
  da: ['KAPITEL', 'ENHED', 'MODUL', 'DEL'],
  fi: ['LUKU', 'YKSIKKÖ', 'MODUULI', 'OSA'],
  tr: ['ÜNİTE', 'BÖLÜM', 'MODÜL', 'KISIM'],
  el: ['ΚΕΦΑΛΑΙΟ', 'ΕΝΟΤΗΤΑ', 'ΜΕΡΟΣ'],
  he: ['פרק', 'יחידה', 'חלק'],
  bn: ['অধ্যায়', 'একক', 'অংশ'],
  ta: ['அத்தியாயம்', 'அலகு', 'பகுதி'],
  te: ['అధ్యాయం', 'యూనిట్', 'భాగం'],
  vi: ['CHƯƠNG', 'PHẦN', 'ĐƠN VỊ'],
  th: ['บทที่', 'หน่วยที่', 'ส่วนที่'],
  ko: ['단원', '장', '부'],
  ja: ['単元', '章', '部'],
  fa: ['فصل', 'بخش', 'واحد'],
  ur: ['باب', 'یونٹ', 'حصہ'],
  id: ['BAB', 'UNIT', 'MODUL', 'BAGIAN'],
  af: ['HOOFSTUK', 'EENHEID', 'MODULE', 'DEEL'],
  mr: ['प्रकरण', 'घटक', 'भाग'],
};

const escapeHeadingPrefix = (value: string): string =>
  value.replace(/\s+/g, '\\s+');

const catalogEntries = Object.values(SUPPORTED_LANGUAGES).flatMap((spec) => spec.headingPrefixes);
const catalogPrefixes = Array.from(new Set(catalogEntries));
const catalogLevel1Prefixes = Array.from(
  new Set(Object.values(CATALOG_LEVEL1_BY_LANGUAGE).flat())
);
const catalogLevel1Set = new Set(catalogLevel1Prefixes.map((value) => value.toLocaleUpperCase()));
const catalogLevel2Prefixes = catalogPrefixes.filter(
  (value) => !catalogLevel1Set.has(value.toLocaleUpperCase())
);

/** Level 1 prefixes may create separate PDF outputs. */
export const LEVEL1_PREFIXES = [
  'UNIT|CHAPTER|MODULE',
  'ምዕራፍ|አሃድ|ክፍሊ',
  'BOQONNAA',
  'الوحدة|وحدة|الفصل|فصل|الباب|باب',
  'CHAPITRE|UNITÉ|UNITE|CAPÍTULO|CAPITULO|UNIDAD|MÓDULO|MODULO',
  'SURA|KITENGO',
  'इकाई|अध्याय',
  '单元|章',
  ...catalogLevel1Prefixes.map(escapeHeadingPrefix),
].join('|');

/** Level 2 headings are retained for hierarchy but do not cut the top-level document. */
export const LEVEL2_PREFIXES = [
  'SECTION|SUBSECTION|TOPIC|SUBTOPIC|LESSON|PART',
  'ክፍል|ትምህርት|ርዕስ|ትምህርቲ|ኣርእስቲ',
  'KUTAA|BARNOOTA|MATA\\s+DUREE',
  'الدرس|درس|الجزء|جزء',
  'LEÇON|LECON|PARTIE|LECCIÓN|LECCION|PARTE',
  'SEHEMU|SOMO',
  'पाठ|भाग|खण्ड',
  '课|部分|节|章节',
  ...catalogLevel2Prefixes.map(escapeHeadingPrefix),
].join('|');

export const HEADING_PREFIXES = `(?:${LEVEL1_PREFIXES}|${LEVEL2_PREFIXES})`;

export const HEADING_NUMBERS =
  '[0-9]{1,4}|[IVXLCDM]{1,6}|[፩-፳]+|[٠-٩]+|[०-९]+|[一二三四五六七八九十百]+|' +
  'ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|ELEVEN|TWELVE|THIRTEEN|FOURTEEN|FIFTEEN|SIXTEEN|SEVENTEEN|EIGHTEEN|NINETEEN|TWENTY|' +
  'الأول|الأولى|الثاني|الثانية|الثالث|الثالثة|الرابع|الرابعة|الخامس|الخامسة|السادس|السادسة|السابع|السابعة|الثامن|الثامنة|التاسع|التاسعة|العاشر|العاشرة|' +
  'واحد|اثنين|ثلاثة|اربعة|أربعة|خمسة|ستة|سبعة|ثمانية|تسعة|عشرة|' +
  'एक|दो|तीन|चार|पांच|पाँच|छह|छः|सात|आठ|नौ|दस|' +
  'አንድ|ሁለት|ሦስት|ሶስት|አራት|አምስት|ስድስት|ሰባት|ስምንት|ዘጠኝ|አስር|' +
  'ሓደ|ክልተ|ሰለስተ|ኣርባዕተ|ሓሙሽተ|ሽድሽተ|ሾብዓተ|ሸሞንተ|ትሽዓተ|ዓሰርተ|' +
  'TOKKO|LAMA|SADII|AFUR|SHAN|JA\'A|TORBA|SADDEET|SAGAL|KUDHAN|' +
  'MOJA|MBILI|TATU|NNE|TANO|SITA|SABA|NANE|TISA|KUMI|' +
  'UN|UNE|DEUX|TROIS|QUATRE|CINQ|SIX|SEPT|HUIT|NEUF|DIX|' +
  'UNO|UNA|DOS|TRES|CUATRO|CINCO|SEIS|SIETE|OCHO|NUEVE|DIEZ';

export interface RawHeadingMatch {
  pageNumber: number;
  prefix: string; // e.g., 'UNIT', 'Chapter', 'Module', 'Lesson'
  numberValue: number;
  numberRaw: string; // e.g., '1', 'ONE', 'I'
  title: string;
  confidence: ConfidenceLevel;
  matchedLine: string;
  lineIndex: number;
  source: 'heading' | 'toc';
  level: HeadingHierarchyLevel;
}

export interface TocEntry {
  prefix: string;
  numberValue: number;
  numberRaw: string;
  title: string;
  /** Printed page number from the TOC, omitted when OCR lost it. */
  printedPage?: number;
  /** True when inferred from a child section or omitted because OCR lost it. */
  pageNumberInferred?: boolean;
  matchedLine: string;
  sourcePageNumber: number;
  level: HeadingHierarchyLevel;
}

/**
 * Classifies a heading prefix into Level 1 (top-level unit/chapter) or Level 2 (section/topic).
 */
export function classifyHeadingPrefix(prefix: string): HeadingHierarchyLevel {
  const clean = prefix.trim();
  const level1Regex = new RegExp(`^(?:${LEVEL1_PREFIXES})$`, 'i');
  if (level1Regex.test(clean)) return 1;
  return 2;
}

/**
 * Pre-compiled regular expressions for exercise and assessment detection.
 * Compiled once at module load to avoid thousands of RegExp object allocations per document,
 * and carefully structured without nested quantifiers to guarantee linear O(N) evaluation
 * with zero catastrophic backtracking (ReDoS).
 */
const EXERCISE_END = '(?:\\b|$|\\s|[:.\\-–—፡፤：、，?？])';

const REVIEW_EXERCISE_PATTERN = new RegExp(
  '^(?:(?:UNIT|CHAPTER|MODULE)\\s+[0-9IVXLCDM]+\\s*[:.\\-–—\\s]*)?(?:REVIEW\\s+QUESTIONS|REVIEW\\s+EXERCISES|UNIT\\s+REVIEW|CHAPTER\\s+REVIEW|MODULE\\s+REVIEW|UNIT\\s+SUMMARY(?:\\s+(?:AND|&)\\s+EXERCISES?)?|CHAPTER\\s+SUMMARY(?:\\s+(?:AND|&)\\s+EXERCISES?)?|SUMMARY\\s+(?:AND|&)\\s+(?:REVIEW|EXERCISES?)|SUMMARY\\s+AND\\s+REVIEW|END\\s+OF\\s+(?:UNIT|CHAPTER)\\s+EXERCISES|REVISION\\s+EXERCISES|SELF-ASSESSMENT|SELF-TEST|PRACTICE\\s+QUESTIONS|PRACTICE\\s+EXERCISES|STUDY\\s+QUESTIONS|ACTIVITIES|ACTIVITY\\s+[0-9]+(?:\\.[0-9]+)?)' + EXERCISE_END,
  'i'
);

const PART_EXERCISE_PATTERN = new RegExp(
  '^\\s*(?:PART|PARTIE|PARTE|भाग|الجزء|ክፍል|ክፍሊ|KUTAA|SEHEMU(?:\\s+ya)?|第)\\s*(?:[0-9IVXLCDM]+|[A-Z]|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|الأول|الثاني|الثالث|፩|፪|፫|፬|፭|[一二三四五六七八九十]+)?(?:\\s*부분|\\s*部分)?\\s*[:.\\-–—\\s፡፤：、，]+\\s*(?:TRUE\\s+OR\\s+FALSE|TRUE\\s*\\/\\s*FALSE|MULTIPLE\\s+CHOICE|FILL\\s+IN|MATCHING|SHORT\\s+ANSWER|COMPLETION|EXERCISES?|QUESTIONS?|REVIEW|PROBLEMS?|VRAI\\s+OU\\s+FAUX|CHOIX\\s+MULTIPLES|VERDADERO\\s+O\\s+FALSO|OPCI[ÓO]N\\s+M[ÚU]LTIPLE|KWELI\\s+AU\\s+SI\\s+KWELI|CHAGUO|እውነት|ምርጫ|ክፍት\\s+ቦታ|ሕቶታት|DHUGAA|FILANNOO|BAKKA\\s+DUWWAA|صواب|صح\\s+أم\\s+خطأ|اختيار|املأ|سؤال|सत्य|बहुविकल्पी|रिक्त|判断题|选择题|填空题)',
  'i'
);

// Atomic leader matching an optional exercise label/number without nested unbounded repetition
const EXERCISE_LEADER = '(?:(?:(?:ITEM|QUESTION|SECTION|PART|KUTAA|SEHEMU)\\b|(?:ክፍል|ክፍሊ))[:.\\-–—\\s፡፤：、，]*[0-9IVXLCDM፩-፭]*|[0-9IVXLCDM፩-፭]+)?[:.\\-–—\\s፡፤：、，]*';

const TRUE_FALSE_EXERCISE_PATTERN = new RegExp(
  '^\\s*' + EXERCISE_LEADER + '(?:TRUE\\s+OR\\s+FALSE|TRUE\\s*\\/\\s*FALSE|TRUE\\s+FALSE|VRAI\\s+OU\\s+FAUX|VERDADERO\\s+O\\s+FALSO|KWELI\\s+AU\\s+SI\\s+KWELI|እውነት\\s+ወይም\\s+ሐሰት|እውነት\\s*\\/\\s*ሐሰት|እውነት\\s+ወይም\\s+ሀሰት|ሓቂ\\s+ወይ\\s+ሓሶት|DHUGAA\\s+YKN\\s+SOBA|صح\\s+أم\\s+خطأ|صواب\\s+أو\\s+خطأ|सत्य\\s+या\\s+असत्य|判断题)' + EXERCISE_END,
  'i'
);

const MULTIPLE_CHOICE_EXERCISE_PATTERN = new RegExp(
  '^\\s*' + EXERCISE_LEADER + '(?:MULTIPLE\\s+CHOICE|CHOIX\\s+MULTIPLES?|QCM|OPCI[ÓO]N\\s+M[ÚU]LTIPLE|SELECCI[ÓO]N\\s+M[ÚU]LTIPLE|CHAGUO\\s+SAHIHI|MASWALI\\s+YA\\s+KUCHAGUA|ምርጫ|የምርጫ\\s+ጥያቄዎች|ናይ\\s+ምርጫ\\s+ሕቶታት|FILANNOO|GAAFFILEE\\s+FILANNOO|اختيار\\s+من\\s+متعدد|أسئلة\\s+الاختيار\\s+من\\s+متعدد|बहुविकल्पी|वस्तुनिष्ठ\\s+प्रश्न|单选题|多选题|选择题)' + EXERCISE_END,
  'i'
);

const FILL_MATCHING_EXERCISE_PATTERN = new RegExp(
  '^\\s*' + EXERCISE_LEADER + '(?:FILL\\s+IN\\s+THE\\s+BLANKS?|COMPLETION\\s+QUESTIONS?|MATCHING\\s+QUESTIONS?|MATCHING\\s+ITEMS?|MATCH\\s+COLUMN|MATCH\\s+THE\\s+FOLLOWING|REMPLIR\\s+LES\\s+BLANCS?|APPARIEMENT|COMPLETAR\\s+LOS\\s+ESPACIOS|RELACIONAR\\s+COLUMNAS|JAZA\\s+NAFASI\\s+ZILIZO\\s+WAZI|OANISHA|ክፍት\\s+ቦታውን\\s+ሙሉ|የማዛመድ\\s+ጥያቄዎች|ክፉት\\s+ቦታ\\s+ምምላእ|ምዝማድ|BAKKA\\s+DUWWAA\\s+GUUTUU|WALSIMSIISI|املأ\\s+الفراغ|أكمل\\s+الفراغ|صل\\s+بين\\s+العمودين|المطابقة|रिक्त\\s+स्थान\\s+भरें|सुमेलित\\s+कीजिए|填空题|连线题|匹配题)' + EXERCISE_END,
  'i'
);

const LOCALIZED_REVIEW_EXERCISE_PATTERN = new RegExp(
  '^\\s*(?:የክለሳ\\s+ጥያቄዎች|የምዕራፉ\\s+ማጠቃለያ|የክፍሉ\\s+ማጠቃለያ|የክለሳ\\s+መልመጃዎች|መልመጃ\\s+[0-9]+|ሕቶታት\\s+ክለሳ|መጠቃለሊ\\s+ምዕራፍ|GAAFFILEE\\s+IRRA-DEEBII|CUUNFAA\\s+BOQONNAA|GILGAALA\\s+IRRA-DEEBII|أسئلة\\s+المراجعة|مراجعة\\s+الوحدة|مراجعة\\s+الفصل|ملخص\\s+الوحدة|ملخص\\s+الفصل|تمارين|QUESTIONS\\s+DE\\s+R[ÉE]VISION|R[ÉE]SUM[ÉE]\\s+DU\\s+CHAPITRE|EXERCICES\\s+DE\\s+R[ÉE]VISION|PREGUNTAS\\s+DE\\s+REPASO|RESUMEN\\s+DEL\\s+CAP[ÍI]TULO|EJERCICIOS\\s+DE\\s+REPASO|MASWALI\\s+YA\\s+MARUDIO|MUHTASARI\\s+WA\\s+SURA|MAZOEZI|पुनरावलोकन\\s+प्रश्न|अध्याय\\s+सारांश|अभ्यास\\s+प्रश्न|本章小结|单元小结|复习题|课后习题|本章练习)' + EXERCISE_END,
  'i'
);

/**
 * Strips leading publisher decorative icons, activity symbols, and bullet glyphs (e.g. \u02AF 'ʯ')
 * while preserving legitimate text in English, Amharic, Afaan Oromo, Tigrinya, Arabic, etc.
 */
export function stripPublisherIcons(text: string): string {
  return text.normalize('NFKC').replace(/^[\u02AF\u2022\u25A0\u25CF\u25AA\u25C6\u25BA\u25B6\u2192\u037C\s*]+/u, '').trim();
}

/**
 * Detects Level 3 exercises, questions, reviews, and assessment headings
 * across English and all 9 supported localized languages.
 * These lines must NEVER trigger a top-level unit boundary or separate PDF.
 */
export function isExerciseOrReviewLine(line: string): boolean {
  const trimmed = stripPublisherIcons(line);
  if (!trimmed) return false;

  return (
    REVIEW_EXERCISE_PATTERN.test(trimmed) ||
    PART_EXERCISE_PATTERN.test(trimmed) ||
    TRUE_FALSE_EXERCISE_PATTERN.test(trimmed) ||
    MULTIPLE_CHOICE_EXERCISE_PATTERN.test(trimmed) ||
    FILL_MATCHING_EXERCISE_PATTERN.test(trimmed) ||
    LOCALIZED_REVIEW_EXERCISE_PATTERN.test(trimmed)
  );
}

/**
 * Detects Level 2 sections, subsections, and topics that belong inside a parent unit.
 */
export function isSectionOrSubheadingLine(line: string): boolean {
  const trimmed = stripPublisherIcons(line);
  if (!trimmed) return false;

  // Decimal numbered sections like "1.1 Ecosystem Dynamics", "2.4 Energy Flow", "3.1.2 Climate"
  if (/^\s*[0-9]+\.[0-9]+(?:\.[0-9]+)?\b/.test(trimmed)) {
    return true;
  }

  // Explicit decimal subsections with keywords e.g. "Section 2.4 - Energy Flow", "Unit 1.1 Topic Overview"
  if (/^\s*(?:UNIT|CHAPTER|MODULE|LESSON|PART|SECTION|SUBSECTION|TOPIC|SUBTOPIC)\s+[0-9]+\.[0-9]+/i.test(trimmed)) {
    return true;
  }

  // Non-decimal subsection keywords
  if (/^\s*(?:SUBSECTION|TOPIC|SUBTOPIC)\s+[0-9IVXLCDM]+/i.test(trimmed)) {
    return true;
  }

  return false;
}

/**
 * Parses Level 2 section and topic subheadings for secondary hierarchy level.
 */
export function parseSectionSubheading(
  line: string,
  lineIndex = 0,
  totalLinesOnPage = 1
): RawHeadingMatch | null {
  const trimmed = line.normalize('NFKC').replace(/[\u2010-\u2015]/g, '-').trim();
  if (!trimmed || trimmed.length < 3) return null;
  // Test math/content lines first (fast, strictly linear)
  if (isMathematicalOrContentLine(trimmed)) return null;
  if (isExerciseOrReviewLine(trimmed)) return null;

  // Pattern A: "Section 1.1 Photosynthesis" or "Section 1 - Photosynthesis"
  const m1 = trimmed.match(
    /^\s*(SECTION|SUBSECTION|TOPIC|LESSON|PART|ክፍል|ትምህርት|KUTAA|BARNOOTA)\s+([0-9]+(?:\.[0-9]+)?)\s*[:.\-–—\s]*(.*)$/i
  );
  if (m1) {
    const prefix = m1[1];
    const rawNum = m1[2];
    const numVal = parseFloat(rawNum) || 1;
    let title = m1[3]?.trim() || '';
    title = title.replace(/^[:.\-–—\s]+/, '').replace(/[:.\-–—\s]+$/, '');
    return {
      pageNumber: 0,
      prefix,
      numberValue: Math.floor(numVal * 10),
      numberRaw: rawNum,
      title: title ? `${prefix} ${rawNum} – ${title}` : `${prefix} ${rawNum}`,
      confidence: 'High',
      matchedLine: trimmed,
      lineIndex,
      source: 'heading',
      level: 2,
    };
  }

  // Pattern B: "1.1 Photosynthesis" or "2.4 Energy Flow" (strictly Level 2, reject tertiary 1.2.1)
  const m2 = trimmed.match(/^\s*([0-9]+\.[0-9]+)(?!\.[0-9])\s*[:.\-–—\s]+(.*)$/);
  if (m2) {
    const rawNum = m2[1];
    const majorNum = parseInt(rawNum.split('.')[0], 10);
    // Bounded major number check: In any textbook, section major numbers correspond to units (1 to 50).
    // Rejects technical standards like "802.11 standards" or decimal numbers like "0.05".
    if (majorNum <= 0 || majorNum > 50) {
      return null;
    }

    const numVal = parseFloat(rawNum) || 1;
    let title = m2[2]?.trim() || '';
    title = title.replace(/^[:.\-–—\s]+/, '').replace(/[:.\-–—\s]+$/, '');

    // Reject false-positive conversational or technical sentence prefixes in section titles
    // e.g. "802.11 is a wireless protocol", "4.1 provides the following", "1.2 standards"
    if (
      /^(?:is|are|was|were|refers|means|stands|can|will|has|have|provides|standards|such\s+as|for\s+example|including)\b/i.test(
        title
      )
    ) {
      return null;
    }

    // Long sentences ending in period are paragraph body text, not section titles
    if (trimmed.length > 80 && trimmed.endsWith('.')) {
      return null;
    }

    if (title.length >= 2 && !/^\d+$/.test(title)) {
      return {
        pageNumber: 0,
        prefix: 'Section',
        numberValue: Math.floor(numVal * 10),
        numberRaw: rawNum,
        title: `Section ${rawNum} – ${title}`,
        confidence: 'High',
        matchedLine: trimmed,
        lineIndex,
        source: 'heading',
        level: 2,
      };
    }
  }

  return null;
}

/**
 * Words/patterns that indicate a conversational sentence rather than a true heading
 */
const FALSE_POSITIVE_PREFIXES = [
  /^(in|as|according to|refer to|see|look at|review|from|during|end of|summary of|questions for|exercises in|throughout|after|before)s+/i,
  /^(we learned in|as discussed in|as seen in|as shown in|covered in|introduced in)s+/i,
  /^(note:|important:|recall that|remember:)s+/i,
  /^(step|hint|solution|answer|proof|sample\s+problem)\b/i,
];

const FALSE_POSITIVE_POSTFIXES = [
  /\b(we learned|we will learn|is discussed|was introduced|covers|explores|includes|focuses on|describes|contains|shows|consists of|deals with)\b/i,
  /\b(review\s+questions|review\s+exercises|practice\s+problems|end\s+of\s+chapter|chapter\s+review|unit\s+review|study\s+guide|self-test|self-assessment)\b/i,
  /\b(exercises|questions|problems|summary|review|glossary|index|notes|page|pages|fig|figure|table)\s*$/i,
];

function isMathematicalOrContentLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  // Coordinate pairs
  if (/^\(?\s*[-+]?\d*\.?\d+\s*,\s*[-+]?\d*\.?\d+\s*\)?$/i.test(trimmed)) return true;
  if (/^\(?\s*[a-z]\s*,\s*[a-z]\s*\)?$/i.test(trimmed)) return true;
  // Single table terms
  if (/^(input|output|domain|range|x|y|z|f\(x\)|value|total|sum)$/i.test(trimmed)) return true;
  if (/^(input|output)\s+[-+]?\d+/i.test(trimmed)) return true;
  // Pure numbers
  if (/^[-+]?\d*\.?\d+$/.test(trimmed)) return true;
  // Math expressions
  if (/^[a-z]\([a-z]\)\s*=/i.test(trimmed)) return true;
  if (/^[a-z]\s*=\s*[-+0-9a-z]/i.test(trimmed)) return true;
  if (/[=<>≤≥]/.test(trimmed) && /[+\-*/^0-9]/.test(trimmed)) return true;
  if (/[\^√π±≠≤≥]/.test(trimmed)) return true;
  if (/^[0-9+\-*/=<>^√π±≠≤≥()\s.,]+$/.test(trimmed) && trimmed.length > 2) return true;
  // Math problem stems
  if (/^(?:\d{1,3}[.)]\s*)?(let|if|find|solve|calculate|suppose|given|show that|prove that|determine|evaluate|consider|assume|draw|graph|simplify|factor|expand|compute|express|verify)\b/i.test(trimmed)) {
    return true;
  }
  return false;
}

/**
 * Regex for standard headings:
 * "UNIT 1: INTRODUCTION TO BIOLOGY"
 * "Unit 1 - Biology Basics"
 * "CHAPTER ONE   CELL STRUCTURE"
 * "Module 2. Photosynthesis"
 * "Lesson 3: Genetics"
 * "UNIT IV"
 */
const HEADING_REGEX = new RegExp(
  `^\\s*(${HEADING_PREFIXES})\\s+(${HEADING_NUMBERS})(?:\\b|(?=[^a-zA-Z0-9]))[:.\\-–—\\s]*(.*)$`,
  'i'
);

/**
 * Parses numeric value from string (e.g. '1', 'one', 'IV')
 */
export function parseUnitNumber(raw: string): number | null {
  if (!raw) return null;
  const clean = raw.trim();

  // 1. Try universal multilingual numeral parser
  const multi = parseMultilingualNumber(clean);
  if (multi !== null) {
    return multi;
  }

  const cleanLower = clean.toLowerCase();
  const intVal = parseInt(cleanLower, 10);
  if (!isNaN(intVal) && /^[0-9]+$/.test(cleanLower)) {
    return intVal;
  }

  if (WORD_NUMBERS[cleanLower] !== undefined) {
    return WORD_NUMBERS[cleanLower];
  }

  if (ROMAN_NUMERALS[cleanLower] !== undefined) {
    return ROMAN_NUMERALS[cleanLower];
  }

  if (ETHIOPIC_NUMERALS[clean] !== undefined) {
    return ETHIOPIC_NUMERALS[clean];
  }

  return null;
}

/**
 * Evaluates whether a line is a genuine unit/chapter heading vs conversational sentence
 */
export function isGenuineHeading(
  line: string,
  lineIndex = 0,
  totalLinesOnPage = 1
): RawHeadingMatch | null {
  const normalized = line.normalize('NFKC').replace(/[\u2010-\u2015]/g, '-').trim();
  const trimmed = normalized;
  if (!trimmed || trimmed.length < 2) return null;

  // Reject math and content expressions
  if (isMathematicalOrContentLine(trimmed)) return null;

  // Rule 0a: Strictly reject Level 3 exercises, questions, review questions, and summaries
  if (isExerciseOrReviewLine(trimmed)) {
    return null;
  }

  // Rule 0b: Strictly reject Level 2 decimal sections and subsections (e.g. 1.1, Section 2.4, Unit 1.1)
  if (isSectionOrSubheadingLine(trimmed)) {
    return null;
  }

  // Rule 0c: Reject subsections and general markers
  if (/^\s*(SUBSECTION|TOPIC|ACTIVITY|EXERCISE|REVIEW|SUMMARY|FIGURE|TABLE)\b/i.test(trimmed)) {
    return null;
  }

  // Rule 1: Check false positive sentence prefixes (e.g., "In Unit 2 we learned...")
  for (const regex of FALSE_POSITIVE_PREFIXES) {
    if (regex.test(trimmed)) {
      return null;
    }
  }

  // Rule 2: Check false positive sentence postfixes / verbs
  for (const regex of FALSE_POSITIVE_POSTFIXES) {
    if (regex.test(trimmed)) {
      return null;
    }
  }

  // Language Heuristic A: Chinese circumfix pattern e.g. "第一单元 导论" or "第1章 细胞结构"
  const chineseMatch = trimmed.match(
    /^\s*第\s*([0-9一二三四五六七八九十百]+)\s*(单元|章|课|部分|节|單元|課|部|節)[:.\-–—\s]*(.*)$/
  );
  if (chineseMatch) {
    const rawNum = chineseMatch[1].trim();
    const prefixName = chineseMatch[2].trim();
    let title = chineseMatch[3] ? chineseMatch[3].trim() : '';
    const numVal = parseUnitNumber(rawNum);
    if (numVal !== null) {
      title = title.replace(/^[:.\-–—\s]+/, '').replace(/[:.\-–—\s]+$/, '');
      const isLevel1 = ['单元', '章', '單元', '部'].includes(prefixName);
      return {
        pageNumber: 0,
        prefix: `第${prefixName}`,
        numberValue: numVal,
        numberRaw: rawNum,
        title: title ? `第${rawNum}${prefixName} – ${title}` : `第${rawNum}${prefixName}`,
        confidence: 'High',
        matchedLine: trimmed,
        lineIndex,
        source: 'heading',
        level: isLevel1 ? 1 : 2,
      };
    }
  }

  // Korean textbook headings commonly use the "제1단원" / "제1장" form.
  const koreanMatch = trimmed.match(
    /^\s*제\s*([0-9一二三四五六七八九十百]+)\s*(단원|장|과|부)[:.\-–—\s]*(.*)$/
  );
  if (koreanMatch) {
    const rawNum = koreanMatch[1].trim();
    const prefix = koreanMatch[2].trim();
    const numVal = parseUnitNumber(rawNum);
    if (numVal !== null) {
      const title = (koreanMatch[3] || '').trim();
      const isLevel1 = /^(단원|장|부)$/.test(prefix);
      return {
        pageNumber: 0,
        prefix,
        numberValue: numVal,
        numberRaw: rawNum,
        title: title ? `제${rawNum}${prefix} – ${title}` : `제${rawNum}${prefix}`,
        confidence: 'High',
        matchedLine: trimmed,
        lineIndex,
        source: 'heading',
        level: isLevel1 ? 1 : 2,
      };
    }
  }

  // Language Heuristic B: Swahili connecting particles "Sura ya 1", "Kitengo cha 2"
  const swahiliMatch = trimmed.match(
    /^\s*(SURA|SEHEMU|KITENGO|SOMO)\s+(?:ya|cha|la|wa)\s+([0-9IVXLCDM]+|MOJA|MBILI|TATU|NNE|TANO|SITA|SABA|NANE|TISA|KUMI)[:.\-–—\s]*(.*)$/i
  );
  if (swahiliMatch) {
    const prefix = swahiliMatch[1].trim();
    const rawNum = swahiliMatch[2].trim();
    let title = swahiliMatch[3] ? swahiliMatch[3].trim() : '';
    const numVal = parseUnitNumber(rawNum);
    if (numVal !== null) {
      title = title.replace(/^[:.\-–—\s]+/, '').replace(/[:.\-–—\s]+$/, '');
      const isLevel1 = /^(SURA|KITENGO)$/i.test(prefix);
      return {
        pageNumber: 0,
        prefix,
        numberValue: numVal,
        numberRaw: rawNum,
        title: title ? `${prefix} ${rawNum} – ${title}` : `${prefix} ${rawNum}`,
        confidence: 'High',
        matchedLine: trimmed,
        lineIndex,
        source: 'heading',
        level: isLevel1 ? 1 : 2,
      };
    }
  }

  // Rule 3: Regular match against heading patterns
  const match = trimmed.match(HEADING_REGEX);
  if (!match) return null;

  const prefix = match[1].trim();
  const rawNum = match[2].trim();
  let title = match[3] ? match[3].trim() : '';

  // Rule 4: Reject subsection decimals like Unit 1.1 or Chapter 2.4
  if (/^\.\d+/.test(title)) {
    return null;
  }

  const numVal = parseUnitNumber(rawNum);
  if (numVal === null) return null;

  // Clean title from punctuation at start/end
  title = title.replace(/^[:.\-–—\s]+/, '').replace(/[:.\-–—\s]+$/, '');

  // If the line is an unusually long paragraph sentence (> 120 chars) with period at end,
  // it is almost certainly a paragraph rather than a title heading
  if (trimmed.length > 120 && trimmed.endsWith('.')) {
    return null;
  }

  // Confidence scoring heuristics
  let confidence: ConfidenceLevel = 'Medium';

  // High confidence if:
  // - Appears in top 35% of the page
  // - Is all uppercase or Title Case
  // - Has an explicit title or separator
  const isTop = lineIndex <= Math.max(3, Math.floor(totalLinesOnPage * 0.35));
  const isUpper = prefix === prefix.toUpperCase();
  const hasTitle = title.length > 0;

  if (isTop && (isUpper || hasTitle)) {
    confidence = 'High';
  } else if (!isTop && !hasTitle) {
    confidence = 'Low';
  }

  const level = classifyHeadingPrefix(prefix);

  return {
    pageNumber: 0, // Assigned by caller
    prefix,
    numberValue: numVal,
    numberRaw: rawNum,
    title: title ? `${prefix} ${rawNum} – ${title}` : `${prefix} ${rawNum}`,
    confidence,
    matchedLine: trimmed,
    lineIndex,
    source: 'heading',
    level,
  };
}

/**
 * Identifies all Table of Contents pages (including multi-page / continued TOC).
 */
export function findTocPageNumbers(pages: PageTextData[]): Set<number> {
  const tocPages = new Set<number>();
  // For large documents (> 700 to 1,500 pages), scan up to 80 pages or while TOC pages continue
  const scanLimit = Math.min(pages.length, 80);

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const prevPageWasToc = tocPages.has(page.pageNumber - 1);
    // If beyond scanLimit and previous page wasn't TOC, stop scanning
    if (i >= scanLimit && !prevPageWasToc) {
      break;
    }

    const lines = page.lines;
    if (!lines || lines.length === 0) continue;

    // Check top 15 lines against all language-catalogue TOC titles.
    const catalogTocTitles = Object.values(SUPPORTED_LANGUAGES).flatMap((spec) => spec.tocKeywords);
    const hasExplicitTitle = lines.slice(0, 15).some((l) => {
      const upper = l.trim().normalize('NFKC').toLocaleUpperCase();
      const matchesCatalog = catalogTocTitles.some((keyword) => {
        const normalized = keyword.normalize('NFKC').toLocaleUpperCase();
        const compactScriptKeyword = /[\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/u.test(normalized);
        return upper === normalized || (compactScriptKeyword && upper.startsWith(normalized)) ||
          upper.startsWith(normalized + ' ') || upper.startsWith(normalized + ':') ||
          upper.startsWith(normalized + '：');
      });
      const matchesLegacy = /^(TABLE\s*OF\s*CONTENTS|CONTENTS|SOMMAIRE|TABLE\s*DES\s*MATI[ÈE]RES|INHALTSVERZEICHNIS|ማውጫ|የርዕስ\s*ማውጫ|የይዘት\s*ማውጫ|ትሕዝቶ|መውጫ|መርአዪ\s*ትሕዝቶ|BAAFATA|QABIYYEE|BAAFATA\s*QABIYYEE|الفهرس|المحتويات|جدول\s*المحتويات|فهرس\s*المحتويات|المحتوى|CONTENIDO|ÍNDICE|INDICE|TABLA\s*DE\s*CONTENIDO|YALIYOMO|JEDWALI\s*LA\s*YALIYOMO|विषय\s*सूची|अनुक्रमणिका|सामग्री|目录|目次|内容)(?:\b|$|\s|:)/i.test(upper);
      return matchesCatalog || matchesLegacy;
    });

    const isContinuedTitle = lines.slice(0, 12).some((l) => {
      const upper = l.trim().toUpperCase();
      return /^(CONTENTS\s*\(CONTINUED\)|TABLE OF CONTENTS\s*\(CONT\)|CONTENTS\s*CONT|CONTINUED|የቀጠለ|تابع\s*الفهرس)(?:\b|$|\s|:|\))/i.test(upper);
    });

    // Check if the page is clearly a body chapter opening (has UNIT OUTCOMES, objectives box, etc.)
    const isBodyChapterOpening = lines.some((l) =>
      /^\s*(?:UNIT\s+OUTCOMES|LEARNING\s+OBJECTIVES|AT\s+THE\s+END\s+OF\s+THIS\s+UNIT)\b/i.test(l.trim())
    );

    // Count lines matching TOC entry patterns
    const tocEntryCount = isBodyChapterOpening
      ? 0
      : lines.filter((l) => {
          const t = l.trim();
          if (t.length < 3) return false;
          // Filter out obvious chapter outcome/objective lines
          if (/^\s*(?:UNIT\s+OUTCOMES|AT\s+THE\s+END|LEARNING\s+OBJECTIVES)\b/i.test(t)) return false;
          // Dotted leaders or spaced leaders before trailing page number
          if (/[.\s_]{2,}\s*\d{1,4}\s*$/.test(t)) return true;
          // Heading prefix followed by text and page number
          if (new RegExp(`^(${HEADING_PREFIXES})\\s+.*?\\b\\d{1,4}\\s*$`, 'i').test(t)) return true;
          // Numbered / decimal section ending in a page number: e.g. "1.1 Unit Overview 1", "3.1 Unit Overview 81"
          if (
            /^\s*[0-9]+(?:\.[0-9]+)*\s+[A-Za-z\u1200-\u137F\u0600-\u06FF\u0900-\u097F\u4E00-\u9FFF].+?\s+\d{1,4}\s*$/.test(
              t
            )
          ) {
            return true;
          }
          return false;
        }).length;

    // Sparse-text OCR may keep the decimal numbering but emit printed page
    // numbers on separate lines. On a page immediately following a known TOC,
    // multiple numbered child rows are sufficient to mark a continued TOC.
    const decimalTocEntryCount = lines.filter((line) => {
      const normalized = line.trim().normalize('NFKC');
      return /^\s*[0-9]{1,3}\.[0-9]{1,2}\b\s*[\p{L}]/u.test(normalized) &&
        !isExerciseOrReviewLine(normalized);
    }).length;

    // Check if page contains unit headers inside a TOC (e.g. "UNIT 3 : APPLICATION SOFTWARE")
    const hasTocUnitHeader = lines.some((l) => {
      const line = l.trim();
      const headingPattern =
        '^(?:' + LEVEL1_PREFIXES + ')(?:\\s+(?:ya|cha|la))?\\s+(?:' + HEADING_NUMBERS + ')(?:\\b|(?=[^a-zA-Z0-9]))';
      return new RegExp(headingPattern, 'i').test(line);
    });

    if (
      !isBodyChapterOpening &&
      (hasExplicitTitle ||
        (isContinuedTitle && (tocEntryCount >= 1 || prevPageWasToc)) ||
        (prevPageWasToc && (tocEntryCount >= 2 || decimalTocEntryCount >= 2 || (hasTocUnitHeader && tocEntryCount >= 1))) ||
        tocEntryCount >= 3)
    ) {
      tocPages.add(page.pageNumber);
    }
  }

  return tocPages;
}

/**
 * Extracts structured entries from identified TOC pages.
 */
export function extractTocEntries(pages: PageTextData[], tocPageNumbers?: Set<number>): TocEntry[] {
  const targetTocPages = tocPageNumbers || findTocPageNumbers(pages);
  const entries: TocEntry[] = [];

  const TOC_REGEX = new RegExp(
    `^\\s*(${HEADING_PREFIXES})(?:\\s+ya|\\s+cha|\\s+la)?\\s*(${HEADING_NUMBERS})(?:\\b|(?=[^a-zA-Z0-9]))[:.\\-–—\\s]*(.*?)[.\\s_]{2,}\\s*([0-9٠-٩०-९\\d]{1,4})\\s*$`,
    'i'
  );

  const TOC_ALT_REGEX = new RegExp(
    `^\\s*(${HEADING_PREFIXES})(?:\\s+ya|\\s+cha|\\s+la)?\\s*(${HEADING_NUMBERS})(?:\\b|(?=[^a-zA-Z0-9]))[:.\\-–—\\s]*(.*?)\\s{2,}([0-9٠-٩०-९\\d]{1,4})\\s*$`,
    'i'
  );

  const TOC_SINGLE_SPACE_REGEX = new RegExp(
    `^\\s*(${HEADING_PREFIXES})(?:\\s+ya|\\s+cha|\\s+la)?\\s*(${HEADING_NUMBERS})(?:\\b|(?=[^a-zA-Z0-9]))[:.\\-–—\\s]*(.*?)\\s+([0-9٠-٩०-९\\d]{1,4})\\s*$`,
    'i'
  );

  const TOC_CHINESE_REGEX =
    /^\s*第\s*([0-9一二三四五六七八九十百]+)\s*(单元|章|课|部分|节|單元|課|部|節)[:.\-–—\s]*(.*?)[.\s_]{2,}\s*([0-9٠-٩०-९\d]{1,4})\s*$/;
  const TOC_CHINESE_ALT =
    /^\s*第\s*([0-9一二三四五六七八九十百]+)\s*(单元|章|课|部分|节|單元|課|部|節)[:.\-–—\s]*(.*?)\s{2,}([0-9٠-٩०-९\d]{1,4})\s*$/;

  const TOC_KOREAN_REGEX =
    /^\s*제\s*([0-9一二三四五六七八九十百]+)\s*(단원|장|과|부)[:.\-–—\s]*(.*?)[.\s_]{2,}\s*([0-9٠-٩०-९\d]{1,4})\s*$/;
  const TOC_KOREAN_ALT =
    /^\s*제\s*([0-9一二三四五六七八九十百]+)\s*(단원|장|과|부)[:.\-–—\s]*(.*?)\s{2,}([0-9٠-٩०-९\d]{1,4})\s*$/;

  for (const page of pages) {
    if (!targetTocPages.has(page.pageNumber)) continue;

    for (let l = 0; l < page.lines.length; l++) {
      const line = page.lines[l].normalize('NFKC').replace(/[\u2010-\u2015]/g, '-').trim();
      if (!line) continue;

      // Filter out Level 3 exercise / review lines
      if (isExerciseOrReviewLine(line)) continue;

      // Extract Level 2 decimal sections from TOC (e.g. "Section 1.1 Photosynthesis .... 7" or "1.1 Photosynthesis 7")
      const decMatch = line.match(
        /^\s*(?:(SECTION|SUBSECTION|TOPIC|LESSON|PART)\s+)?([0-9]+\.[0-9]+)[:.\-–—\s]*(.*?)(?:[.\s_]{2,}|\s{2,}|\s+)([0-9٠-٩०-९\d]{1,4})\s*$/i
      );
      if (decMatch) {
        const prefix = decMatch[1] || 'Section';
        const rawNum = decMatch[2];
        const majorNum = parseInt(rawNum.split('.')[0], 10);
        const numVal = Math.floor(parseFloat(rawNum) * 10);
        let title = decMatch[3]?.trim() || '';
        const rawPageStr = decMatch[4]?.trim();
        const printedPage = parseMultilingualNumber(rawPageStr);
        if (
          majorNum > 0 &&
          majorNum <= 50 &&
          numVal > 0 &&
          printedPage !== null &&
          printedPage > 0 &&
          title.length >= 2 &&
          !isExerciseOrReviewLine(title)
        ) {
          title = title.replace(/^[:.\-–—\s]+/, '').replace(/[:.\-–—\s]+$/, '');
          entries.push({
            prefix,
            numberValue: numVal,
            numberRaw: rawNum,
            title: title ? `${prefix} ${rawNum} – ${title}` : `${prefix} ${rawNum}`,
            printedPage,
            matchedLine: line,
            sourcePageNumber: page.pageNumber,
            level: 2,
          });
          continue;
        }
      }

      // Extract Level 1 parent units in TOC that do NOT have inline page numbers,
      // but inherit their starting page from the first child section on subsequent lines
      // e.g. "UNIT 1 : ORGANIZATION OF FILES" followed on line l + 1 by "1.1 Unit Overview 1"
      const prefixOnlyMatch = line.match(
        new RegExp(
          `^\\s*(${LEVEL1_PREFIXES})\\s+(${HEADING_NUMBERS})\\s*[:.\\-–—\\s]*(.*)$`,
          'i'
        )
      );
      if (prefixOnlyMatch) {
        const rawPrefix = prefixOnlyMatch[1].trim();
        const rawNum = prefixOnlyMatch[2].trim();
        let title = prefixOnlyMatch[3]?.trim() || '';
        const numVal = parseUnitNumber(rawNum);

        // Verify this line doesn't already have a trailing page number:
        const hasTrailingNum = /(?:[.\s_]{2,}|\s{2,}|\s+)[0-9٠-٩०-९\d]{1,4}\s*$/.test(line);
        if (!hasTrailingNum && numVal !== null && numVal > 0 && numVal <= 100) {
          // Look ahead up to 5 lines for first child section starting page
          let inheritedPrintedPage: number | null = null;
          for (let look = l + 1; look < Math.min(page.lines.length, l + 6); look++) {
            const nextL = page.lines[look].normalize('NFKC').replace(/[\u2010-\u2015]/g, '-').trim();
            // Decimal section match with page number: e.g. "1.1 Unit Overview 1"
            const childM = nextL.match(
              /^\s*(?:(?:SECTION|SUBSECTION|TOPIC|LESSON|PART)\s+)?(?:[0-9]+(?:\.[0-9]+)*)[:.\-–—\s]*(.*?)(?:[.\s_]{2,}|\s{2,}|\s+)([0-9٠-٩०-९\d]{1,4})\s*$/i
            );
            if (childM) {
              const cp = parseMultilingualNumber(childM[2]);
              if (cp !== null && cp > 0) {
                inheritedPrintedPage = cp;
                break;
              }
            }
            // General line ending with a page number
            const fallbackM = nextL.match(/(?:[.\s_]{2,}|\s{2,}|\s+)([0-9٠-٩०-९\d]{1,4})\s*$/);
            if (fallbackM && !isExerciseOrReviewLine(nextL)) {
              const cp = parseMultilingualNumber(fallbackM[1]);
              if (cp !== null && cp > 0) {
                inheritedPrintedPage = cp;
                break;
              }
            }
          }

          if (inheritedPrintedPage !== null) {
            title = title.replace(/^[:.\-–—\s]+/, '').replace(/[:.\-–—\s]+$/, '');
            entries.push({
              prefix: 'Unit',
              numberValue: numVal,
              numberRaw: rawNum,
              title: title ? `Unit ${rawNum} – ${title}` : `Unit ${rawNum}`,
              printedPage: inheritedPrintedPage,
              matchedLine: line,
              sourcePageNumber: page.pageNumber,
              level: 1,
            });
            continue;
          }
        }
      }

      // Extract Level 1 integer parent units from TOC (e.g. "1. Population Growth 1" or "2. Travel Behaviors .... 37")
      // Check both single-line and wrapped lines (e.g. "7.Branding Ethiopia and National" + "Identity 175")
      let candidateParentLine = line;
      let wrappedLinesConsumed = 0;
      if (
        /^\s*([0-9]{1,3})\s*\.\s*[A-Za-z]/.test(line) &&
        !/\s+[0-9٠-٩०-९\d]{1,4}\s*$/.test(line) &&
        l + 1 < page.lines.length
      ) {
        const nextRaw = page.lines[l + 1].normalize('NFKC').replace(/[\u2010-\u2015]/g, '-').trim();
        if (
          /\s+[0-9٠-٩०-९\d]{1,4}\s*$/.test(nextRaw) &&
          !/^\s*[0-9]+(?:\.[0-9]+)?\b/.test(nextRaw) &&
          !isExerciseOrReviewLine(nextRaw)
        ) {
          candidateParentLine = `${line} ${nextRaw}`;
          wrappedLinesConsumed = 1;
        }
      }

      const intParentMatch = candidateParentLine.match(
        /^\s*([0-9]{1,3})\s*\.\s*(.+?)(?:[.\s_]{2,}|\s{2,}|\s+)([0-9٠-٩०-९\d]{1,4})\s*$/
      );
      if (intParentMatch && !/^\s*[0-9]+\.[0-9]/.test(candidateParentLine)) {
        const rawNum = intParentMatch[1].trim();
        const numVal = parseInt(rawNum, 10);
        let title = intParentMatch[2]?.trim() || '';
        const rawPageStr = intParentMatch[3]?.trim();
        const printedPage = parseMultilingualNumber(rawPageStr);

        if (
          numVal > 0 &&
          numVal <= 100 &&
          printedPage !== null &&
          printedPage > 0 &&
          title.length >= 2 &&
          !isExerciseOrReviewLine(title) &&
          !/^\.\d+/.test(title)
        ) {
          title = title.replace(/^[:.\-–—\s]+/, '').replace(/[:.\-–—\s]+$/, '');
          entries.push({
            prefix: 'Unit',
            numberValue: numVal,
            numberRaw: rawNum,
            title: `Unit ${rawNum} – ${title}`,
            printedPage,
            matchedLine: candidateParentLine,
            sourcePageNumber: page.pageNumber,
            level: 1,
          });
          l += wrappedLinesConsumed;
          continue;
        }
      }

      // Scanned TOCs may separate the unit number, title, dotted leader and
      // printed page across several OCR lines. Page numbers are occasionally
      // emitted before their title row, so inspect both directions.
      if (!/\s+[0-9٠-٩०-९\d]{1,4}\s*$/.test(line)) {
        let parentNumberRaw: string | null = null;
        let parentTitle = '';
        let titleEndIndex = l;
        let separatePrintedPage: number | null = null;
        let printedPageLineIndex = -1;

        const inlineParent = line.match(/^\s*([0-9]{1,3})\s*\.\s*(.*?)\s*$/);
        const inlineParentTitle = (inlineParent?.[2] || '').replace(/[.\s_]+$/, '').trim();
        if (
          inlineParent &&
          inlineParentTitle.length > 0 &&
          !/^\s*[0-9]+\.[0-9]/.test(line)
        ) {
          parentNumberRaw = inlineParent[1];
          parentTitle = inlineParentTitle;
        } else {
          const numberOnlyParent = line.match(/^\s*([0-9]{1,3})\s*\.\s*$/);
          if (numberOnlyParent) {
            parentNumberRaw = numberOnlyParent[1];
            for (let titleIndex = l + 1; titleIndex < Math.min(page.lines.length, l + 4); titleIndex++) {
              const candidate = page.lines[titleIndex]
                .normalize('NFKC')
                .replace(/[\u2010-\u2015]/g, '-')
                .trim();
              if (!candidate || /^[.\s_…]+$/.test(candidate)) continue;
              if (/^\s*[0-9]{1,3}\s*\./.test(candidate) || /^\s*[0-9٠-٩०-९\d]{1,4}\s*$/.test(candidate)) {
                break;
              }

              const trailingPage = candidate.match(/^(.*?)[.\s_]{2,}\s*([0-9٠-٩०-९\d]{1,4})\s*$/);
              if (trailingPage) {
                parentTitle = trailingPage[1].replace(/[.\s_]+$/, '').trim();
                separatePrintedPage = parseMultilingualNumber(trailingPage[2]);
                printedPageLineIndex = titleIndex;
              } else {
                parentTitle = candidate.replace(/[.\s_]+$/, '').trim();
              }
              titleEndIndex = titleIndex;
              break;
            }
          }
        }

        if (
          parentNumberRaw &&
          parentTitle.length >= 2 &&
          parentTitle.length <= 100 &&
          !isExerciseOrReviewLine(parentTitle)
        ) {
          // A page number may follow the title after a dotted leader.
          if (separatePrintedPage === null) {
            for (
              let look = titleEndIndex + 1;
              look < Math.min(page.lines.length, titleEndIndex + 7);
              look++
            ) {
              const nextLine = page.lines[look]
                .normalize('NFKC')
                .replace(/[\u2010-\u2015]/g, '-')
                .trim();
              if (!nextLine) continue;
              if (/^\s*[0-9]{1,3}\s*\.\s*[0-9]/.test(nextLine)) break;
              if (/^\s*[0-9]{1,3}\s*\.\s*[A-Za-z]/.test(nextLine)) break;

              const pageOnlyMatch = nextLine.match(/^[.\s_]*([0-9٠-٩०-९\d]{1,4})[.\s_]*$/);
              if (pageOnlyMatch) {
                separatePrintedPage = parseMultilingualNumber(pageOnlyMatch[1]);
                printedPageLineIndex = look;
                break;
              }
              if (/^[.\s_…]+$/.test(nextLine)) continue;
              if (nextLine.length <= 2 && !/[\p{L}\p{N}]/u.test(nextLine)) continue;
              break;
            }
          }

          // Some PDF text extractors place a row's page number immediately
          // before its title rather than after it (as happened with Unit 2).
          if (separatePrintedPage === null && titleEndIndex === l) {
            for (let look = l - 1; look >= Math.max(0, l - 4); look--) {
              const previousLine = page.lines[look]
                .normalize('NFKC')
                .replace(/[\u2010-\u2015]/g, '-')
                .trim();
              if (!previousLine) continue;
              const pageOnlyMatch = previousLine.match(/^[.\s_]*([0-9٠-٩०-९\d]{1,4})[.\s_]*$/);
              if (pageOnlyMatch) {
                separatePrintedPage = parseMultilingualNumber(pageOnlyMatch[1]);
                break;
              }
              if (previousLine.length > 20) break;
            }
          }

          let pageNumberInferred = false;
          // If the parent title survived OCR but its page number did not,
          // infer only a provisional page from the first numbered child row.
          // This supports title recovery but is explicitly excluded from
          // printed-to-physical offset calibration below.
          if (separatePrintedPage === null) {
            const childPrefix = new RegExp(
              `^\\s*${parentNumberRaw}\\.[0-9]+\\b`
            );
            for (
              let look = titleEndIndex + 1;
              look < Math.min(page.lines.length, titleEndIndex + 28);
              look++
            ) {
              const childLine = page.lines[look]
                .normalize('NFKC')
                .replace(/[\u2010-\u2015]/g, '-')
                .trim();
              if (!childPrefix.test(childLine)) continue;
              const childPageMatch = childLine.match(/[.\s_]{2,}\s*([0-9٠-٩०-९\d]{1,4})\s*$/);
              let childPage = childPageMatch ? parseMultilingualNumber(childPageMatch[1]) : null;
              // Sparse-text OCR often emits a child row and its printed page
              // number as separate lines (for example "1.1 Listening Skills" / "2").
              if (childPage === null) {
                const followingLine = page.lines[look + 1]?.normalize('NFKC').trim() || '';
                if (/^[0-9٠-٩०-९\d]{1,4}$/.test(followingLine)) {
                  childPage = parseMultilingualNumber(followingLine);
                }
              }
              if (childPage !== null && childPage > 1) {
                separatePrintedPage = childPage - 1;
                pageNumberInferred = true;
              }
              break;
            }
          }

          const numberValue = parseInt(parentNumberRaw, 10);
          if (
            separatePrintedPage !== null &&
            numberValue > 0 &&
            numberValue <= 100 &&
            separatePrintedPage > 0
          ) {
            const cleanTitle = parentTitle.replace(/^[:.\-–—\s]+/, '').replace(/[:.\-–—\s]+$/, '');
            const alreadyAdded = entries.some(
              (entry) =>
                entry.level === 1 &&
                entry.numberValue === numberValue &&
                entry.printedPage === separatePrintedPage
            );
            if (!alreadyAdded) {
              entries.push({
                prefix: 'Unit',
                numberValue,
                numberRaw: parentNumberRaw,
                title: `Unit ${parentNumberRaw} – ${cleanTitle}`,
                printedPage: separatePrintedPage,
                pageNumberInferred,
                matchedLine: `${line} ${cleanTitle} ... ${separatePrintedPage}`,
                sourcePageNumber: page.pageNumber,
                level: 1,
              });
            }
            if (printedPageLineIndex >= 0) l = printedPageLineIndex;
            continue;
          }
        }
      }

      if (isSectionOrSubheadingLine(line)) continue;

      // Check Chinese, Japanese, and Korean ordinal heading forms first.
      let chMatch = line.match(TOC_CHINESE_REGEX) || line.match(TOC_CHINESE_ALT);
      if (!chMatch) chMatch = line.match(TOC_KOREAN_REGEX) || line.match(TOC_KOREAN_ALT);
      if (chMatch) {
        const rawNum = chMatch[1].trim();
        const prefixName = chMatch[2].trim();
        let title = chMatch[3] ? chMatch[3].trim() : '';
        const rawPageStr = chMatch[4].trim();
        const printedPage = parseMultilingualNumber(rawPageStr);
        const numVal = parseUnitNumber(rawNum);

        if (numVal !== null && printedPage !== null && printedPage > 0) {
          title = title.replace(/^[:.\-–—\s]+/, '').replace(/[:.\-–—\s]+$/, '');
          const isKorean = ['단원', '장', '과', '부'].includes(prefixName);
          const isLevel1 = ['单元', '章', '單元', '部', '단원', '장', '부'].includes(prefixName);
          const localizedPrefix = isKorean ? `제${prefixName}` : `第${prefixName}`;
          const localizedHeading = isKorean ? `제${rawNum}${prefixName}` : `第${rawNum}${prefixName}`;
          entries.push({
            prefix: localizedPrefix,
            numberValue: numVal,
            numberRaw: rawNum,
            title: title ? `${localizedHeading} – ${title}` : localizedHeading,
            printedPage,
            matchedLine: line,
            sourcePageNumber: page.pageNumber,
            level: isLevel1 ? 1 : 2,
          });
          continue;
        }
      }

      let match = line.match(TOC_REGEX);
      if (!match) {
        match = line.match(TOC_ALT_REGEX);
      }
      if (!match) {
        match = line.match(TOC_SINGLE_SPACE_REGEX);
      }
      if (!match) continue;

      const prefix = match[1].trim();
      const rawNum = match[2].trim();
      let title = match[3] ? match[3].trim() : '';
      const rawPageStr = match[4].trim();
      const printedPage = parseMultilingualNumber(rawPageStr);
      const numVal = parseUnitNumber(rawNum);

      if (numVal !== null && printedPage !== null && printedPage > 0) {
        title = title.replace(/^[:.\-–—\s]+/, '').replace(/[:.\-–—\s]+$/, '');
        const level = classifyHeadingPrefix(prefix);
        entries.push({
          prefix,
          numberValue: numVal,
          numberRaw: rawNum,
          title: title ? `${prefix} ${rawNum} – ${title}` : `${prefix} ${rawNum}`,
          printedPage,
          matchedLine: line,
          sourcePageNumber: page.pageNumber,
          level,
        });
      }
    }
  }

  // Sparse-text OCR can recognize a TOC title and its child section numbers
  // while dropping the parent unit number (for example "National Parks" then
  // "4.1 Listening Skills"). Recover only when at least two child rows confirm
  // the same major number and a nearby plausible title is present.
  const recoveredParentNumbers = new Set(
    entries.filter((entry) => entry.level === 1).map((entry) => entry.numberValue)
  );

  for (const page of pages) {
    if (!targetTocPages.has(page.pageNumber)) continue;

    const childRowsByMajor = new Map<number, Array<{ index: number; raw: string; printedPage: number | null }>>();
    for (let lineIndex = 0; lineIndex < page.lines.length; lineIndex++) {
      const raw = page.lines[lineIndex].normalize('NFKC').trim();
      const child = raw.match(/^\s*([0-9]{1,3})\s*\.\s*([0-9]{1,2})(?=$|[\s.])/);
      if (!child) continue;
      const major = Number.parseInt(child[1], 10);
      const minor = Number.parseInt(child[2], 10);
      if (major <= 0 || major > 100 || minor <= 0 || minor > 30) continue;
      const trailingPage = raw.match(/[.\s_…]{2,}\s*([0-9٠-٩०-९\d]{1,4})\s*$/);
      let printedPage = trailingPage ? parseMultilingualNumber(trailingPage[1]) : null;
      if (printedPage === null) {
        const next = page.lines[lineIndex + 1]?.normalize('NFKC').trim() || '';
        if (/^[0-9٠-٩०-९\d]{1,4}$/.test(next)) printedPage = parseMultilingualNumber(next);
      }
      const rows = childRowsByMajor.get(major) || [];
      rows.push({ index: lineIndex, raw, printedPage });
      childRowsByMajor.set(major, rows);
    }

    for (const [major, childRows] of childRowsByMajor.entries()) {
      if (recoveredParentNumbers.has(major) || childRows.length < 2) continue;
      const firstChild = childRows[0];
      let title = '';
      let titleLineIndex = -1;
      let titleLinePrintedPage: number | null = null;
      for (let candidateIndex = firstChild.index - 1; candidateIndex >= Math.max(0, firstChild.index - 7); candidateIndex--) {
        const raw = page.lines[candidateIndex].normalize('NFKC').replace(/[\u2010-\u2015]/g, '-').trim();
        if (!raw || isExerciseOrReviewLine(raw)) continue;
        if (/^[0-9٠-٩०-९\d]{1,4}$/.test(raw)) continue;
        if (/^[0-9]{1,3}\s*\.?\s*$/.test(raw)) continue;
        if (/^[0-9]{1,3}\s*\.\s*[0-9]{1,2}\b/.test(raw)) continue;
        // Prefer the exact integer parent row for this group. Sparse-text OCR
        // often emits its dotted leader as a separate, meaningless text line;
        // scanning backwards without this priority can mistake that noise for
        // the unit title and lose a valid parent TOC row.
        const parentRowMatch = raw.match(new RegExp(`^\\s*${major}\\s*\\.\\s*(.+?)\\s*import { DetectedPart, ConfidenceLevel, PageTextData } from '@/types';
import { DocumentSection } from '@/types/structure';
import {
  parseMultilingualNumber,
  SUPPORTED_LANGUAGES,
} from './multilingual';

// Map of word numbers to integers
const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
};

const ROMAN_NUMERALS: Record<string, number> = {
  i: 1,
  ii: 2,
  iii: 3,
  iv: 4,
  v: 5,
  vi: 6,
  vii: 7,
  viii: 8,
  ix: 9,
  x: 10,
  xi: 11,
  xii: 12,
  xiii: 13,
  xiv: 14,
  xv: 15,
  xvi: 16,
  xvii: 17,
  xviii: 18,
  xix: 19,
  xx: 20,
};

export const ETHIOPIC_NUMERALS: Record<string, number> = {
  '፩': 1,
  '፪': 2,
  '፫': 3,
  '፬': 4,
  '፭': 5,
  '፮': 6,
  '፯': 7,
  '፰': 8,
  '፱': 9,
  '፲': 10,
  '፲፩': 11,
  '፲፪': 12,
  '፲፫': 13,
  '፲፬': 14,
  '፲፭': 15,
  '፲፮': 16,
  '፲፯': 17,
  '፲፰': 18,
  '፲፱': 19,
  '፳': 20,
  '፴': 30,
  '፵': 40,
  '፶': 50,
};

export type HeadingHierarchyLevel = 1 | 2 | 3;

/**
 * The language catalogue is the source of truth for localized heading
 * vocabulary. Unknown catalogue prefixes default to Level 2 so they cannot
 * silently create a top-level PDF boundary without an explicit classification.
 */
const CATALOG_LEVEL1_BY_LANGUAGE: Record<string, string[]> = {
  en: ['UNIT', 'CHAPTER', 'MODULE'],
  am: ['ምዕራፍ', 'አሃድ'],
  om: ['BOQONNAA'],
  ti: ['ምዕራፍ'],
  ar: ['الوحدة', 'وحدة', 'الفصل', 'فصل', 'الباب', 'باب'],
  fr: ['CHAPITRE', 'UNITÉ'],
  es: ['CAPÍTULO', 'CAPITULO', 'UNIDAD', 'MÓDULO', 'MODULO'],
  sw: ['SURA', 'KITENGO'],
  hi: ['इकाई', 'अध्याय'],
  zh: ['单元', '章'],
  zh_tw: ['單元', '章'],
  de: ['KAPITEL', 'EINHEIT', 'MODUL', 'TEIL'],
  pt: ['CAPÍTULO', 'UNIDADE', 'MÓDULO', 'MODULO', 'PARTE'],
  it: ['CAPITOLO', 'UNITÀ', 'MODULO', 'PARTE'],
  nl: ['HOOFDSTUK', 'EENHEID', 'MODULE', 'DEEL'],
  ru: ['ГЛАВА', 'ЧАСТЬ', 'МОДУЛЬ'],
  uk: ['РОЗДІЛ', 'ГЛАВА', 'ЧАСТИНА'],
  pl: ['ROZDZIAŁ', 'JEDNOSTKA', 'MODUŁ', 'CZĘŚĆ'],
  cs: ['KAPITOLA', 'JEDNOTKA', 'MODUL', 'ČÁST'],
  sk: ['KAPITOLA', 'JEDNOTKA', 'MODUL', 'ČASŤ'],
  sv: ['KAPITEL', 'ENHET', 'MODUL', 'DEL'],
  no: ['KAPITTEL', 'ENHET', 'MODUL', 'DEL'],
  da: ['KAPITEL', 'ENHED', 'MODUL', 'DEL'],
  fi: ['LUKU', 'YKSIKKÖ', 'MODUULI', 'OSA'],
  tr: ['ÜNİTE', 'BÖLÜM', 'MODÜL', 'KISIM'],
  el: ['ΚΕΦΑΛΑΙΟ', 'ΕΝΟΤΗΤΑ', 'ΜΕΡΟΣ'],
  he: ['פרק', 'יחידה', 'חלק'],
  bn: ['অধ্যায়', 'একক', 'অংশ'],
  ta: ['அத்தியாயம்', 'அலகு', 'பகுதி'],
  te: ['అధ్యాయం', 'యూనిట్', 'భాగం'],
  vi: ['CHƯƠNG', 'PHẦN', 'ĐƠN VỊ'],
  th: ['บทที่', 'หน่วยที่', 'ส่วนที่'],
  ko: ['단원', '장', '부'],
  ja: ['単元', '章', '部'],
  fa: ['فصل', 'بخش', 'واحد'],
  ur: ['باب', 'یونٹ', 'حصہ'],
  id: ['BAB', 'UNIT', 'MODUL', 'BAGIAN'],
  af: ['HOOFSTUK', 'EENHEID', 'MODULE', 'DEEL'],
  mr: ['प्रकरण', 'घटक', 'भाग'],
};

const escapeHeadingPrefix = (value: string): string =>
  value.replace(/\s+/g, '\\s+');

const catalogEntries = Object.values(SUPPORTED_LANGUAGES).flatMap((spec) => spec.headingPrefixes);
const catalogPrefixes = Array.from(new Set(catalogEntries));
const catalogLevel1Prefixes = Array.from(
  new Set(Object.values(CATALOG_LEVEL1_BY_LANGUAGE).flat())
);
const catalogLevel1Set = new Set(catalogLevel1Prefixes.map((value) => value.toLocaleUpperCase()));
const catalogLevel2Prefixes = catalogPrefixes.filter(
  (value) => !catalogLevel1Set.has(value.toLocaleUpperCase())
);

/** Level 1 prefixes may create separate PDF outputs. */
export const LEVEL1_PREFIXES = [
  'UNIT|CHAPTER|MODULE',
  'ምዕራፍ|አሃድ|ክፍሊ',
  'BOQONNAA',
  'الوحدة|وحدة|الفصل|فصل|الباب|باب',
  'CHAPITRE|UNITÉ|UNITE|CAPÍTULO|CAPITULO|UNIDAD|MÓDULO|MODULO',
  'SURA|KITENGO',
  'इकाई|अध्याय',
  '单元|章',
  ...catalogLevel1Prefixes.map(escapeHeadingPrefix),
].join('|');

/** Level 2 headings are retained for hierarchy but do not cut the top-level document. */
export const LEVEL2_PREFIXES = [
  'SECTION|SUBSECTION|TOPIC|SUBTOPIC|LESSON|PART',
  'ክፍል|ትምህርት|ርዕስ|ትምህርቲ|ኣርእስቲ',
  'KUTAA|BARNOOTA|MATA\\s+DUREE',
  'الدرس|درس|الجزء|جزء',
  'LEÇON|LECON|PARTIE|LECCIÓN|LECCION|PARTE',
  'SEHEMU|SOMO',
  'पाठ|भाग|खण्ड',
  '课|部分|节|章节',
  ...catalogLevel2Prefixes.map(escapeHeadingPrefix),
].join('|');

export const HEADING_PREFIXES = `(?:${LEVEL1_PREFIXES}|${LEVEL2_PREFIXES})`;

export const HEADING_NUMBERS =
  '[0-9]{1,4}|[IVXLCDM]{1,6}|[፩-፳]+|[٠-٩]+|[०-९]+|[一二三四五六七八九十百]+|' +
  'ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|ELEVEN|TWELVE|THIRTEEN|FOURTEEN|FIFTEEN|SIXTEEN|SEVENTEEN|EIGHTEEN|NINETEEN|TWENTY|' +
  'الأول|الأولى|الثاني|الثانية|الثالث|الثالثة|الرابع|الرابعة|الخامس|الخامسة|السادس|السادسة|السابع|السابعة|الثامن|الثامنة|التاسع|التاسعة|العاشر|العاشرة|' +
  'واحد|اثنين|ثلاثة|اربعة|أربعة|خمسة|ستة|سبعة|ثمانية|تسعة|عشرة|' +
  'एक|दो|तीन|चार|पांच|पाँच|छह|छः|सात|आठ|नौ|दस|' +
  'አንድ|ሁለት|ሦስት|ሶስት|አራት|አምስት|ስድስት|ሰባት|ስምንት|ዘጠኝ|አስር|' +
  'ሓደ|ክልተ|ሰለስተ|ኣርባዕተ|ሓሙሽተ|ሽድሽተ|ሾብዓተ|ሸሞንተ|ትሽዓተ|ዓሰርተ|' +
  'TOKKO|LAMA|SADII|AFUR|SHAN|JA\'A|TORBA|SADDEET|SAGAL|KUDHAN|' +
  'MOJA|MBILI|TATU|NNE|TANO|SITA|SABA|NANE|TISA|KUMI|' +
  'UN|UNE|DEUX|TROIS|QUATRE|CINQ|SIX|SEPT|HUIT|NEUF|DIX|' +
  'UNO|UNA|DOS|TRES|CUATRO|CINCO|SEIS|SIETE|OCHO|NUEVE|DIEZ';

export interface RawHeadingMatch {
  pageNumber: number;
  prefix: string; // e.g., 'UNIT', 'Chapter', 'Module', 'Lesson'
  numberValue: number;
  numberRaw: string; // e.g., '1', 'ONE', 'I'
  title: string;
  confidence: ConfidenceLevel;
  matchedLine: string;
  lineIndex: number;
  source: 'heading' | 'toc';
  level: HeadingHierarchyLevel;
}

export interface TocEntry {
  prefix: string;
  numberValue: number;
  numberRaw: string;
  title: string;
  /** Printed page number from the TOC, omitted when OCR lost it. */
  printedPage?: number;
  /** True when inferred from a child section or omitted because OCR lost it. */
  pageNumberInferred?: boolean;
  matchedLine: string;
  sourcePageNumber: number;
  level: HeadingHierarchyLevel;
}

/**
 * Classifies a heading prefix into Level 1 (top-level unit/chapter) or Level 2 (section/topic).
 */
export function classifyHeadingPrefix(prefix: string): HeadingHierarchyLevel {
  const clean = prefix.trim();
  const level1Regex = new RegExp(`^(?:${LEVEL1_PREFIXES})$`, 'i');
  if (level1Regex.test(clean)) return 1;
  return 2;
}

/**
 * Pre-compiled regular expressions for exercise and assessment detection.
 * Compiled once at module load to avoid thousands of RegExp object allocations per document,
 * and carefully structured without nested quantifiers to guarantee linear O(N) evaluation
 * with zero catastrophic backtracking (ReDoS).
 */
const EXERCISE_END = '(?:\\b|$|\\s|[:.\\-–—፡፤：、，?？])';

const REVIEW_EXERCISE_PATTERN = new RegExp(
  '^(?:(?:UNIT|CHAPTER|MODULE)\\s+[0-9IVXLCDM]+\\s*[:.\\-–—\\s]*)?(?:REVIEW\\s+QUESTIONS|REVIEW\\s+EXERCISES|UNIT\\s+REVIEW|CHAPTER\\s+REVIEW|MODULE\\s+REVIEW|UNIT\\s+SUMMARY(?:\\s+(?:AND|&)\\s+EXERCISES?)?|CHAPTER\\s+SUMMARY(?:\\s+(?:AND|&)\\s+EXERCISES?)?|SUMMARY\\s+(?:AND|&)\\s+(?:REVIEW|EXERCISES?)|SUMMARY\\s+AND\\s+REVIEW|END\\s+OF\\s+(?:UNIT|CHAPTER)\\s+EXERCISES|REVISION\\s+EXERCISES|SELF-ASSESSMENT|SELF-TEST|PRACTICE\\s+QUESTIONS|PRACTICE\\s+EXERCISES|STUDY\\s+QUESTIONS|ACTIVITIES|ACTIVITY\\s+[0-9]+(?:\\.[0-9]+)?)' + EXERCISE_END,
  'i'
);

const PART_EXERCISE_PATTERN = new RegExp(
  '^\\s*(?:PART|PARTIE|PARTE|भाग|الجزء|ክፍል|ክፍሊ|KUTAA|SEHEMU(?:\\s+ya)?|第)\\s*(?:[0-9IVXLCDM]+|[A-Z]|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|الأول|الثاني|الثالث|፩|፪|፫|፬|፭|[一二三四五六七八九十]+)?(?:\\s*부분|\\s*部分)?\\s*[:.\\-–—\\s፡፤：、，]+\\s*(?:TRUE\\s+OR\\s+FALSE|TRUE\\s*\\/\\s*FALSE|MULTIPLE\\s+CHOICE|FILL\\s+IN|MATCHING|SHORT\\s+ANSWER|COMPLETION|EXERCISES?|QUESTIONS?|REVIEW|PROBLEMS?|VRAI\\s+OU\\s+FAUX|CHOIX\\s+MULTIPLES|VERDADERO\\s+O\\s+FALSO|OPCI[ÓO]N\\s+M[ÚU]LTIPLE|KWELI\\s+AU\\s+SI\\s+KWELI|CHAGUO|እውነት|ምርጫ|ክፍት\\s+ቦታ|ሕቶታት|DHUGAA|FILANNOO|BAKKA\\s+DUWWAA|صواب|صح\\s+أم\\s+خطأ|اختيار|املأ|سؤال|सत्य|बहुविकल्पी|रिक्त|判断题|选择题|填空题)',
  'i'
);

// Atomic leader matching an optional exercise label/number without nested unbounded repetition
const EXERCISE_LEADER = '(?:(?:(?:ITEM|QUESTION|SECTION|PART|KUTAA|SEHEMU)\\b|(?:ክፍል|ክፍሊ))[:.\\-–—\\s፡፤：、，]*[0-9IVXLCDM፩-፭]*|[0-9IVXLCDM፩-፭]+)?[:.\\-–—\\s፡፤：、，]*';

const TRUE_FALSE_EXERCISE_PATTERN = new RegExp(
  '^\\s*' + EXERCISE_LEADER + '(?:TRUE\\s+OR\\s+FALSE|TRUE\\s*\\/\\s*FALSE|TRUE\\s+FALSE|VRAI\\s+OU\\s+FAUX|VERDADERO\\s+O\\s+FALSO|KWELI\\s+AU\\s+SI\\s+KWELI|እውነት\\s+ወይም\\s+ሐሰት|እውነት\\s*\\/\\s*ሐሰት|እውነት\\s+ወይም\\s+ሀሰት|ሓቂ\\s+ወይ\\s+ሓሶት|DHUGAA\\s+YKN\\s+SOBA|صح\\s+أم\\s+خطأ|صواب\\s+أو\\s+خطأ|सत्य\\s+या\\s+असत्य|判断题)' + EXERCISE_END,
  'i'
);

const MULTIPLE_CHOICE_EXERCISE_PATTERN = new RegExp(
  '^\\s*' + EXERCISE_LEADER + '(?:MULTIPLE\\s+CHOICE|CHOIX\\s+MULTIPLES?|QCM|OPCI[ÓO]N\\s+M[ÚU]LTIPLE|SELECCI[ÓO]N\\s+M[ÚU]LTIPLE|CHAGUO\\s+SAHIHI|MASWALI\\s+YA\\s+KUCHAGUA|ምርጫ|የምርጫ\\s+ጥያቄዎች|ናይ\\s+ምርጫ\\s+ሕቶታት|FILANNOO|GAAFFILEE\\s+FILANNOO|اختيار\\s+من\\s+متعدد|أسئلة\\s+الاختيار\\s+من\\s+متعدد|बहुविकल्पी|वस्तुनिष्ठ\\s+प्रश्न|单选题|多选题|选择题)' + EXERCISE_END,
  'i'
);

const FILL_MATCHING_EXERCISE_PATTERN = new RegExp(
  '^\\s*' + EXERCISE_LEADER + '(?:FILL\\s+IN\\s+THE\\s+BLANKS?|COMPLETION\\s+QUESTIONS?|MATCHING\\s+QUESTIONS?|MATCHING\\s+ITEMS?|MATCH\\s+COLUMN|MATCH\\s+THE\\s+FOLLOWING|REMPLIR\\s+LES\\s+BLANCS?|APPARIEMENT|COMPLETAR\\s+LOS\\s+ESPACIOS|RELACIONAR\\s+COLUMNAS|JAZA\\s+NAFASI\\s+ZILIZO\\s+WAZI|OANISHA|ክፍት\\s+ቦታውን\\s+ሙሉ|የማዛመድ\\s+ጥያቄዎች|ክፉት\\s+ቦታ\\s+ምምላእ|ምዝማድ|BAKKA\\s+DUWWAA\\s+GUUTUU|WALSIMSIISI|املأ\\s+الفراغ|أكمل\\s+الفراغ|صل\\s+بين\\s+العمودين|المطابقة|रिक्त\\s+स्थान\\s+भरें|सुमेलित\\s+कीजिए|填空题|连线题|匹配题)' + EXERCISE_END,
  'i'
);

const LOCALIZED_REVIEW_EXERCISE_PATTERN = new RegExp(
  '^\\s*(?:የክለሳ\\s+ጥያቄዎች|የምዕራፉ\\s+ማጠቃለያ|የክፍሉ\\s+ማጠቃለያ|የክለሳ\\s+መልመጃዎች|መልመጃ\\s+[0-9]+|ሕቶታት\\s+ክለሳ|መጠቃለሊ\\s+ምዕራፍ|GAAFFILEE\\s+IRRA-DEEBII|CUUNFAA\\s+BOQONNAA|GILGAALA\\s+IRRA-DEEBII|أسئلة\\s+المراجعة|مراجعة\\s+الوحدة|مراجعة\\s+الفصل|ملخص\\s+الوحدة|ملخص\\s+الفصل|تمارين|QUESTIONS\\s+DE\\s+R[ÉE]VISION|R[ÉE]SUM[ÉE]\\s+DU\\s+CHAPITRE|EXERCICES\\s+DE\\s+R[ÉE]VISION|PREGUNTAS\\s+DE\\s+REPASO|RESUMEN\\s+DEL\\s+CAP[ÍI]TULO|EJERCICIOS\\s+DE\\s+REPASO|MASWALI\\s+YA\\s+MARUDIO|MUHTASARI\\s+WA\\s+SURA|MAZOEZI|पुनरावलोकन\\s+प्रश्न|अध्याय\\s+सारांश|अभ्यास\\s+प्रश्न|本章小结|单元小结|复习题|课后习题|本章练习)' + EXERCISE_END,
  'i'
);

/**
 * Strips leading publisher decorative icons, activity symbols, and bullet glyphs (e.g. \u02AF 'ʯ')
 * while preserving legitimate text in English, Amharic, Afaan Oromo, Tigrinya, Arabic, etc.
 */
export function stripPublisherIcons(text: string): string {
  return text.normalize('NFKC').replace(/^[\u02AF\u2022\u25A0\u25CF\u25AA\u25C6\u25BA\u25B6\u2192\u037C\s*]+/u, '').trim();
}

/**
 * Detects Level 3 exercises, questions, reviews, and assessment headings
 * across English and all 9 supported localized languages.
 * These lines must NEVER trigger a top-level unit boundary or separate PDF.
 */
export function isExerciseOrReviewLine(line: string): boolean {
  const trimmed = stripPublisherIcons(line);
  if (!trimmed) return false;

  return (
    REVIEW_EXERCISE_PATTERN.test(trimmed) ||
    PART_EXERCISE_PATTERN.test(trimmed) ||
    TRUE_FALSE_EXERCISE_PATTERN.test(trimmed) ||
    MULTIPLE_CHOICE_EXERCISE_PATTERN.test(trimmed) ||
    FILL_MATCHING_EXERCISE_PATTERN.test(trimmed) ||
    LOCALIZED_REVIEW_EXERCISE_PATTERN.test(trimmed)
  );
}

/**
 * Detects Level 2 sections, subsections, and topics that belong inside a parent unit.
 */
export function isSectionOrSubheadingLine(line: string): boolean {
  const trimmed = stripPublisherIcons(line);
  if (!trimmed) return false;

  // Decimal numbered sections like "1.1 Ecosystem Dynamics", "2.4 Energy Flow", "3.1.2 Climate"
  if (/^\s*[0-9]+\.[0-9]+(?:\.[0-9]+)?\b/.test(trimmed)) {
    return true;
  }

  // Explicit decimal subsections with keywords e.g. "Section 2.4 - Energy Flow", "Unit 1.1 Topic Overview"
  if (/^\s*(?:UNIT|CHAPTER|MODULE|LESSON|PART|SECTION|SUBSECTION|TOPIC|SUBTOPIC)\s+[0-9]+\.[0-9]+/i.test(trimmed)) {
    return true;
  }

  // Non-decimal subsection keywords
  if (/^\s*(?:SUBSECTION|TOPIC|SUBTOPIC)\s+[0-9IVXLCDM]+/i.test(trimmed)) {
    return true;
  }

  return false;
}

/**
 * Parses Level 2 section and topic subheadings for secondary hierarchy level.
 */
export function parseSectionSubheading(
  line: string,
  lineIndex = 0,
  totalLinesOnPage = 1
): RawHeadingMatch | null {
  const trimmed = line.normalize('NFKC').replace(/[\u2010-\u2015]/g, '-').trim();
  if (!trimmed || trimmed.length < 3) return null;
  // Test math/content lines first (fast, strictly linear)
  if (isMathematicalOrContentLine(trimmed)) return null;
  if (isExerciseOrReviewLine(trimmed)) return null;

  // Pattern A: "Section 1.1 Photosynthesis" or "Section 1 - Photosynthesis"
  const m1 = trimmed.match(
    /^\s*(SECTION|SUBSECTION|TOPIC|LESSON|PART|ክፍል|ትምህርት|KUTAA|BARNOOTA)\s+([0-9]+(?:\.[0-9]+)?)\s*[:.\-–—\s]*(.*)$/i
  );
  if (m1) {
    const prefix = m1[1];
    const rawNum = m1[2];
    const numVal = parseFloat(rawNum) || 1;
    let title = m1[3]?.trim() || '';
    title = title.replace(/^[:.\-–—\s]+/, '').replace(/[:.\-–—\s]+$/, '');
    return {
      pageNumber: 0,
      prefix,
      numberValue: Math.floor(numVal * 10),
      numberRaw: rawNum,
      title: title ? `${prefix} ${rawNum} – ${title}` : `${prefix} ${rawNum}`,
      confidence: 'High',
      matchedLine: trimmed,
      lineIndex,
      source: 'heading',
      level: 2,
    };
  }

  // Pattern B: "1.1 Photosynthesis" or "2.4 Energy Flow" (strictly Level 2, reject tertiary 1.2.1)
  const m2 = trimmed.match(/^\s*([0-9]+\.[0-9]+)(?!\.[0-9])\s*[:.\-–—\s]+(.*)$/);
  if (m2) {
    const rawNum = m2[1];
    const majorNum = parseInt(rawNum.split('.')[0], 10);
    // Bounded major number check: In any textbook, section major numbers correspond to units (1 to 50).
    // Rejects technical standards like "802.11 standards" or decimal numbers like "0.05".
    if (majorNum <= 0 || majorNum > 50) {
      return null;
    }

    const numVal = parseFloat(rawNum) || 1;
    let title = m2[2]?.trim() || '';
    title = title.replace(/^[:.\-–—\s]+/, '').replace(/[:.\-–—\s]+$/, '');

    // Reject false-positive conversational or technical sentence prefixes in section titles
    // e.g. "802.11 is a wireless protocol", "4.1 provides the following", "1.2 standards"
    if (
      /^(?:is|are|was|were|refers|means|stands|can|will|has|have|provides|standards|such\s+as|for\s+example|including)\b/i.test(
        title
      )
    ) {
      return null;
    }

    // Long sentences ending in period are paragraph body text, not section titles
    if (trimmed.length > 80 && trimmed.endsWith('.')) {
      return null;
    }

    if (title.length >= 2 && !/^\d+$/.test(title)) {
      return {
        pageNumber: 0,
        prefix: 'Section',
        numberValue: Math.floor(numVal * 10),
        numberRaw: rawNum,
        title: `Section ${rawNum} – ${title}`,
        confidence: 'High',
        matchedLine: trimmed,
        lineIndex,
        source: 'heading',
        level: 2,
      };
    }
  }

  return null;
}

/**
 * Words/patterns that indicate a conversational sentence rather than a true heading
 */
const FALSE_POSITIVE_PREFIXES = [
  /^(in|as|according to|refer to|see|look at|review|from|during|end of|summary of|questions for|exercises in|throughout|after|before)s+/i,
  /^(we learned in|as discussed in|as seen in|as shown in|covered in|introduced in)s+/i,
  /^(note:|important:|recall that|remember:)s+/i,
  /^(step|hint|solution|answer|proof|sample\s+problem)\b/i,
];

const FALSE_POSITIVE_POSTFIXES = [
  /\b(we learned|we will learn|is discussed|was introduced|covers|explores|includes|focuses on|describes|contains|shows|consists of|deals with)\b/i,
  /\b(review\s+questions|review\s+exercises|practice\s+problems|end\s+of\s+chapter|chapter\s+review|unit\s+review|study\s+guide|self-test|self-assessment)\b/i,
  /\b(exercises|questions|problems|summary|review|glossary|index|notes|page|pages|fig|figure|table)\s*$/i,
];

function isMathematicalOrContentLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  // Coordinate pairs
  if (/^\(?\s*[-+]?\d*\.?\d+\s*,\s*[-+]?\d*\.?\d+\s*\)?$/i.test(trimmed)) return true;
  if (/^\(?\s*[a-z]\s*,\s*[a-z]\s*\)?$/i.test(trimmed)) return true;
  // Single table terms
  if (/^(input|output|domain|range|x|y|z|f\(x\)|value|total|sum)$/i.test(trimmed)) return true;
  if (/^(input|output)\s+[-+]?\d+/i.test(trimmed)) return true;
  // Pure numbers
  if (/^[-+]?\d*\.?\d+$/.test(trimmed)) return true;
  // Math expressions
  if (/^[a-z]\([a-z]\)\s*=/i.test(trimmed)) return true;
  if (/^[a-z]\s*=\s*[-+0-9a-z]/i.test(trimmed)) return true;
  if (/[=<>≤≥]/.test(trimmed) && /[+\-*/^0-9]/.test(trimmed)) return true;
  if (/[\^√π±≠≤≥]/.test(trimmed)) return true;
  if (/^[0-9+\-*/=<>^√π±≠≤≥()\s.,]+$/.test(trimmed) && trimmed.length > 2) return true;
  // Math problem stems
  if (/^(?:\d{1,3}[.)]\s*)?(let|if|find|solve|calculate|suppose|given|show that|prove that|determine|evaluate|consider|assume|draw|graph|simplify|factor|expand|compute|express|verify)\b/i.test(trimmed)) {
    return true;
  }
  return false;
}

/**
 * Regex for standard headings:
 * "UNIT 1: INTRODUCTION TO BIOLOGY"
 * "Unit 1 - Biology Basics"
 * "CHAPTER ONE   CELL STRUCTURE"
 * "Module 2. Photosynthesis"
 * "Lesson 3: Genetics"
 * "UNIT IV"
 */
const HEADING_REGEX = new RegExp(
  `^\\s*(${HEADING_PREFIXES})\\s+(${HEADING_NUMBERS})(?:\\b|(?=[^a-zA-Z0-9]))[:.\\-–—\\s]*(.*)$`,
  'i'
);

/**
 * Parses numeric value from string (e.g. '1', 'one', 'IV')
 */
export function parseUnitNumber(raw: string): number | null {
  if (!raw) return null;
  const clean = raw.trim();

  // 1. Try universal multilingual numeral parser
  const multi = parseMultilingualNumber(clean);
  if (multi !== null) {
    return multi;
  }

  const cleanLower = clean.toLowerCase();
  const intVal = parseInt(cleanLower, 10);
  if (!isNaN(intVal) && /^[0-9]+$/.test(cleanLower)) {
    return intVal;
  }

  if (WORD_NUMBERS[cleanLower] !== undefined) {
    return WORD_NUMBERS[cleanLower];
  }

  if (ROMAN_NUMERALS[cleanLower] !== undefined) {
    return ROMAN_NUMERALS[cleanLower];
  }

  if (ETHIOPIC_NUMERALS[clean] !== undefined) {
    return ETHIOPIC_NUMERALS[clean];
  }

  return null;
}

/**
 * Evaluates whether a line is a genuine unit/chapter heading vs conversational sentence
 */
export function isGenuineHeading(
  line: string,
  lineIndex = 0,
  totalLinesOnPage = 1
): RawHeadingMatch | null {
  const normalized = line.normalize('NFKC').replace(/[\u2010-\u2015]/g, '-').trim();
  const trimmed = normalized;
  if (!trimmed || trimmed.length < 2) return null;

  // Reject math and content expressions
  if (isMathematicalOrContentLine(trimmed)) return null;

  // Rule 0a: Strictly reject Level 3 exercises, questions, review questions, and summaries
  if (isExerciseOrReviewLine(trimmed)) {
    return null;
  }

  // Rule 0b: Strictly reject Level 2 decimal sections and subsections (e.g. 1.1, Section 2.4, Unit 1.1)
  if (isSectionOrSubheadingLine(trimmed)) {
    return null;
  }

  // Rule 0c: Reject subsections and general markers
  if (/^\s*(SUBSECTION|TOPIC|ACTIVITY|EXERCISE|REVIEW|SUMMARY|FIGURE|TABLE)\b/i.test(trimmed)) {
    return null;
  }

  // Rule 1: Check false positive sentence prefixes (e.g., "In Unit 2 we learned...")
  for (const regex of FALSE_POSITIVE_PREFIXES) {
    if (regex.test(trimmed)) {
      return null;
    }
  }

  // Rule 2: Check false positive sentence postfixes / verbs
  for (const regex of FALSE_POSITIVE_POSTFIXES) {
    if (regex.test(trimmed)) {
      return null;
    }
  }

  // Language Heuristic A: Chinese circumfix pattern e.g. "第一单元 导论" or "第1章 细胞结构"
  const chineseMatch = trimmed.match(
    /^\s*第\s*([0-9一二三四五六七八九十百]+)\s*(单元|章|课|部分|节|單元|課|部|節)[:.\-–—\s]*(.*)$/
  );
  if (chineseMatch) {
    const rawNum = chineseMatch[1].trim();
    const prefixName = chineseMatch[2].trim();
    let title = chineseMatch[3] ? chineseMatch[3].trim() : '';
    const numVal = parseUnitNumber(rawNum);
    if (numVal !== null) {
      title = title.replace(/^[:.\-–—\s]+/, '').replace(/[:.\-–—\s]+$/, '');
      const isLevel1 = ['单元', '章', '單元', '部'].includes(prefixName);
      return {
        pageNumber: 0,
        prefix: `第${prefixName}`,
        numberValue: numVal,
        numberRaw: rawNum,
        title: title ? `第${rawNum}${prefixName} – ${title}` : `第${rawNum}${prefixName}`,
        confidence: 'High',
        matchedLine: trimmed,
        lineIndex,
        source: 'heading',
        level: isLevel1 ? 1 : 2,
      };
    }
  }

  // Korean textbook headings commonly use the "제1단원" / "제1장" form.
  const koreanMatch = trimmed.match(
    /^\s*제\s*([0-9一二三四五六七八九十百]+)\s*(단원|장|과|부)[:.\-–—\s]*(.*)$/
  );
  if (koreanMatch) {
    const rawNum = koreanMatch[1].trim();
    const prefix = koreanMatch[2].trim();
    const numVal = parseUnitNumber(rawNum);
    if (numVal !== null) {
      const title = (koreanMatch[3] || '').trim();
      const isLevel1 = /^(단원|장|부)$/.test(prefix);
      return {
        pageNumber: 0,
        prefix,
        numberValue: numVal,
        numberRaw: rawNum,
        title: title ? `제${rawNum}${prefix} – ${title}` : `제${rawNum}${prefix}`,
        confidence: 'High',
        matchedLine: trimmed,
        lineIndex,
        source: 'heading',
        level: isLevel1 ? 1 : 2,
      };
    }
  }

  // Language Heuristic B: Swahili connecting particles "Sura ya 1", "Kitengo cha 2"
  const swahiliMatch = trimmed.match(
    /^\s*(SURA|SEHEMU|KITENGO|SOMO)\s+(?:ya|cha|la|wa)\s+([0-9IVXLCDM]+|MOJA|MBILI|TATU|NNE|TANO|SITA|SABA|NANE|TISA|KUMI)[:.\-–—\s]*(.*)$/i
  );
  if (swahiliMatch) {
    const prefix = swahiliMatch[1].trim();
    const rawNum = swahiliMatch[2].trim();
    let title = swahiliMatch[3] ? swahiliMatch[3].trim() : '';
    const numVal = parseUnitNumber(rawNum);
    if (numVal !== null) {
      title = title.replace(/^[:.\-–—\s]+/, '').replace(/[:.\-–—\s]+$/, '');
      const isLevel1 = /^(SURA|KITENGO)$/i.test(prefix);
      return {
        pageNumber: 0,
        prefix,
        numberValue: numVal,
        numberRaw: rawNum,
        title: title ? `${prefix} ${rawNum} – ${title}` : `${prefix} ${rawNum}`,
        confidence: 'High',
        matchedLine: trimmed,
        lineIndex,
        source: 'heading',
        level: isLevel1 ? 1 : 2,
      };
    }
  }

  // Rule 3: Regular match against heading patterns
  const match = trimmed.match(HEADING_REGEX);
  if (!match) return null;

  const prefix = match[1].trim();
  const rawNum = match[2].trim();
  let title = match[3] ? match[3].trim() : '';

  // Rule 4: Reject subsection decimals like Unit 1.1 or Chapter 2.4
  if (/^\.\d+/.test(title)) {
    return null;
  }

  const numVal = parseUnitNumber(rawNum);
  if (numVal === null) return null;

  // Clean title from punctuation at start/end
  title = title.replace(/^[:.\-–—\s]+/, '').replace(/[:.\-–—\s]+$/, '');

  // If the line is an unusually long paragraph sentence (> 120 chars) with period at end,
  // it is almost certainly a paragraph rather than a title heading
  if (trimmed.length > 120 && trimmed.endsWith('.')) {
    return null;
  }

  // Confidence scoring heuristics
  let confidence: ConfidenceLevel = 'Medium';

  // High confidence if:
  // - Appears in top 35% of the page
  // - Is all uppercase or Title Case
  // - Has an explicit title or separator
  const isTop = lineIndex <= Math.max(3, Math.floor(totalLinesOnPage * 0.35));
  const isUpper = prefix === prefix.toUpperCase();
  const hasTitle = title.length > 0;

  if (isTop && (isUpper || hasTitle)) {
    confidence = 'High';
  } else if (!isTop && !hasTitle) {
    confidence = 'Low';
  }

  const level = classifyHeadingPrefix(prefix);

  return {
    pageNumber: 0, // Assigned by caller
    prefix,
    numberValue: numVal,
    numberRaw: rawNum,
    title: title ? `${prefix} ${rawNum} – ${title}` : `${prefix} ${rawNum}`,
    confidence,
    matchedLine: trimmed,
    lineIndex,
    source: 'heading',
    level,
  };
}

/**
 * Identifies all Table of Contents pages (including multi-page / continued TOC).
 */
export function findTocPageNumbers(pages: PageTextData[]): Set<number> {
  const tocPages = new Set<number>();
  // For large documents (> 700 to 1,500 pages), scan up to 80 pages or while TOC pages continue
  const scanLimit = Math.min(pages.length, 80);

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const prevPageWasToc = tocPages.has(page.pageNumber - 1);
    // If beyond scanLimit and previous page wasn't TOC, stop scanning
    if (i >= scanLimit && !prevPageWasToc) {
      break;
    }

    const lines = page.lines;
    if (!lines || lines.length === 0) continue;

    // Check top 15 lines against all language-catalogue TOC titles.
    const catalogTocTitles = Object.values(SUPPORTED_LANGUAGES).flatMap((spec) => spec.tocKeywords);
    const hasExplicitTitle = lines.slice(0, 15).some((l) => {
      const upper = l.trim().normalize('NFKC').toLocaleUpperCase();
      const matchesCatalog = catalogTocTitles.some((keyword) => {
        const normalized = keyword.normalize('NFKC').toLocaleUpperCase();
        const compactScriptKeyword = /[\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/u.test(normalized);
        return upper === normalized || (compactScriptKeyword && upper.startsWith(normalized)) ||
          upper.startsWith(normalized + ' ') || upper.startsWith(normalized + ':') ||
          upper.startsWith(normalized + '：');
      });
      const matchesLegacy = /^(TABLE\s*OF\s*CONTENTS|CONTENTS|SOMMAIRE|TABLE\s*DES\s*MATI[ÈE]RES|INHALTSVERZEICHNIS|ማውጫ|የርዕስ\s*ማውጫ|የይዘት\s*ማውጫ|ትሕዝቶ|መውጫ|መርአዪ\s*ትሕዝቶ|BAAFATA|QABIYYEE|BAAFATA\s*QABIYYEE|الفهرس|المحتويات|جدول\s*المحتويات|فهرس\s*المحتويات|المحتوى|CONTENIDO|ÍNDICE|INDICE|TABLA\s*DE\s*CONTENIDO|YALIYOMO|JEDWALI\s*LA\s*YALIYOMO|विषय\s*सूची|अनुक्रमणिका|सामग्री|目录|目次|内容)(?:\b|$|\s|:)/i.test(upper);
      return matchesCatalog || matchesLegacy;
    });

    const isContinuedTitle = lines.slice(0, 12).some((l) => {
      const upper = l.trim().toUpperCase();
      return /^(CONTENTS\s*\(CONTINUED\)|TABLE OF CONTENTS\s*\(CONT\)|CONTENTS\s*CONT|CONTINUED|የቀጠለ|تابع\s*الفهرس)(?:\b|$|\s|:|\))/i.test(upper);
    });

    // Check if the page is clearly a body chapter opening (has UNIT OUTCOMES, objectives box, etc.)
    const isBodyChapterOpening = lines.some((l) =>
      /^\s*(?:UNIT\s+OUTCOMES|LEARNING\s+OBJECTIVES|AT\s+THE\s+END\s+OF\s+THIS\s+UNIT)\b/i.test(l.trim())
    );

    // Count lines matching TOC entry patterns
    const tocEntryCount = isBodyChapterOpening
      ? 0
      : lines.filter((l) => {
          const t = l.trim();
          if (t.length < 3) return false;
          // Filter out obvious chapter outcome/objective lines
          if (/^\s*(?:UNIT\s+OUTCOMES|AT\s+THE\s+END|LEARNING\s+OBJECTIVES)\b/i.test(t)) return false;
          // Dotted leaders or spaced leaders before trailing page number
          if (/[.\s_]{2,}\s*\d{1,4}\s*$/.test(t)) return true;
          // Heading prefix followed by text and page number
          if (new RegExp(`^(${HEADING_PREFIXES})\\s+.*?\\b\\d{1,4}\\s*$`, 'i').test(t)) return true;
          // Numbered / decimal section ending in a page number: e.g. "1.1 Unit Overview 1", "3.1 Unit Overview 81"
          if (
            /^\s*[0-9]+(?:\.[0-9]+)*\s+[A-Za-z\u1200-\u137F\u0600-\u06FF\u0900-\u097F\u4E00-\u9FFF].+?\s+\d{1,4}\s*$/.test(
              t
            )
          ) {
            return true;
          }
          return false;
        }).length;

    // Sparse-text OCR may keep the decimal numbering but emit printed page
    // numbers on separate lines. On a page immediately following a known TOC,
    // multiple numbered child rows are sufficient to mark a continued TOC.
    const decimalTocEntryCount = lines.filter((line) => {
      const normalized = line.trim().normalize('NFKC');
      return /^\s*[0-9]{1,3}\.[0-9]{1,2}\b\s*[\p{L}]/u.test(normalized) &&
        !isExerciseOrReviewLine(normalized);
    }).length;

    // Check if page contains unit headers inside a TOC (e.g. "UNIT 3 : APPLICATION SOFTWARE")
    const hasTocUnitHeader = lines.some((l) => {
      const line = l.trim();
      const headingPattern =
        '^(?:' + LEVEL1_PREFIXES + ')(?:\\s+(?:ya|cha|la))?\\s+(?:' + HEADING_NUMBERS + ')(?:\\b|(?=[^a-zA-Z0-9]))';
      return new RegExp(headingPattern, 'i').test(line);
    });

    if (
      !isBodyChapterOpening &&
      (hasExplicitTitle ||
        (isContinuedTitle && (tocEntryCount >= 1 || prevPageWasToc)) ||
        (prevPageWasToc && (tocEntryCount >= 2 || decimalTocEntryCount >= 2 || (hasTocUnitHeader && tocEntryCount >= 1))) ||
        tocEntryCount >= 3)
    ) {
      tocPages.add(page.pageNumber);
    }
  }

  return tocPages;
}

/**
 * Extracts structured entries from identified TOC pages.
 */
export function extractTocEntries(pages: PageTextData[], tocPageNumbers?: Set<number>): TocEntry[] {
  const targetTocPages = tocPageNumbers || findTocPageNumbers(pages);
  const entries: TocEntry[] = [];

  const TOC_REGEX = new RegExp(
    `^\\s*(${HEADING_PREFIXES})(?:\\s+ya|\\s+cha|\\s+la)?\\s*(${HEADING_NUMBERS})(?:\\b|(?=[^a-zA-Z0-9]))[:.\\-–—\\s]*(.*?)[.\\s_]{2,}\\s*([0-9٠-٩०-९\\d]{1,4})\\s*$`,
    'i'
  );

  const TOC_ALT_REGEX = new RegExp(
    `^\\s*(${HEADING_PREFIXES})(?:\\s+ya|\\s+cha|\\s+la)?\\s*(${HEADING_NUMBERS})(?:\\b|(?=[^a-zA-Z0-9]))[:.\\-–—\\s]*(.*?)\\s{2,}([0-9٠-٩०-९\\d]{1,4})\\s*$`,
    'i'
  );

  const TOC_SINGLE_SPACE_REGEX = new RegExp(
    `^\\s*(${HEADING_PREFIXES})(?:\\s+ya|\\s+cha|\\s+la)?\\s*(${HEADING_NUMBERS})(?:\\b|(?=[^a-zA-Z0-9]))[:.\\-–—\\s]*(.*?)\\s+([0-9٠-٩०-९\\d]{1,4})\\s*$`,
    'i'
  );

  const TOC_CHINESE_REGEX =
    /^\s*第\s*([0-9一二三四五六七八九十百]+)\s*(单元|章|课|部分|节|單元|課|部|節)[:.\-–—\s]*(.*?)[.\s_]{2,}\s*([0-9٠-٩०-९\d]{1,4})\s*$/;
  const TOC_CHINESE_ALT =
    /^\s*第\s*([0-9一二三四五六七八九十百]+)\s*(单元|章|课|部分|节|單元|課|部|節)[:.\-–—\s]*(.*?)\s{2,}([0-9٠-٩०-९\d]{1,4})\s*$/;

  const TOC_KOREAN_REGEX =
    /^\s*제\s*([0-9一二三四五六七八九十百]+)\s*(단원|장|과|부)[:.\-–—\s]*(.*?)[.\s_]{2,}\s*([0-9٠-٩०-९\d]{1,4})\s*$/;
  const TOC_KOREAN_ALT =
    /^\s*제\s*([0-9一二三四五六七八九十百]+)\s*(단원|장|과|부)[:.\-–—\s]*(.*?)\s{2,}([0-9٠-٩०-९\d]{1,4})\s*$/;

  for (const page of pages) {
    if (!targetTocPages.has(page.pageNumber)) continue;

    for (let l = 0; l < page.lines.length; l++) {
      const line = page.lines[l].normalize('NFKC').replace(/[\u2010-\u2015]/g, '-').trim();
      if (!line) continue;

      // Filter out Level 3 exercise / review lines
      if (isExerciseOrReviewLine(line)) continue;

      // Extract Level 2 decimal sections from TOC (e.g. "Section 1.1 Photosynthesis .... 7" or "1.1 Photosynthesis 7")
      const decMatch = line.match(
        /^\s*(?:(SECTION|SUBSECTION|TOPIC|LESSON|PART)\s+)?([0-9]+\.[0-9]+)[:.\-–—\s]*(.*?)(?:[.\s_]{2,}|\s{2,}|\s+)([0-9٠-٩०-९\d]{1,4})\s*$/i
      );
      if (decMatch) {
        const prefix = decMatch[1] || 'Section';
        const rawNum = decMatch[2];
        const majorNum = parseInt(rawNum.split('.')[0], 10);
        const numVal = Math.floor(parseFloat(rawNum) * 10);
        let title = decMatch[3]?.trim() || '';
        const rawPageStr = decMatch[4]?.trim();
        const printedPage = parseMultilingualNumber(rawPageStr);
        if (
          majorNum > 0 &&
          majorNum <= 50 &&
          numVal > 0 &&
          printedPage !== null &&
          printedPage > 0 &&
          title.length >= 2 &&
          !isExerciseOrReviewLine(title)
        ) {
          title = title.replace(/^[:.\-–—\s]+/, '').replace(/[:.\-–—\s]+$/, '');
          entries.push({
            prefix,
            numberValue: numVal,
            numberRaw: rawNum,
            title: title ? `${prefix} ${rawNum} – ${title}` : `${prefix} ${rawNum}`,
            printedPage,
            matchedLine: line,
            sourcePageNumber: page.pageNumber,
            level: 2,
          });
          continue;
        }
      }

      // Extract Level 1 parent units in TOC that do NOT have inline page numbers,
      // but inherit their starting page from the first child section on subsequent lines
      // e.g. "UNIT 1 : ORGANIZATION OF FILES" followed on line l + 1 by "1.1 Unit Overview 1"
      const prefixOnlyMatch = line.match(
        new RegExp(
          `^\\s*(${LEVEL1_PREFIXES})\\s+(${HEADING_NUMBERS})\\s*[:.\\-–—\\s]*(.*)$`,
          'i'
        )
      );
      if (prefixOnlyMatch) {
        const rawPrefix = prefixOnlyMatch[1].trim();
        const rawNum = prefixOnlyMatch[2].trim();
        let title = prefixOnlyMatch[3]?.trim() || '';
        const numVal = parseUnitNumber(rawNum);

        // Verify this line doesn't already have a trailing page number:
        const hasTrailingNum = /(?:[.\s_]{2,}|\s{2,}|\s+)[0-9٠-٩०-९\d]{1,4}\s*$/.test(line);
        if (!hasTrailingNum && numVal !== null && numVal > 0 && numVal <= 100) {
          // Look ahead up to 5 lines for first child section starting page
          let inheritedPrintedPage: number | null = null;
          for (let look = l + 1; look < Math.min(page.lines.length, l + 6); look++) {
            const nextL = page.lines[look].normalize('NFKC').replace(/[\u2010-\u2015]/g, '-').trim();
            // Decimal section match with page number: e.g. "1.1 Unit Overview 1"
            const childM = nextL.match(
              /^\s*(?:(?:SECTION|SUBSECTION|TOPIC|LESSON|PART)\s+)?(?:[0-9]+(?:\.[0-9]+)*)[:.\-–—\s]*(.*?)(?:[.\s_]{2,}|\s{2,}|\s+)([0-9٠-٩०-९\d]{1,4})\s*$/i
            );
            if (childM) {
              const cp = parseMultilingualNumber(childM[2]);
              if (cp !== null && cp > 0) {
                inheritedPrintedPage = cp;
                break;
              }
            }
            // General line ending with a page number
            const fallbackM = nextL.match(/(?:[.\s_]{2,}|\s{2,}|\s+)([0-9٠-٩०-९\d]{1,4})\s*$/);
            if (fallbackM && !isExerciseOrReviewLine(nextL)) {
              const cp = parseMultilingualNumber(fallbackM[1]);
              if (cp !== null && cp > 0) {
                inheritedPrintedPage = cp;
                break;
              }
            }
          }

          if (inheritedPrintedPage !== null) {
            title = title.replace(/^[:.\-–—\s]+/, '').replace(/[:.\-–—\s]+$/, '');
            entries.push({
              prefix: 'Unit',
              numberValue: numVal,
              numberRaw: rawNum,
              title: title ? `Unit ${rawNum} – ${title}` : `Unit ${rawNum}`,
              printedPage: inheritedPrintedPage,
              matchedLine: line,
              sourcePageNumber: page.pageNumber,
              level: 1,
            });
            continue;
          }
        }
      }

      // Extract Level 1 integer parent units from TOC (e.g. "1. Population Growth 1" or "2. Travel Behaviors .... 37")
      // Check both single-line and wrapped lines (e.g. "7.Branding Ethiopia and National" + "Identity 175")
      let candidateParentLine = line;
      let wrappedLinesConsumed = 0;
      if (
        /^\s*([0-9]{1,3})\s*\.\s*[A-Za-z]/.test(line) &&
        !/\s+[0-9٠-٩०-९\d]{1,4}\s*$/.test(line) &&
        l + 1 < page.lines.length
      ) {
        const nextRaw = page.lines[l + 1].normalize('NFKC').replace(/[\u2010-\u2015]/g, '-').trim();
        if (
          /\s+[0-9٠-٩०-९\d]{1,4}\s*$/.test(nextRaw) &&
          !/^\s*[0-9]+(?:\.[0-9]+)?\b/.test(nextRaw) &&
          !isExerciseOrReviewLine(nextRaw)
        ) {
          candidateParentLine = `${line} ${nextRaw}`;
          wrappedLinesConsumed = 1;
        }
      }

      const intParentMatch = candidateParentLine.match(
        /^\s*([0-9]{1,3})\s*\.\s*(.+?)(?:[.\s_]{2,}|\s{2,}|\s+)([0-9٠-٩०-९\d]{1,4})\s*$/
      );
      if (intParentMatch && !/^\s*[0-9]+\.[0-9]/.test(candidateParentLine)) {
        const rawNum = intParentMatch[1].trim();
        const numVal = parseInt(rawNum, 10);
        let title = intParentMatch[2]?.trim() || '';
        const rawPageStr = intParentMatch[3]?.trim();
        const printedPage = parseMultilingualNumber(rawPageStr);

        if (
          numVal > 0 &&
          numVal <= 100 &&
          printedPage !== null &&
          printedPage > 0 &&
          title.length >= 2 &&
          !isExerciseOrReviewLine(title) &&
          !/^\.\d+/.test(title)
        ) {
          title = title.replace(/^[:.\-–—\s]+/, '').replace(/[:.\-–—\s]+$/, '');
          entries.push({
            prefix: 'Unit',
            numberValue: numVal,
            numberRaw: rawNum,
            title: `Unit ${rawNum} – ${title}`,
            printedPage,
            matchedLine: candidateParentLine,
            sourcePageNumber: page.pageNumber,
            level: 1,
          });
          l += wrappedLinesConsumed;
          continue;
        }
      }

      // Scanned TOCs may separate the unit number, title, dotted leader and
      // printed page across several OCR lines. Page numbers are occasionally
      // emitted before their title row, so inspect both directions.
      if (!/\s+[0-9٠-٩०-९\d]{1,4}\s*$/.test(line)) {
        let parentNumberRaw: string | null = null;
        let parentTitle = '';
        let titleEndIndex = l;
        let separatePrintedPage: number | null = null;
        let printedPageLineIndex = -1;

        const inlineParent = line.match(/^\s*([0-9]{1,3})\s*\.\s*(.*?)\s*$/);
        const inlineParentTitle = (inlineParent?.[2] || '').replace(/[.\s_]+$/, '').trim();
        if (
          inlineParent &&
          inlineParentTitle.length > 0 &&
          !/^\s*[0-9]+\.[0-9]/.test(line)
        ) {
          parentNumberRaw = inlineParent[1];
          parentTitle = inlineParentTitle;
        } else {
          const numberOnlyParent = line.match(/^\s*([0-9]{1,3})\s*\.\s*$/);
          if (numberOnlyParent) {
            parentNumberRaw = numberOnlyParent[1];
            for (let titleIndex = l + 1; titleIndex < Math.min(page.lines.length, l + 4); titleIndex++) {
              const candidate = page.lines[titleIndex]
                .normalize('NFKC')
                .replace(/[\u2010-\u2015]/g, '-')
                .trim();
              if (!candidate || /^[.\s_…]+$/.test(candidate)) continue;
              if (/^\s*[0-9]{1,3}\s*\./.test(candidate) || /^\s*[0-9٠-٩०-९\d]{1,4}\s*$/.test(candidate)) {
                break;
              }

              const trailingPage = candidate.match(/^(.*?)[.\s_]{2,}\s*([0-9٠-٩०-९\d]{1,4})\s*$/);
              if (trailingPage) {
                parentTitle = trailingPage[1].replace(/[.\s_]+$/, '').trim();
                separatePrintedPage = parseMultilingualNumber(trailingPage[2]);
                printedPageLineIndex = titleIndex;
              } else {
                parentTitle = candidate.replace(/[.\s_]+$/, '').trim();
              }
              titleEndIndex = titleIndex;
              break;
            }
          }
        }

        if (
          parentNumberRaw &&
          parentTitle.length >= 2 &&
          parentTitle.length <= 100 &&
          !isExerciseOrReviewLine(parentTitle)
        ) {
          // A page number may follow the title after a dotted leader.
          if (separatePrintedPage === null) {
            for (
              let look = titleEndIndex + 1;
              look < Math.min(page.lines.length, titleEndIndex + 7);
              look++
            ) {
              const nextLine = page.lines[look]
                .normalize('NFKC')
                .replace(/[\u2010-\u2015]/g, '-')
                .trim();
              if (!nextLine) continue;
              if (/^\s*[0-9]{1,3}\s*\.\s*[0-9]/.test(nextLine)) break;
              if (/^\s*[0-9]{1,3}\s*\.\s*[A-Za-z]/.test(nextLine)) break;

              const pageOnlyMatch = nextLine.match(/^[.\s_]*([0-9٠-٩०-९\d]{1,4})[.\s_]*$/);
              if (pageOnlyMatch) {
                separatePrintedPage = parseMultilingualNumber(pageOnlyMatch[1]);
                printedPageLineIndex = look;
                break;
              }
              if (/^[.\s_…]+$/.test(nextLine)) continue;
              if (nextLine.length <= 2 && !/[\p{L}\p{N}]/u.test(nextLine)) continue;
              break;
            }
          }

          // Some PDF text extractors place a row's page number immediately
          // before its title rather than after it (as happened with Unit 2).
          if (separatePrintedPage === null && titleEndIndex === l) {
            for (let look = l - 1; look >= Math.max(0, l - 4); look--) {
              const previousLine = page.lines[look]
                .normalize('NFKC')
                .replace(/[\u2010-\u2015]/g, '-')
                .trim();
              if (!previousLine) continue;
              const pageOnlyMatch = previousLine.match(/^[.\s_]*([0-9٠-٩०-९\d]{1,4})[.\s_]*$/);
              if (pageOnlyMatch) {
                separatePrintedPage = parseMultilingualNumber(pageOnlyMatch[1]);
                break;
              }
              if (previousLine.length > 20) break;
            }
          }

          let pageNumberInferred = false;
          // If the parent title survived OCR but its page number did not,
          // infer only a provisional page from the first numbered child row.
          // This supports title recovery but is explicitly excluded from
          // printed-to-physical offset calibration below.
          if (separatePrintedPage === null) {
            const childPrefix = new RegExp(
              `^\\s*${parentNumberRaw}\\.[0-9]+\\b`
            );
            for (
              let look = titleEndIndex + 1;
              look < Math.min(page.lines.length, titleEndIndex + 28);
              look++
            ) {
              const childLine = page.lines[look]
                .normalize('NFKC')
                .replace(/[\u2010-\u2015]/g, '-')
                .trim();
              if (!childPrefix.test(childLine)) continue;
              const childPageMatch = childLine.match(/[.\s_]{2,}\s*([0-9٠-٩०-९\d]{1,4})\s*$/);
              let childPage = childPageMatch ? parseMultilingualNumber(childPageMatch[1]) : null;
              // Sparse-text OCR often emits a child row and its printed page
              // number as separate lines (for example "1.1 Listening Skills" / "2").
              if (childPage === null) {
                const followingLine = page.lines[look + 1]?.normalize('NFKC').trim() || '';
                if (/^[0-9٠-٩०-९\d]{1,4}$/.test(followingLine)) {
                  childPage = parseMultilingualNumber(followingLine);
                }
              }
              if (childPage !== null && childPage > 1) {
                separatePrintedPage = childPage - 1;
                pageNumberInferred = true;
              }
              break;
            }
          }

          const numberValue = parseInt(parentNumberRaw, 10);
          if (
            separatePrintedPage !== null &&
            numberValue > 0 &&
            numberValue <= 100 &&
            separatePrintedPage > 0
          ) {
            const cleanTitle = parentTitle.replace(/^[:.\-–—\s]+/, '').replace(/[:.\-–—\s]+$/, '');
            const alreadyAdded = entries.some(
              (entry) =>
                entry.level === 1 &&
                entry.numberValue === numberValue &&
                entry.printedPage === separatePrintedPage
            );
            if (!alreadyAdded) {
              entries.push({
                prefix: 'Unit',
                numberValue,
                numberRaw: parentNumberRaw,
                title: `Unit ${parentNumberRaw} – ${cleanTitle}`,
                printedPage: separatePrintedPage,
                pageNumberInferred,
                matchedLine: `${line} ${cleanTitle} ... ${separatePrintedPage}`,
                sourcePageNumber: page.pageNumber,
                level: 1,
              });
            }
            if (printedPageLineIndex >= 0) l = printedPageLineIndex;
            continue;
          }
        }
      }

      if (isSectionOrSubheadingLine(line)) continue;

      // Check Chinese, Japanese, and Korean ordinal heading forms first.
      let chMatch = line.match(TOC_CHINESE_REGEX) || line.match(TOC_CHINESE_ALT);
      if (!chMatch) chMatch = line.match(TOC_KOREAN_REGEX) || line.match(TOC_KOREAN_ALT);
      if (chMatch) {
        const rawNum = chMatch[1].trim();
        const prefixName = chMatch[2].trim();
        let title = chMatch[3] ? chMatch[3].trim() : '';
        const rawPageStr = chMatch[4].trim();
        const printedPage = parseMultilingualNumber(rawPageStr);
        const numVal = parseUnitNumber(rawNum);

        if (numVal !== null && printedPage !== null && printedPage > 0) {
          title = title.replace(/^[:.\-–—\s]+/, '').replace(/[:.\-–—\s]+$/, '');
          const isKorean = ['단원', '장', '과', '부'].includes(prefixName);
          const isLevel1 = ['单元', '章', '單元', '部', '단원', '장', '부'].includes(prefixName);
          const localizedPrefix = isKorean ? `제${prefixName}` : `第${prefixName}`;
          const localizedHeading = isKorean ? `제${rawNum}${prefixName}` : `第${rawNum}${prefixName}`;
          entries.push({
            prefix: localizedPrefix,
            numberValue: numVal,
            numberRaw: rawNum,
            title: title ? `${localizedHeading} – ${title}` : localizedHeading,
            printedPage,
            matchedLine: line,
            sourcePageNumber: page.pageNumber,
            level: isLevel1 ? 1 : 2,
          });
          continue;
        }
      }

      let match = line.match(TOC_REGEX);
      if (!match) {
        match = line.match(TOC_ALT_REGEX);
      }
      if (!match) {
        match = line.match(TOC_SINGLE_SPACE_REGEX);
      }
      if (!match) continue;

      const prefix = match[1].trim();
      const rawNum = match[2].trim();
      let title = match[3] ? match[3].trim() : '';
      const rawPageStr = match[4].trim();
      const printedPage = parseMultilingualNumber(rawPageStr);
      const numVal = parseUnitNumber(rawNum);

      if (numVal !== null && printedPage !== null && printedPage > 0) {
        title = title.replace(/^[:.\-–—\s]+/, '').replace(/[:.\-–—\s]+$/, '');
        const level = classifyHeadingPrefix(prefix);
        entries.push({
          prefix,
          numberValue: numVal,
          numberRaw: rawNum,
          title: title ? `${prefix} ${rawNum} – ${title}` : `${prefix} ${rawNum}`,
          printedPage,
          matchedLine: line,
          sourcePageNumber: page.pageNumber,
          level,
        });
      }
    }
  }

  // Sparse-text OCR can recognize a TOC title and its child section numbers
  // while dropping the parent unit number (for example "National Parks" then
  // "4.1 Listening Skills"). Recover only when at least two child rows confirm
  // the same major number and a nearby plausible title is present.
  const recoveredParentNumbers = new Set(
    entries.filter((entry) => entry.level === 1).map((entry) => entry.numberValue)
  );

  for (const page of pages) {
    if (!targetTocPages.has(page.pageNumber)) continue;

    const childRowsByMajor = new Map<number, Array<{ index: number; raw: string; printedPage: number | null }>>();
    for (let lineIndex = 0; lineIndex < page.lines.length; lineIndex++) {
      const raw = page.lines[lineIndex].normalize('NFKC').trim();
      const child = raw.match(/^\s*([0-9]{1,3})\s*\.\s*([0-9]{1,2})(?=$|[\s.])/);
      if (!child) continue;
      const major = Number.parseInt(child[1], 10);
      const minor = Number.parseInt(child[2], 10);
      if (major <= 0 || major > 100 || minor <= 0 || minor > 30) continue;
      const trailingPage = raw.match(/[.\s_…]{2,}\s*([0-9٠-٩०-९\d]{1,4})\s*$/);
      let printedPage = trailingPage ? parseMultilingualNumber(trailingPage[1]) : null;
      if (printedPage === null) {
        const next = page.lines[lineIndex + 1]?.normalize('NFKC').trim() || '';
        if (/^[0-9٠-٩०-९\d]{1,4}$/.test(next)) printedPage = parseMultilingualNumber(next);
      }
      const rows = childRowsByMajor.get(major) || [];
      rows.push({ index: lineIndex, raw, printedPage });
      childRowsByMajor.set(major, rows);
    }

    for (const [major, childRows] of childRowsByMajor.entries()) {
      if (recoveredParentNumbers.has(major) || childRows.length < 2) continue;
      const firstChild = childRows[0];
      let title = '';
      let titleLineIndex = -1;
      let titleLinePrintedPage: number | null = null;
      for (let candidateIndex = firstChild.index - 1; candidateIndex >= Math.max(0, firstChild.index - 7); candidateIndex--) {
        const raw = page.lines[candidateIndex].normalize('NFKC').replace(/[\u2010-\u2015]/g, '-').trim();
        if (!raw || isExerciseOrReviewLine(raw)) continue;
        if (/^[0-9٠-٩०-९\d]{1,4}$/.test(raw)) continue;
        if (/^[0-9]{1,3}\s*\.?\s*$/.test(raw)) continue;
        if (/^[0-9]{1,3}\s*\.\s*[0-9]{1,2}\b/.test(raw)) continue;
));
        if (parentRowMatch) {
          const titleWithPage = parentRowMatch[1].match(/^(.+?)[.\\s_…]{2,}\\s*([0-9٠-٩०-९\\d]{1,4})\\s*$/);
          const parentTitle = (titleWithPage ? titleWithPage[1] : parentRowMatch[1])
            .replace(/[.\\s_…]+$/, '')
            .replace(/^[:.\\-–—\\s]+/, '')
            .replace(/[:.\\-–—\\s]+$/, '')
            .trim();
          const parentLetterCount = (parentTitle.match(/\\p{L}/gu) || []).length;
          if (
            parentTitle.length >= 4 &&
            parentTitle.length <= 100 &&
            parentLetterCount >= 3 &&
            !/^(?:LISTENING|READING|VOCABULARY|GRAMMAR|SPEAKING|WRITING)\\s+SKILLS?$/i.test(parentTitle)
          ) {
            title = parentTitle;
            titleLineIndex = candidateIndex;
            titleLinePrintedPage = titleWithPage ? parseMultilingualNumber(titleWithPage[2]) : null;
            break;
          }
        }
        if (/^[0-9]{1,3}\\s*\\.\\s+\\S/.test(raw)) continue;
        if (/^(?:CONTENTS|TABLE\s+OF\s+CONTENTS|CONTENTS\s*\(CONTINUED\))\b/i.test(raw)) continue;
        if (/^[.\s_…]+$/.test(raw)) continue;
        const titleWithPage = raw.match(/^(.+?)[.\s_…]{2,}\s*([0-9٠-٩०-९\d]{1,4})\s*$/);
        const cleanedTitle = (titleWithPage ? titleWithPage[1] : raw).replace(/[.\s_…]+$/, '').replace(/^[:.\-–—\s]+/, '').replace(/[:.\-–—\s]+$/, '').trim();
        const letterCount = (cleanedTitle.match(/\p{L}/gu) || []).length;
        if (cleanedTitle.length < 4 || cleanedTitle.length > 100 || letterCount < 3) continue;
        if (/^(?:LISTENING|READING|VOCABULARY|GRAMMAR|SPEAKING|WRITING)\s+SKILLS?$/i.test(cleanedTitle)) continue;
        title = cleanedTitle;
        titleLineIndex = candidateIndex;
        titleLinePrintedPage = titleWithPage ? parseMultilingualNumber(titleWithPage[2]) : null;
        break;
      }
      if (!title || titleLineIndex < 0) continue;

      let explicitPrintedPage = titleLinePrintedPage;
      if (explicitPrintedPage === null) {
        const nearbyPages: Array<{ page: number; distance: number }> = [];
        const start = Math.max(0, titleLineIndex - 2);
        const end = Math.min(firstChild.index - 1, titleLineIndex + 2);
        for (let nearbyIndex = start; nearbyIndex <= end; nearbyIndex++) {
          const candidate = page.lines[nearbyIndex].normalize('NFKC').trim();
          if (!/^[0-9٠-٩०-९\d]{1,4}$/.test(candidate)) continue;
          const parsed = parseMultilingualNumber(candidate);
          if (parsed !== null && parsed > 0) nearbyPages.push({ page: parsed, distance: Math.abs(nearbyIndex - titleLineIndex) });
        }
        nearbyPages.sort((a, b) => a.distance - b.distance);
        explicitPrintedPage = nearbyPages[0]?.page ?? null;
      }

      const childPrintedPage = firstChild.printedPage ?? childRows.find((row) => row.printedPage !== null)?.printedPage ?? null;
      const pageNumberInferred = explicitPrintedPage === null;
      const printedPage = explicitPrintedPage ?? (childPrintedPage !== null ? childPrintedPage - 1 : null);
      if (printedPage !== null && printedPage <= 0) continue;

      entries.push({
        prefix: 'Unit',
        numberValue: major,
        numberRaw: String(major),
        title: 'Unit ' + major + ' – ' + title,
        ...(printedPage !== null ? { printedPage } : {}),
        pageNumberInferred,
        matchedLine: page.lines[titleLineIndex] + ' (parent number corroborated by ' + childRows.length + ' child rows)',
        sourcePageNumber: page.pageNumber,
        level: 1,
      });
      recoveredParentNumbers.add(major);
    }
  }
  return entries;
}

export interface UnitDetectionResult {
  parts: DetectedPart[];
  level1Parts?: DetectedPart[];
  level2Parts?: DetectedPart[];
  hasFrontMatter: boolean;
  frontMatterRange?: { start: number; end: number };
  isUncertain: boolean;
  uncertaintyReason?: string;
  assignedPagesCount: number;
  unassignedPagesCount: number;
  overallConfidence: ConfidenceLevel;
  overallConfidenceScore?: number; // 0 - 100 average heuristic detection score
  failedPages?: number[];
  isExtractionIncomplete?: boolean;
}

/**
 * Scans all physical pages to detect units and chapters, skips TOC pages during heading scan,
 * establishes printed-to-physical page offset when matching evidence exists,
 * and creates contiguous, verified page ranges.
 */
export function detectDocumentUnits(
  pages: PageTextData[],
  totalPages: number,
  originalFilename = 'Document',
  outlineSections?: DocumentSection[] | null,
  failedPages?: number[],
  onProgress?: (current: number, total: number) => void
): UnitDetectionResult {
  // 1. Identify all Table of Contents pages
  const tocPages = findTocPageNumbers(pages);

  // 2. Extract TOC entries FIRST so physical heading scans can corroborate parent units & titles
  const tocEntries = extractTocEntries(pages, tocPages);
  const parentTocEntries = tocEntries.filter((t) => t.level === 1);
  const parentTocMap = new Map<number, TocEntry>();
  for (const pt of parentTocEntries) {
    parentTocMap.set(pt.numberValue, pt);
  }

  // 3. Scan physical pages for genuine headings, SKIPPING all TOC pages
  const rawHeadings: RawHeadingMatch[] = [];
  const seenUnits = new Map<string, number>(); // key -> earliest physical page

  for (let idx = 0; idx < pages.length; idx++) {
    const page = pages[idx];
    if (onProgress && (idx % 20 === 0 || idx === pages.length - 1)) {
      onProgress(idx + 1, pages.length);
    }
    // CRITICAL: Never interpret Table of Contents entries as physical page headings!
    if (tocPages.has(page.pageNumber)) {
      continue;
    }

    // Scan all lines on the page (no limitation stopping after first match)
    for (let l = 0; l < page.lines.length; l++) {
      const line = page.lines[l];
      let match = isGenuineHeading(line, l, page.lines.length);
      if (!match) {
        match = parseSectionSubheading(line, l, page.lines.length);
      }

      // Check two-line or integer parent unit heading on physical page
      // e.g. "1. Population Growth" \n "Unit", "6.Migration" \n "Unit", "8. The Healing Power of" \n "Unit" \n "Plants"
      if (!match) {
        const intHeadMatch = line
          .normalize('NFKC')
          .replace(/[\u2010-\u2015]/g, '-')
          .trim()
          .match(/^\s*([0-9]{1,3})\s*\.\s*(.*)$/);

        if (intHeadMatch && !/^\s*[0-9]+\.[0-9]/.test(line)) {
          const rawNum = intHeadMatch[1].trim();
          const numVal = parseInt(rawNum, 10);
          const inlineTitle = intHeadMatch[2]?.trim() || '';

          // Check surrounding lines: previous 2 lines and next 3 lines for Unit / Chapter keywords
          const prevLines = page.lines
            .slice(Math.max(0, l - 2), l)
            .map((s) => s.normalize('NFKC').trim())
            .filter(Boolean);
          const nextLines = page.lines
            .slice(l + 1, l + 4)
            .map((s) => s.normalize('NFKC').trim())
            .filter(Boolean);
          const surrounding = [...prevLines, ...nextLines];

          // Standalone Unit keyword: e.g. "Unit" on its own line (or split "U" and "nit")
          const hasStandaloneUnitKeyword = surrounding.some((nl) =>
            /^\s*(?:UNIT|CHAPTER|MODULE|ምዕራፍ|ክፍል|BOQONNAA|الوحدة)\s*[:.\-–—\s]*$/i.test(nl) ||
            /^\s*U\s*$/i.test(nl) ||
            /^\s*nit\s*$/i.test(nl)
          );

          // Top of page constraint: genuine chapter/unit headings start in the header area (top 5 lines)
          const isTopOfPage = l <= 5;

          const tocParent = parentTocMap.get(numVal);
          const isEligibleParentHeading =
            numVal > 0 &&
            numVal <= 100 &&
            isTopOfPage &&
            hasStandaloneUnitKeyword &&
            (tocParent || (inlineTitle.length >= 2 && !isMathematicalOrContentLine(inlineTitle) && !isExerciseOrReviewLine(inlineTitle)));

          if (isEligibleParentHeading) {
            let cleanTitle = '';
            if (tocParent) {
              cleanTitle = tocParent.title;
            } else if (inlineTitle && inlineTitle.length >= 2) {
              cleanTitle = `Unit ${rawNum} – ${inlineTitle}`;
            } else if (nextLines.length > 0) {
              const nextTitleLine = nextLines.find(
                (nl) =>
                  !/^(?:UNIT|CHAPTER|MODULE|ምዕራፍ|ክፍል|BOQONNAA|الوحدة)(?:\b|$)/i.test(nl) &&
                  !/^U\s*$/i.test(nl) &&
                  !/^nit\s*$/i.test(nl) &&
                  !isExerciseOrReviewLine(nl) &&
                  !isSectionOrSubheadingLine(nl) &&
                  nl.length >= 2 &&
                  nl.length <= 80
              );
              cleanTitle = nextTitleLine ? `Unit ${rawNum} – ${nextTitleLine}` : `Unit ${rawNum}`;
            } else {
              cleanTitle = `Unit ${rawNum}`;
            }

            match = {
              pageNumber: page.pageNumber,
              prefix: 'Unit',
              numberValue: numVal,
              numberRaw: rawNum,
              title: cleanTitle,
              confidence: 'High',
              matchedLine: line,
              lineIndex: l,
              source: 'heading',
              level: 1,
            };
          }
        }
      }

      // Check multi-line standalone parent unit opening on physical page:
      // Pattern 1: Line l is "UNIT", Line l+1 is integer (e.g. "1"), Line l+2 is title (e.g. "ORGANIZATION OF FILES")
      // Pattern 2: Line l is "UNIT", Line l+1 is title (e.g. "ORGANIZATION OF FILES"), Line l+2/l+3 is integer (e.g. "1")
      if (!match && l <= 5 && l + 1 < page.lines.length) {
        const normLine = line.normalize('NFKC').replace(/[\u2010-\u2015]/g, '-').trim();
        const isStandalonePrefix = /^\s*(?:UNIT|CHAPTER|MODULE|ምዕራፍ|ክፍል|BOQONNAA|الوحدة)\s*[:.\-–—\s]*$/i.test(
          normLine
        );
        if (isStandalonePrefix) {
          const windowLines = page.lines
            .slice(l + 1, Math.min(l + 6, page.lines.length))
            .map((s) => s.normalize('NFKC').replace(/[\u2010-\u2015]/g, '-').trim());

          // Search for unit number in the window
          let detectedNumVal: number | null = null;
          let numIndex = -1;
          for (let wi = 0; wi < windowLines.length; wi++) {
            const wl = windowLines[wi];
            const parsed = parseUnitNumber(wl);
            if (parsed !== null && parsed > 0 && parsed <= 100 && /^\s*[0-9IVXLCDM]+\s*$/i.test(wl)) {
              detectedNumVal = parsed;
              numIndex = wi;
              break;
            }
          }

          if (detectedNumVal !== null && detectedNumVal > 0) {
            // Find candidate title lines in the window that are NOT the unit number, not outcomes, not exercises
            const titleParts: string[] = [];
            for (let wi = 0; wi < windowLines.length; wi++) {
              if (wi === numIndex) continue;
              const wl = windowLines[wi];
              if (
                wl.length >= 2 &&
                wl.length <= 100 &&
                !isExerciseOrReviewLine(wl) &&
                !isSectionOrSubheadingLine(wl) &&
                !isMathematicalOrContentLine(wl) &&
                !/^\s*(?:UNIT\s+OUTCOMES|LEARNING\s+OBJECTIVES|AT\s+THE\s+END|MAIN\s+CONTENTS|STUDENT\s+TEXTBOOK)\b/i.test(
                  wl
                )
              ) {
                titleParts.push(wl);
              } else if (/^\s*(?:UNIT\s+OUTCOMES|LEARNING\s+OBJECTIVES|AT\s+THE\s+END)\b/i.test(wl)) {
                break; // Stop collecting title when outcomes begin
              }
            }

            const tocParent = parentTocMap.get(detectedNumVal);
            const hasChapterOutcomes = page.lines.some((pl) =>
              /^\s*(?:UNIT\s+OUTCOMES|LEARNING\s+OBJECTIVES|AT\s+THE\s+END\s+OF\s+THIS\s+UNIT|MAIN\s+CONTENTS)\b/i.test(
                pl.trim()
              )
            );

            if (tocParent || hasChapterOutcomes || titleParts.length > 0) {
              const joinedTitle = titleParts.join(' ').replace(/[:.\-–—\s]+$/, '').trim();
              const finalTitle = tocParent
                ? tocParent.title
                : joinedTitle
                ? `Unit ${detectedNumVal} – ${joinedTitle}`
                : `Unit ${detectedNumVal}`;

              match = {
                pageNumber: page.pageNumber,
                prefix: 'Unit',
                numberValue: detectedNumVal,
                numberRaw: String(detectedNumVal),
                title: finalTitle,
                confidence: 'High',
                matchedLine: `${line} ${windowLines.slice(0, Math.max(numIndex + 1, 2)).join(' ')}`.trim(),
                lineIndex: l,
                source: 'heading',
                level: 1,
              };
              l += Math.max(numIndex + 1, titleParts.length, 1);
            }
          }
        }
      }

      if (match) {
        // Reject bare Part exercise dividers (e.g. "Part I:" or "Part II:" preceding an activity)
        const isBarePart =
          match.prefix.toUpperCase() === 'PART' &&
          (!match.title ||
            match.title.toLowerCase() === `part ${match.numberRaw.toLowerCase()}` ||
            match.title.toLowerCase() === `part ${match.numberRaw.toLowerCase()}:`);

        if (isBarePart) {
          const nextLines = page.lines
            .slice(l + 1, l + 4)
            .map((s) => s.trim())
            .filter(Boolean);

          const hasNextActivityOrExercise = nextLines.some(
            (nl) =>
              isExerciseOrReviewLine(nl) ||
              /^(?:instructions?|directions?|activity|questions?|answers?|matching|fill)\b/i.test(
                stripPublisherIcons(nl)
              )
          );

          const tocHasPart = tocEntries.some((t) => t.prefix.toUpperCase() === 'PART');
          if (hasNextActivityOrExercise || !tocHasPart) {
            continue; // Safely skip this false-positive exercise part!
          }
        }
      }

      if (!match) continue;

      // Check if heading has no title on line l (e.g. "UNIT ONE") and line l + 1 has the unit title
      if (
        match.title === `${match.prefix} ${match.numberRaw}` &&
        l + 1 < page.lines.length
      ) {
        const nextLine = page.lines[l + 1].trim();
        if (
          nextLine.length >= 2 &&
          nextLine.length <= 80 &&
          !isMathematicalOrContentLine(nextLine) &&
          !isExerciseOrReviewLine(nextLine) &&
          !isSectionOrSubheadingLine(nextLine) &&
          !isGenuineHeading(nextLine, l + 1, page.lines.length)
        ) {
          const cleanedSub = nextLine
            .replace(/^[:.\-–—\s]+/, '')
            .replace(/[:.\-–—\s]+$/, '');
          if (cleanedSub.length > 0) {
            match.title = `${match.prefix} ${match.numberRaw} – ${cleanedSub}`;
            match.matchedLine = `${match.matchedLine}\n${nextLine}`;
          }
        }
      }

      const key = `${match.prefix.toLowerCase()}_${match.numberValue}`;

      // Filter out repeated running headers at the top of subsequent pages
      if (seenUnits.has(key)) {
        const firstPage = seenUnits.get(key)!;
        if (page.pageNumber > firstPage) {
          // Same unit repeating on a later page (running header or citation)
          continue;
        }
      }

      match.pageNumber = page.pageNumber;
      rawHeadings.push(match);
      seenUnits.set(key, page.pageNumber);
    }
  }

  // OCR may miss a vertical "Unit" ribbon, split the title over lines, or
  // misread one or more letters/numbers. Corroborate the TOC title on physical
  // unit-opening pages with the textbook's learning-outcomes marker.
  const normalizePhysicalTitle = (value: string) =>
    value
      .normalize('NFKC')
      .toLocaleLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const levenshteinDistance = (left: string, right: string): number => {
    if (left === right) return 0;
    if (!left.length) return right.length;
    if (!right.length) return left.length;
    let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
    for (let row = 1; row <= left.length; row++) {
      const current = [row];
      for (let column = 1; column <= right.length; column++) {
        current[column] = Math.min(
          current[column - 1] + 1,
          previous[column] + 1,
          previous[column - 1] + (left[row - 1] === right[column - 1] ? 0 : 1)
        );
      }
      previous = current;
    }
    return previous[right.length];
  };

  const titleSimilarity = (left: string, right: string): number => {
    if (!left || !right) return 0;
    const editScore = 1 - levenshteinDistance(left, right) / Math.max(left.length, right.length);

    // OCR and TOC extraction can truncate the final word(s) of an otherwise
    // distinctive unit title. Accept a shared prefix only when it contains at
    // least three words and 12 characters; the learning-outcomes marker on the
    // physical page supplies the independent chapter-opening corroboration.
    const isDistinctivePrefix = (shorter: string, longer: string) =>
      shorter.length >= 12 &&
      shorter.split(' ').filter(Boolean).length >= 3 &&
      longer.startsWith(`${shorter} `);

    return isDistinctivePrefix(left, right) || isDistinctivePrefix(right, left)
      ? Math.max(editScore, 0.86)
      : editScore;
  };

  const titleMatchedByPage = new Map<number, TocEntry>();
  const matchedUnitNumbers = new Set<number>();

  for (const toc of parentTocEntries) {
    if (matchedUnitNumbers.has(toc.numberValue)) continue;
    const prefixAndNumber = `${toc.prefix} ${toc.numberRaw}`;
    const titleOnly = toc.title
      .slice(prefixAndNumber.length)
      .replace(/^[:.\-–—\s]+/, '')
      .trim();
    const expectedTitle = normalizePhysicalTitle(titleOnly);
    if (expectedTitle.length < 5) continue;

    let bestMatch:
      | { pageNumber: number; line: string; score: number }
      | null = null;

    for (const physicalPage of pages) {
      if (tocPages.has(physicalPage.pageNumber) || titleMatchedByPage.has(physicalPage.pageNumber)) {
        continue;
      }
      const topLines = physicalPage.lines.slice(0, 24);
      const hasLearningOutcomesMarker = topLines.some((candidate) =>
        /\b(?:LEARNING\s+OUTCOMES?|LEARNING\s+OBJECTIVES?|AT\s+THE\s+END\s+OF\s+THIS\s+UNIT|UNIT\s+OBJECTIVES?)\b/i.test(
          candidate.trim()
        )
      );
      if (!hasLearningOutcomesMarker) continue;

      // OCR sometimes separates a title into adjacent lines. Compare short
      // one-to-three-line windows, excluding the outcomes marker itself.
      const titleLines = topLines.filter(
        (candidate) =>
          candidate.trim().length >= 3 &&
          candidate.trim().length <= 100 &&
          !/\b(?:LEARNING\s+OUTCOMES?|LEARNING\s+OBJECTIVES?|AT\s+THE\s+END\s+OF\s+THIS\s+UNIT|UNIT\s+OBJECTIVES?)\b/i.test(
            candidate.trim()
          )
      );
      const candidates: string[] = [];
      for (let lineIndex = 0; lineIndex < titleLines.length; lineIndex++) {
        for (let width = 1; width <= 3 && lineIndex + width <= titleLines.length; width++) {
          candidates.push(titleLines.slice(lineIndex, lineIndex + width).join(' '));
        }
      }

      let pageBestScore = 0;
      let pageBestLine = '';
      for (const candidate of candidates) {
        const normalized = normalizePhysicalTitle(candidate);
        if (normalized.length < 4 || normalized.length > 140) continue;

        const variants = [normalized];
        let tokens = normalized.split(' ');
        // Leading OCR noise such as "5 2," / "VU," / "~v," is not part of
        // the chapter title. Keep the unmodified form as a candidate too.
        while (
          tokens.length > 1 &&
          (tokens[0].length <= 2 || /^\d{1,3}$/.test(tokens[0]))
        ) {
          tokens = tokens.slice(1);
          variants.push(tokens.join(' '));
        }

        const score = Math.max(...variants.map((variant) => titleSimilarity(variant, expectedTitle)));
        if (score > pageBestScore) {
          pageBestScore = score;
          pageBestLine = candidate;
        }
      }

      if (
        pageBestScore >= 0.78 &&
        (!bestMatch || pageBestScore > bestMatch.score)
      ) {
        bestMatch = {
          pageNumber: physicalPage.pageNumber,
          line: pageBestLine,
          score: pageBestScore,
        };
      }
    }

    // A strong title match plus a learning-outcomes marker is independent
    // evidence of a real unit opening. The 0.78 threshold tolerates observed
    // scan OCR errors (for example "Faimess" / "Fairness") while rejecting
    // loosely related page text.
    if (!bestMatch) continue;

    const matchedHeading: RawHeadingMatch = {
      pageNumber: bestMatch.pageNumber,
      prefix: toc.prefix,
      numberValue: toc.numberValue,
      numberRaw: toc.numberRaw,
      title: toc.title,
      confidence: bestMatch.score >= 0.9 ? 'High' : 'Medium',
      matchedLine: bestMatch.line,
      lineIndex: pages.find((page) => page.pageNumber === bestMatch!.pageNumber)?.lines.indexOf(bestMatch.line) ?? 0,
      source: 'heading',
      level: 1,
    };

    titleMatchedByPage.set(bestMatch.pageNumber, toc);
    matchedUnitNumbers.add(toc.numberValue);

    const existingHeadingIndex = rawHeadings.findIndex(
      (heading) =>
        heading.level === 1 &&
        heading.pageNumber === bestMatch!.pageNumber &&
        heading.numberValue === toc.numberValue
    );
    if (existingHeadingIndex >= 0) {
      rawHeadings[existingHeadingIndex] = matchedHeading;
    } else {
      rawHeadings.push(matchedHeading);
    }
  }

  // If a physical opening's number was misread by OCR, the TOC title match
  // supersedes that numeric heading on the same page; retain its other levels.
  if (titleMatchedByPage.size > 0) {
    const correctedHeadings = rawHeadings.filter((heading) => {
      if (heading.level !== 1) return true;
      const verifiedToc = titleMatchedByPage.get(heading.pageNumber);
      return !verifiedToc || heading.numberValue === verifiedToc.numberValue;
    });
    rawHeadings.splice(0, rawHeadings.length, ...correctedHeadings);
  }

  // Build Level 1 (Chapters/Units) and Level 2 (Sections/Topics) structures
  const level1Result = buildPartsForLevel(
    1,
    rawHeadings,
    tocEntries,
    totalPages,
    originalFilename,
    outlineSections,
    tocPages,
    pages
  );

  const level2Result = buildPartsForLevel(
    2,
    rawHeadings,
    tocEntries,
    totalPages,
    originalFilename,
    outlineSections,
    tocPages,
    pages
  );

  // Incomplete extraction safety: track failed or missing pages
  const extractedFailedPages: number[] = Array.from(
    new Set([
      ...(failedPages || []),
      ...pages.filter((p) => p.isFailed).map((p) => p.pageNumber),
    ])
  ).sort((a, b) => a - b);

  const isExtractionIncomplete = extractedFailedPages.length > 0;

  const adjustResultForFailures = (res: any) => {
    if (!isExtractionIncomplete) return res;

    const adjustedParts = res.parts.map((part: DetectedPart) => {
      const partFailedPages = extractedFailedPages.filter(
        (fp) => fp >= part.startPage && fp <= part.endPage
      );
      if (partFailedPages.length > 0) {
        return {
          ...part,
          confidence: 'Low' as ConfidenceLevel,
          confidenceScore: Math.min(part.confidenceScore ?? 50, 35),
          confidenceFactors: {
            ...part.confidenceFactors,
            explanation: `Text extraction failed on page(s) ${partFailedPages.join(', ')} covered by this unit.`,
          },
        };
      }
      return part;
    });

    const totalScore = adjustedParts.reduce((sum: number, p: DetectedPart) => sum + (p.confidenceScore ?? 35), 0);
    const overallConfidenceScore =
      adjustedParts.length > 0 ? Math.min(40, Math.round(totalScore / adjustedParts.length)) : 0;

    const failCount = extractedFailedPages.length;
    const failSummary = `(${extractedFailedPages.slice(0, 5).join(', ')}${extractedFailedPages.length > 5 ? '...' : ''})`;

    return {
      ...res,
      parts: adjustedParts,
      isUncertain: true,
      uncertaintyReason: `Text extraction failed on ${failCount} page(s) ${failSummary}. Unit boundaries cannot be guaranteed. Review boundaries before cutting or switch to Manual Split.`,
      overallConfidence: 'Low' as ConfidenceLevel,
      overallConfidenceScore,
      failedPages: extractedFailedPages,
      isExtractionIncomplete: true,
    };
  };

  const finalLevel1 = adjustResultForFailures(level1Result);
  const finalLevel2 = adjustResultForFailures(level2Result);

  const hasGenuineL1 = finalLevel1.parts.length > 0;
  const hasGenuineL2 = finalLevel2.parts.length > 0;

  let activeResult: any;
  if (hasGenuineL1) {
    activeResult = finalLevel1;
  } else if (hasGenuineL2) {
    activeResult = finalLevel2;
  } else {
    // Zero candidates across both hierarchy levels: Provide single manual fallback
    const baseName = originalFilename.replace(/\.pdf$/i, '');
    const isLikelyScanned = pages.length > 0 && pages.every((p) => !p.hasSubstantialText);
    const reason = isLikelyScanned
      ? 'This document appears to be scanned or image-only without an embedded text layer. Unit titles could not be extracted automatically. Please use Manual Split to specify your unit page ranges.'
      : 'No clear Unit, Chapter, or Section headings detected. Entire document provided as a single part. You can review or manually define unit page ranges.';

    activeResult = {
      parts: [
        {
          id: `part-${Date.now()}-1`,
          title: baseName || 'Full Document',
          startPage: 1,
          endPage: totalPages,
          filename: `${baseName || 'Document'}.pdf`,
          confidence: 'Low' as ConfidenceLevel,
          confidenceScore: 35,
          confidenceFactors: {
            headingProminence: 10,
            tocMatch: 0,
            sequentialAlignment: 15,
            reasonableLength: 10,
            explanation: 'No headings detected; entire document provided as single part.',
          },
          level: 1,
          source: 'manual' as const,
        },
      ],
      hasFrontMatter: false,
      isUncertain: true,
      uncertaintyReason: reason,
      assignedPagesCount: totalPages,
      unassignedPagesCount: 0,
      overallConfidence: 'Low' as ConfidenceLevel,
      overallConfidenceScore: 35,
    };
  }

  return {
    ...activeResult,
    level1Parts: finalLevel1.parts,
    level2Parts: finalLevel2.parts,
    failedPages: extractedFailedPages,
    isExtractionIncomplete,
  };
}

/**
 * DocuNexa 2.0 Heuristic Detection Scoring Formula:
 *
 * Total Score = S_heading + S_toc + S_seq + S_length (clamped between 0 and 100)
 *
 * 1. S_heading: Strong Visual Heading Prominence (0 to 25 points)
 *    - Outline bookmark or High-confidence physical heading in document text: +25
 *    - Standard physical heading match: +20
 *    - Inferred from Table of Contents calibration: +15
 *    - Manual fallback or unverified match: +10
 *
 * 2. S_toc: Table of Contents Match (0 to 25 points)
 *    - Corresponding entry verified in Table of Contents matching this unit number: +25
 *    - Document has no Table of Contents at all (neutral baseline): +15
 *    - Table of Contents exists, but unit heading is missing from TOC: +0
 *      (Produces diagnostic: "Heading found, but missing from Table of Contents")
 *
 * 3. S_seq: Sequential Numbering Alignment (0 to 25 points)
 *    - Number strictly follows previous unit (e.g. Unit 2 after Unit 1): +25
 *    - First unit (e.g. Unit 1) or standalone unit: +20
 *    - Gap in numbering (e.g. Unit 1 to Unit 4): +10
 *    - Out of order or duplicate number (e.g. Unit 3 after Unit 4): +5
 *
 * 4. S_length: Reasonable Section Page Length (0 to 25 points)
 *    - Standard textbook chapter length (5 to 80 pages): +25
 *    - Moderately short or long (2 to 4 pages, or 81 to 120 pages): +15
 *    - Extreme chapter length (1 page, or > 120 pages): +5
 *
 * Qualitative Badge Thresholds:
 * - High: Score >= 80
 * - Medium: 50 <= Score < 80
 * - Low: Score < 50
 *
 * Warning Flag:
 * - Any unit with Score < 60 is flagged with a warning icon and diagnostic explanation.
 */
export function calculatePartConfidence(
  part: {
    numberValue: number;
    startPage: number;
    endPage: number;
    source: 'heading' | 'toc' | 'manual' | 'outline';
    confidence: ConfidenceLevel;
    originalHeading?: string;
  },
  prevPartNumber: number | null,
  hasToc: boolean,
  inToc: boolean
): {
  score: number;
  level: ConfidenceLevel;
  factors: {
    headingProminence: number;
    tocMatch: number;
    sequentialAlignment: number;
    reasonableLength: number;
    explanation?: string;
  };
} {
  // 1. Heading prominence (0 - 25)
  let headingProminence = 15;
  if (part.source === 'outline' || part.confidence === 'High') {
    headingProminence = 25;
  } else if (part.source === 'heading') {
    headingProminence = 20;
  } else if (part.source === 'toc') {
    headingProminence = 15;
  } else if (part.source === 'manual') {
    headingProminence = 10;
  }

  // 2. TOC match (0 - 25)
  let tocMatch = 0;
  let tocNote = '';
  if (hasToc) {
    if (inToc) {
      tocMatch = 25;
    } else {
      tocMatch = 0;
      tocNote = 'Heading found, but missing from Table of Contents';
    }
  } else {
    tocMatch = 15; // neutral baseline when document has no TOC
  }

  // 3. Sequential numbering alignment (0 - 25)
  let sequentialAlignment = 20;
  let seqNote = '';
  if (part.numberValue > 0) {
    if (prevPartNumber === null) {
      sequentialAlignment = part.numberValue === 1 ? 25 : 20;
    } else if (part.numberValue === prevPartNumber + 1) {
      sequentialAlignment = 25;
    } else if (part.numberValue <= prevPartNumber) {
      sequentialAlignment = 5;
      seqNote = `Unit number (${part.numberValue}) does not sequentially follow Unit ${prevPartNumber}`;
    } else {
      sequentialAlignment = 10;
      seqNote = `Gap in numbering: skipped from Unit ${prevPartNumber} to Unit ${part.numberValue}`;
    }
  }

  // 4. Reasonable section page length (0 - 25)
  const pageCount = Math.max(1, part.endPage - part.startPage + 1);
  let reasonableLength = 25;
  let lenNote = '';
  if (pageCount >= 5 && pageCount <= 80) {
    reasonableLength = 25;
  } else if ((pageCount >= 2 && pageCount <= 4) || (pageCount >= 81 && pageCount <= 120)) {
    reasonableLength = 15;
    if (pageCount < 5) lenNote = `Unit is relatively short (${pageCount} pages)`;
    else lenNote = `Unit is relatively long (${pageCount} pages)`;
  } else {
    reasonableLength = 5;
    if (pageCount === 1) lenNote = 'Single-page unit; verify if this is only an introductory page';
    else lenNote = `Unusually large unit length (${pageCount} pages)`;
  }

  const score = Math.min(
    100,
    Math.max(0, headingProminence + tocMatch + sequentialAlignment + reasonableLength)
  );
  let level: ConfidenceLevel = 'High';
  if (score < 50) level = 'Low';
  else if (score < 80) level = 'Medium';

  const explanations: string[] = [];
  if (tocNote) explanations.push(tocNote);
  if (seqNote) explanations.push(seqNote);
  if (lenNote) explanations.push(lenNote);

  return {
    score,
    level,
    factors: {
      headingProminence,
      tocMatch,
      sequentialAlignment,
      reasonableLength,
      explanation: explanations.length > 0 ? explanations.join('. ') : undefined,
    },
  };
}

/**
 * Builds contiguous, non-overlapping parts for a specific hierarchy level (1 or 2).
 */
export function buildPartsForLevel(
  targetLevel: HeadingHierarchyLevel,
  rawHeadings: RawHeadingMatch[],
  tocEntries: TocEntry[],
  totalPages: number,
  originalFilename: string,
  outlineSections: DocumentSection[] | null | undefined,
  tocPages: Set<number>,
  pages: PageTextData[]
): {
  parts: DetectedPart[];
  hasFrontMatter: boolean;
  frontMatterRange?: { start: number; end: number };
  isUncertain: boolean;
  uncertaintyReason?: string;
  assignedPagesCount: number;
  unassignedPagesCount: number;
  overallConfidence: ConfidenceLevel;
  overallConfidenceScore: number;
} {
  const eligibleHeadings = rawHeadings.filter((h) => h.level === targetLevel);
  const eligibleTocEntries = tocEntries.filter((t) => t.level === targetLevel);

  // Map physical body headings
  const physicalMap = new Map<string, RawHeadingMatch>();
  for (const heading of eligibleHeadings) {
    const key = `${heading.prefix.toLowerCase()}_${heading.numberValue}`;
    if (!physicalMap.has(key) || heading.pageNumber < physicalMap.get(key)!.pageNumber) {
      physicalMap.set(key, heading);
    }
  }

  // Offset calibration
  const offsetEvidence: number[] = [];
  for (const toc of eligibleTocEntries) {
    if (toc.pageNumberInferred || toc.printedPage === undefined) continue;
    const key = `${toc.prefix.toLowerCase()}_${toc.numberValue}`;
    if (physicalMap.has(key)) {
      const physHeading = physicalMap.get(key)!;
      const offset = physHeading.pageNumber - toc.printedPage;
      offsetEvidence.push(offset);
    }
  }

  let consensusOffset: number | null = null;
  let isOffsetReliable = false;

  if (offsetEvidence.length > 0) {
    const freq = new Map<number, number>();
    for (const off of offsetEvidence) {
      freq.set(off, (freq.get(off) || 0) + 1);
    }
    let maxCount = 0;
    let tieAtMax = false;
    for (const [off, count] of freq.entries()) {
      if (count > maxCount) {
        maxCount = count;
        consensusOffset = off;
        tieAtMax = false;
      } else if (count === maxCount && count > 0) {
        tieAtMax = true;
      }
    }
    if (!tieAtMax && maxCount >= 2 && maxCount >= Math.ceil(offsetEvidence.length * 0.6)) {
      isOffsetReliable = true;
    }
  }

  // Candidate Units
  const candidateMap = new Map<
    string,
    {
      prefix: string;
      numberValue: number;
      title: string;
      physicalPage: number;
      confidence: ConfidenceLevel;
      source: 'heading' | 'toc' | 'manual' | 'outline';
      originalHeading?: string;
    }
  >();

  for (const [key, heading] of physicalMap.entries()) {
    candidateMap.set(key, {
      prefix: heading.prefix,
      numberValue: heading.numberValue,
      title: heading.title,
      physicalPage: heading.pageNumber,
      confidence: heading.confidence,
      source: 'heading',
      originalHeading: heading.matchedLine,
    });
  }

  let isUncertain = false;
  let uncertaintyReason = '';

  if (offsetEvidence.length >= 2 && !isOffsetReliable) {
    isUncertain = true;
    uncertaintyReason =
      'Conflicting Table of Contents page offsets were detected against physical document headings. Please verify the unit page ranges.';
  }

  for (const toc of eligibleTocEntries) {
    const key = `${toc.prefix.toLowerCase()}_${toc.numberValue}`;
    // Inferred parent pages only locate possible titles; never use them as
    // physical cut positions without an independent physical-heading match.
    if (toc.pageNumberInferred || toc.printedPage === undefined) continue;
    if (candidateMap.has(key)) {
      if (isOffsetReliable && consensusOffset !== null) {
        const calibratedPage = toc.printedPage + consensusOffset;
        const existing = candidateMap.get(key)!;
        // If physical candidate was recorded on a later page (e.g. running header on an odd page),
        // reconcile to the consensus-calibrated chapter opening page
        const physicalHeadingGap = existing.physicalPage - calibratedPage;
        // Never let a noisy TOC page number move a corroborated physical
        // chapter opening dozens of pages earlier. OCR can confuse a printed
        // page with a nearby row number (e.g. 60 -> 3); keep the physical
        // heading when the discrepancy is larger than a small scan/layout
        // tolerance, while still allowing a 1–3 page running-header correction.
        if (
          physicalHeadingGap > 0 &&
          physicalHeadingGap <= 3 &&
          calibratedPage >= 1 &&
          calibratedPage <= totalPages
        ) {
          existing.physicalPage = calibratedPage;
        }
      }
    } else {
      if (isOffsetReliable && consensusOffset !== null) {
        const calibratedPage = toc.printedPage + consensusOffset;
        if (calibratedPage >= 1 && calibratedPage <= totalPages) {
          candidateMap.set(key, {
            prefix: toc.prefix,
            numberValue: toc.numberValue,
            title: toc.title,
            physicalPage: calibratedPage,
            confidence: 'High',
            source: 'toc',
            originalHeading: toc.matchedLine,
          });
        }
      } else {
        // When a Level 2 TOC entry cannot use a trusted printed-page offset,
        // allow a conservative title-only physical-page match. This is useful
        // for textbooks that repeat a section title as a running header on
        // several pages. Choose the first exact match, mark the result uncertain,
        // and require the user to confirm its boundaries before cutting.
        let matchedPhysicalPage: number | null = null;
        if (targetLevel === 2) {
          const prefixAndNumber = `${toc.prefix} ${toc.numberRaw}`;
          const titleOnly = toc.title.startsWith(prefixAndNumber)
            ? toc.title.slice(prefixAndNumber.length).replace(/^[:.\-–—\s]+/, '').trim()
            : '';
          const normalizeComparableTitle = (value: string) =>
            value.normalize('NFKC').toLocaleLowerCase()
              .replace(/[\p{P}\p{S}]+/gu, ' ')
              .replace(/\s+/g, ' ')
              .trim();
          const expectedTitle = normalizeComparableTitle(titleOnly);
          if (expectedTitle.length >= 4) {
            for (const physicalPage of pages) {
              if (tocPages.has(physicalPage.pageNumber)) continue;
              const exactMatch = physicalPage.lines.some(
                (line) => normalizeComparableTitle(line) === expectedTitle
              );
              if (exactMatch && (matchedPhysicalPage === null || physicalPage.pageNumber < matchedPhysicalPage)) {
                matchedPhysicalPage = physicalPage.pageNumber;
              }
            }
          }
        }

        if (matchedPhysicalPage !== null) {
          candidateMap.set(key, {
            prefix: toc.prefix,
            numberValue: toc.numberValue,
            title: toc.title,
            physicalPage: matchedPhysicalPage,
            confidence: 'Medium',
            source: 'toc',
            originalHeading: toc.matchedLine,
          });
          isUncertain = true;
          uncertaintyReason =
            'A section start was inferred by matching its Table of Contents title on a physical page because a reliable page-number offset was unavailable. Please review and confirm the boundary before cutting.';
        } else {
          isUncertain = true;
          uncertaintyReason =
            'Printed page numbers in the Table of Contents could not be conclusively verified against physical document headings (requires at least 2 agreeing matches without conflict). Please verify the unit page ranges.';
        }
      }
    }
  }

  // Outlines
  if (outlineSections && outlineSections.length > 0) {
    const validOutlines = outlineSections.filter(
      (s) => s.level === targetLevel && !s.isUnresolved && s.startPage >= 1 && s.startPage <= totalPages
    );

    for (const outline of validOutlines) {
      const parsedHeading = isGenuineHeading(outline.title);
      let prefix = targetLevel === 1 ? 'Unit' : 'Section';
      let numberVal = 0;
      let unitTitle = outline.title;

      if (parsedHeading && parsedHeading.level === targetLevel) {
        prefix = parsedHeading.prefix;
        numberVal = parsedHeading.numberValue;
        unitTitle = parsedHeading.title;
      } else {
        const m = outline.title.match(
          /^\s*(UNIT|CHAPTER|MODULE|LESSON|PART|SECTION|SUBSECTION|TOPIC|ምዕራፍ|الفصل|CAPÍTULO|CHAPITRE|SURAT)\s+([0-9]{1,3}|[IVXLCDM]{1,6}|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|፩|፪|፫|፬|፭|፮|፯|፰|፱|፲)\b[:.\-–—\s]*(.*)$/i
        );
        if (m) {
          prefix = m[1];
          numberVal = parseMultilingualNumber(m[2]) || 0;
          unitTitle = outline.title;
        }
      }

      const key =
        numberVal > 0 ? `${prefix.toLowerCase()}_${numberVal}` : `outline_p${outline.startPage}`;

      if (candidateMap.has(key)) {
        const existing = candidateMap.get(key)!;
        existing.confidence = 'High';
        existing.source = 'outline';
      } else {
        candidateMap.set(key, {
          prefix,
          numberValue: numberVal,
          title: unitTitle,
          physicalPage: outline.startPage,
          confidence: 'High',
          source: 'outline',
          originalHeading: outline.title,
        });
      }
    }
  }

  // Fallback hierarchical grouping: if targetLevel === 1 and no explicit Level 1 units exist,
  // group decimal Level 2 sections (e.g. 1.1, 1.2, 2.1) under parent units
  if (targetLevel === 1 && candidateMap.size === 0) {
    const decimalEntries = [
      ...rawHeadings.filter((h) => h.level === 2 && /^\d+\.\d+/.test(h.numberRaw)),
      ...tocEntries.filter((t) => t.level === 2 && /^\d+\.\d+/.test(t.numberRaw)),
    ];
    if (decimalEntries.length >= 2) {
      const parentGroups = new Map<number, { minPage: number }>();
      for (const de of decimalEntries) {
        const parentNum = parseInt(de.numberRaw.split('.')[0], 10);
        if (parentNum > 0) {
          const tocPrintedPage = 'printedPage' in de ? (de as TocEntry).printedPage : undefined;
          const physPage =
            'pageNumber' in de && de.pageNumber > 0
              ? de.pageNumber
              : tocPrintedPage !== undefined && isOffsetReliable && consensusOffset !== null
              ? tocPrintedPage + consensusOffset
              : tocPrintedPage !== undefined
              ? tocPrintedPage
              : 0;
          if (physPage >= 1 && physPage <= totalPages) {
            if (!parentGroups.has(parentNum) || physPage < parentGroups.get(parentNum)!.minPage) {
              parentGroups.set(parentNum, { minPage: physPage });
            }
          }
        }
      }
      for (const [parentNum, grp] of parentGroups.entries()) {
        const key = `unit_${parentNum}`;
        candidateMap.set(key, {
          prefix: 'Unit',
          numberValue: parentNum,
          title: `Unit ${parentNum}`,
          physicalPage: grp.minPage,
          confidence: 'Medium',
          source: 'heading',
        });
      }
    }
  }

  const sortedCandidates = Array.from(candidateMap.values()).sort(
    (a, b) => a.physicalPage - b.physicalPage || a.numberValue - b.numberValue
  );

  const deduplicated: typeof sortedCandidates = [];
  for (const item of sortedCandidates) {
    if (deduplicated.length === 0) {
      deduplicated.push(item);
    } else {
      const last = deduplicated[deduplicated.length - 1];
      if (item.physicalPage > last.physicalPage) {
        deduplicated.push(item);
      }
    }
  }

  if (deduplicated.length === 0) {
    return {
      parts: [],
      hasFrontMatter: false,
      isUncertain: true,
      uncertaintyReason:
        targetLevel === 1
          ? 'No clear parent Unit or Chapter headings detected.'
          : 'No clear Section or Topic subheadings detected.',
      assignedPagesCount: 0,
      unassignedPagesCount: totalPages,
      overallConfidence: 'Low',
      overallConfidenceScore: 0,
    };
  }

  const parts: DetectedPart[] = [];
  const firstUnitStart = deduplicated[0].physicalPage;
  const hasFrontMatter = firstUnitStart > 1;
  const frontMatterRange = hasFrontMatter
    ? { start: 1, end: firstUnitStart - 1 }
    : undefined;

  for (let i = 0; i < deduplicated.length; i++) {
    const current = deduplicated[i];
    const startPage = current.physicalPage;

    let endPage = totalPages;
    if (i < deduplicated.length - 1) {
      endPage = Math.max(startPage, deduplicated[i + 1].physicalPage - 1);
    }

    const safeTitle = current.title.replace(/[:\-–—\s]+/g, ' ').trim();
    const filename = `${safeTitle}.pdf`;

    const prevNum = i > 0 ? deduplicated[i - 1].numberValue : null;
    const inToc =
      current.source === 'toc' ||
      eligibleTocEntries.some((t) => t.numberValue === current.numberValue && current.numberValue > 0);

    const confResult = calculatePartConfidence(
      {
        numberValue: current.numberValue,
        startPage,
        endPage,
        source: current.source,
        confidence: current.confidence,
        originalHeading: current.originalHeading,
      },
      prevNum,
      tocPages.size > 0,
      inToc
    );

    parts.push({
      id: `part-${Date.now()}-${i + 1}`,
      title: current.title,
      startPage,
      endPage,
      filename,
      confidence: confResult.level,
      confidenceScore: confResult.score,
      confidenceFactors: confResult.factors,
      level: (targetLevel === 2 ? 2 : 1) as 1 | 2,
      source: current.source,
      originalHeading: current.originalHeading,
    });
  }

  let assignedPagesCount = 0;
  for (const part of parts) {
    assignedPagesCount += Math.max(0, part.endPage - part.startPage + 1);
  }
  const unassignedPagesCount = Math.max(0, totalPages - assignedPagesCount);

  if (parts.length === 1 && totalPages > 15) {
    isUncertain = true;
    uncertaintyReason = `Only 1 unit detected across ${totalPages} pages. Review boundaries before cutting.`;
  }

  const totalScore = parts.reduce((sum, p) => sum + (p.confidenceScore ?? 75), 0);
  const overallConfidenceScore = parts.length > 0 ? Math.round(totalScore / parts.length) : 0;

  let overallConfidence: ConfidenceLevel = 'Medium';
  if (isUncertain || overallConfidenceScore < 50) {
    overallConfidence = 'Low';
  } else if (overallConfidenceScore >= 80) {
    overallConfidence = 'High';
  }

  return {
    parts,
    hasFrontMatter,
    frontMatterRange,
    isUncertain,
    uncertaintyReason,
    assignedPagesCount,
    unassignedPagesCount,
    overallConfidence,
    overallConfidenceScore,
  };
}

export interface CutEligibilityResult {
  canCut: boolean;
  reason?: string;
  requiresConfirmation: boolean;
}

/**
 * Validates whether cutting can proceed, enforcing that uncertain page boundaries
 * cannot be silently cut without explicit user review and confirmation.
 */
export function validateCutEligibility(
  isUncertain: boolean | undefined,
  isConfirmed: boolean | undefined,
  partsCount = 0,
  isValidRanges = true
): CutEligibilityResult {
  if (partsCount === 0) {
    return {
      canCut: false,
      requiresConfirmation: false,
      reason: 'No units defined for extraction.',
    };
  }

  if (!isValidRanges) {
    return {
      canCut: false,
      requiresConfirmation: false,
      reason: 'Page ranges contain validation errors.',
    };
  }

  if (isUncertain && !isConfirmed) {
    return {
      canCut: false,
      requiresConfirmation: true,
      reason: 'Page boundaries are uncertain and must be reviewed and confirmed before cutting.',
    };
  }

  return {
    canCut: true,
    requiresConfirmation: Boolean(isUncertain),
  };
}
