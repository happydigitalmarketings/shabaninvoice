export interface ParsedCsv {
  headers: string[];
  rows: Record<string, string>[];
  delimiter: string;
}

/**
 * Decodes a CSV/TSV File from ArrayBuffer, handling UTF-16LE/BE (common in Meta Lead Ads exports)
 * as well as UTF-8 with or without BOM.
 */
export const readCsvFileText = async (file: File): Promise<string> => {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }

  // Heuristic for BOM-less UTF-16LE/BE files
  const sampleLen = Math.min(bytes.length, 200);
  if (sampleLen >= 4) {
    let oddNulls = 0;
    let evenNulls = 0;
    for (let i = 0; i < sampleLen; i += 1) {
      if (bytes[i] === 0) {
        if (i % 2 === 1) oddNulls += 1;
        else evenNulls += 1;
      }
    }
    const threshold = sampleLen * 0.2;
    if (oddNulls > threshold && evenNulls === 0) {
      return new TextDecoder('utf-16le').decode(bytes);
    }
    if (evenNulls > threshold && oddNulls === 0) {
      return new TextDecoder('utf-16be').decode(bytes);
    }
  }

  return new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
};

const CANDIDATE_DELIMITERS = ['\t', ',', ';', '|'] as const;

/**
 * Detects the most likely delimiter by counting unquoted occurrences on the first non-empty line.
 */
export const detectCsvDelimiter = (text: string): string => {
  const firstLine =
    text
      .split(/\r\n|\n|\r/)
      .find((line) => line.trim().length > 0) || '';

  let bestDelimiter = ',';
  let bestCount = 0;

  for (const delim of CANDIDATE_DELIMITERS) {
    let count = 0;
    let inQuotes = false;
    for (let i = 0; i < firstLine.length; i += 1) {
      const ch = firstLine[i];
      if (ch === '"') {
        if (inQuotes && firstLine[i + 1] === '"') {
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (!inQuotes && ch === delim) {
        count += 1;
      }
    }

    if (count > bestCount) {
      bestCount = count;
      bestDelimiter = delim;
    }
  }

  return bestDelimiter;
};

/**
 * Parses a delimited text file (comma, tab, semicolon, or pipe) into headers and row objects.
 * Handles UTF-8 BOM, quoted values, delimiters/newlines inside quotes, and CRLF/LF.
 */
export const parseCsvText = (rawText: string, explicitDelimiter?: string): ParsedCsv => {
  const text = rawText.replace(/^\uFEFF/, '').replace(/\u0000/g, '');
  const delimiter = explicitDelimiter || detectCsvDelimiter(text);
  const matrix: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      matrix.push(row);
      row = [];
      field = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      matrix.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    matrix.push(row);
  }

  const nonEmptyRows = matrix.filter((r) => r.some((cell) => cell.trim() !== ''));
  if (nonEmptyRows.length === 0) {
    return { headers: [], rows: [], delimiter };
  }

  const rawHeaders = nonEmptyRows[0];
  const usedCounts = new Map<string, number>();
  const headers = rawHeaders.map((h, idx) => {
    const base = h.trim() || `Column ${idx + 1}`;
    const count = usedCounts.get(base) || 0;
    usedCounts.set(base, count + 1);
    return count === 0 ? base : `${base} (${count + 1})`;
  });

  const rows = nonEmptyRows.slice(1).map((cells) => {
    const obj: Record<string, string> = {};
    headers.forEach((header, idx) => {
      obj[header] = (cells[idx] ?? '').trim();
    });
    return obj;
  });

  return { headers, rows, delimiter };
};

const normalizeHeaderKey = (header: string) =>
  header.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Strips Meta/Facebook Lead Ads phone prefix such as "p:+919876543210".
 */
export const cleanCsvPhone = (value: string): string =>
  String(value || '').replace(/^p:\s*/i, '').trim();

/**
 * Finds the best matching CSV header for a target field using alias rules.
 * Skips excluded headers (e.g. ad_name, campaign_name) to prevent false matches on lead exports.
 */
export const detectCsvColumn = (
  headers: string[],
  aliases: string[],
  excludeHeaders: string[] = []
): string => {
  const excluded = new Set(excludeHeaders.map(normalizeHeaderKey));
  const normalized = headers
    .map((header) => ({
      header,
      key: normalizeHeaderKey(header),
    }))
    .filter((h) => !excluded.has(h.key));

  // Exact match first (respects alias priority order)
  for (const alias of aliases) {
    const exact = normalized.find((h) => h.key === alias);
    if (exact) return exact.header;
  }

  // Whole-word match second
  for (const alias of aliases) {
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(^|\\s)${escaped}(\\s|$)`);
    const wordMatch = normalized.find((h) => regex.test(h.key));
    if (wordMatch) return wordMatch.header;
  }

  return '';
};

const escapeCsvCell = (value: string | number | null | undefined): string => {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

/**
 * Triggers a browser download of a UTF-8 CSV file (with BOM for Excel compatibility).
 */
export const downloadCsvFile = (
  filename: string,
  headers: string[],
  rows: (string | number | null | undefined)[][]
): void => {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};
