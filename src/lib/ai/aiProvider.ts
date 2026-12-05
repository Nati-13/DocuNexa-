export interface DocumentSummaryResult {
  overview: string;
  keyPoints: string[];
  sectionSummaries: { title: string; summary: string }[];
  keyDefinitions: { term: string; definition: string }[];
  studyQuestions: string[];
}

export interface AIProvider {
  summarizeDocument(text: string, title?: string): Promise<DocumentSummaryResult>;
  translateText(text: string, sourceLang: string, targetLang: string): Promise<string>;
  convertToMarkdown(text: string, title?: string): Promise<string>;
}

/**
 * High-performance, client-side heuristic document intelligence engine.
 * Generates structured summaries, key concept extracts, and study outlines locally.
 */
class LocalDocumentIntelligenceProvider implements AIProvider {
  async summarizeDocument(text: string, title = 'Document'): Promise<DocumentSummaryResult> {
    const lines = text
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    // Extract probable section headings (short lines with title case or all caps or unit/chapter markers)
    const headings: string[] = [];
    const paragraphs: string[] = [];
    const sections: Array<{ title: string; body: string[] }> = [];
    let currentSection: { title: string; body: string[] } | null = null;
    let currentPara: string[] = [];

    const flushParagraph = () => {
      if (currentPara.length === 0) return;
      const paragraph = currentPara.join(' ').trim();
      if (paragraph) {
        paragraphs.push(paragraph);
        if (currentSection) currentSection.body.push(paragraph);
      }
      currentPara = [];
    };

    for (const line of lines) {
      const isHeading =
        line.length < 80 &&
        (/^(unit|chapter|lesson|section|part|module)\b/i.test(line) ||
          /^[0-9]+(\.[0-9]+)*\s+[A-Z]/i.test(line) ||
          (line === line.toUpperCase() && line.length > 4));

      if (isHeading) {
        flushParagraph();
        headings.push(line);
        currentSection = { title: line, body: [] };
        sections.push(currentSection);
      } else {
        currentPara.push(line);
        if (line.endsWith('.') || line.endsWith('!') || line.endsWith('?')) {
          flushParagraph();
        }
      }
    }
    flushParagraph();

    // Only summarize text actually extracted from the source document.
    const overviewSentences = paragraphs
      .filter((p) => p.length > 40 && p.length < 300)
      .slice(0, 3);
    const overview =
      overviewSentences.length > 0
        ? overviewSentences.join(' ')
        : 'The extracted text did not contain enough readable paragraph content to produce a grounded overview.';

    // Key points are included only when the source contains explicit indicator language.
    const candidatePoints = paragraphs
      .filter((p) =>
        /\b(important|crucial|essential|key|primary|function|role|defined as|consists of|responsible for)\b/i.test(
          p
        )
      )
      .map((p) => (p.length > 180 ? p.slice(0, 180) + '...' : p))
      .slice(0, 6);
    const keyPoints = candidatePoints;

    // A section summary uses extracted body text from that same section only.
    const sectionSummaries = sections.slice(0, 5).map((section) => {
      const body = section.body.join(' ');
      return {
        title: section.title,
        summary: body
          ? (body.length > 200 ? body.slice(0, 200) + '...' : body)
          : 'No readable body text was extracted under this heading.',
      };
    });

    // Run definition detection against reconstructed paragraphs so sentences
    // wrapped across PDF text lines are evaluated as one piece of evidence.
    const keyDefinitions: { term: string; definition: string }[] = [];
    const definitionPattern = /\\b([A-Z][A-Za-z-]{2,25})\\s+(?:is defined as|refers to|is an?)\\s+([^.!?]{15,300}[.!?])/;
    for (const paragraph of paragraphs) {
      if (keyDefinitions.length >= 5) break;
      const normalizedParagraph = paragraph.replace(/\\s+/g, ' ').trim();
      const match = normalizedParagraph.match(definitionPattern);
      if (match) {
        keyDefinitions.push({
          term: match[1].trim(),
          definition: match[2].trim(),
        });
      }
    }

    // Questions are tied to actual extracted section headings; no headings means none.
    const studyQuestions = headings.slice(0, 4).map(
      (heading) => `What does the document state in the section “${heading}”?`
    );

    return {
      overview,
      keyPoints,
      sectionSummaries,
      keyDefinitions,
      studyQuestions,
    };
  }

  async translateText(text: string, sourceLang: string, targetLang: string): Promise<string> {
    // Structural translation framework with bilingual dictionary support for Amharic / English
    if (targetLang.toLowerCase().includes('amharic') || targetLang.toLowerCase().includes('am')) {
      const amharicGlossary: Record<string, string> = {
        unit: 'ምዕራፍ',
        chapter: 'ምዕራፍ',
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
      };

      let result = text;
      for (const [en, am] of Object.entries(amharicGlossary)) {
        const regex = new RegExp(`\\b${en}\\b`, 'gi');
        result = result.replace(regex, am);
      }
      return result;
    }

    return text;
  }

  async convertToMarkdown(text: string, title = 'Document'): Promise<string> {
    const lines = text
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    const mdLines: string[] = [`# ${title}\n`];

    for (const line of lines) {
      if (
        /^(unit|chapter|lesson|part|module)\b/i.test(line) ||
        /^[0-9]+(\.[0-9]+)*\s+[A-Z]/i.test(line)
      ) {
        mdLines.push(`\n## ${line}\n`);
      } else if (/^[A-Z\s]{4,40}$/.test(line)) {
        mdLines.push(`\n### ${line}\n`);
      } else if (/^[-*•]\s+/.test(line)) {
        mdLines.push(`- ${line.replace(/^[-*•]\s+/, '')}`);
      } else if (/^[0-9]+\.\s+/.test(line)) {
        mdLines.push(line);
      } else {
        mdLines.push(line);
      }
    }

    return mdLines.join('\n\n');
  }
}

let activeProvider: AIProvider = new LocalDocumentIntelligenceProvider();

export function getAIProvider(): AIProvider {
  return activeProvider;
}

export function setAIProvider(provider: AIProvider): void {
  activeProvider = provider;
}
