import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import * as XLSX from 'xlsx';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import type {
  AuditSettings,
  EmployeeAuditRecord,
  ManualMatchCandidate,
  UploadParseDiagnostics,
  VerificationStatus,
} from '../src/types/audit.ts';

// Configure PDF.js worker for Node.js execution
const workerPath = path.resolve(
  process.cwd(),
  'node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs'
);
pdfjsLib.GlobalWorkerOptions.workerSrc = pathToFileURL(workerPath).href;

export interface ExcelEmployeeRow {
  rowIndex: number;
  worksheetName?: string;
  sourceHeaderRow?: number;
  uanColumnIndex?: number;
  ipNumberColumnIndex?: number;
  empCode: string;
  name: string;
  department: string;
  pfNumber: string | null;
  location: string | null;
  uan: string | null;
  ipNumber: string | null;
  attendanceDays: number;
  workingDays: number;
  grossWages: number;
  excelEE: number | null;
  excelIP: number | null;
}

export interface EpfEcrRow {
  lineNumber: number;
  uan: string | null;
  name: string;
  epfWages: number | null;
  epfEE: number | null;
}

export interface EsicIpRow {
  lineNumber: number;
  ipNumber: string | null;
  name: string;
  paidDays: number | null;
  wages: number | null;
  esicIP: number | null;
  reason?: string | null;
}

interface PdfTextToken {
  x: number;
  y: number;
  str: string;
}

interface PdfPageTokens {
  page: number;
  width: number;
  height: number;
  tokens: PdfTextToken[];
}

function cleanText(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val).replace(/\s+/g, ' ').trim();
}

function parseNullableNumber(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') {
    return Number.isFinite(val) ? Math.round(val) : null;
  }
  const str = cleanText(val);
  if (
    !str ||
    str === '-' ||
    str === '--' ||
    str === '—' ||
    str.toLowerCase() === 'blank' ||
    str.toLowerCase() === 'nil' ||
    str.toLowerCase() === 'n/a' ||
    str.toLowerCase() === 'na' ||
    str.toLowerCase() === 'null'
  ) {
    return null;
  }
  const cleaned = str.replace(/[*#₹,\s]/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? Math.round(num) : null;
}

function normalizeIdDigits(val: unknown, expectedLen?: number): string | null {
  if (val === null || val === undefined) return null;
  let raw = '';
  if (typeof val === 'number' && Number.isFinite(val)) {
    raw = Math.trunc(val).toString();
  } else {
    raw = cleanText(val);
  }
  if (!raw || /^(blank|na|n\/a|unmapped|-+|nil|null)$/i.test(raw)) return null;
  const digits = raw.replace(/\D/g, '');
  if (!digits || /^0+$/.test(digits)) return null;
  if (expectedLen && digits.length !== expectedLen) {
    if (digits.length < expectedLen - 2) return null;
  }
  return digits;
}

export function normalizePersonName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(mr|mrs|ms|miss|shri|smt|kumari|dr|md)\b\.?/g, (m) =>
      m.startsWith('md') ? 'mohammed' : ''
    )
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

function levenshteinAtMost(a: string, b: string, maxDistance: number): number | null {
  if (maxDistance < 0 || Math.abs(a.length - b.length) > maxDistance) return null;
  if (maxDistance >= Math.max(a.length, b.length)) return levenshtein(a, b);

  const infinity = maxDistance + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, j) =>
    j <= maxDistance ? j : infinity,
  );
  for (let i = 1; i <= a.length; i++) {
    const current = Array<number>(b.length + 1).fill(infinity);
    if (i <= maxDistance) current[0] = i;
    const start = Math.max(1, i - maxDistance);
    const end = Math.min(b.length, i + maxDistance);
    for (let j = start; j <= end; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + cost,
      );
    }
    previous = current;
  }
  return previous[b.length] <= maxDistance ? previous[b.length] : null;
}

interface PersonNameProfile {
  normalized: string;
  tokens: string[];
  sorted: string;
}

function createPersonNameProfile(name: string): PersonNameProfile {
  const normalized = normalizePersonName(name);
  const tokens = normalized.split(' ').filter(Boolean);
  return {
    normalized,
    tokens,
    sorted: [...tokens].sort().join(' '),
  };
}

function computeProfileSimilarity(
  profileA: PersonNameProfile,
  profileB: PersonNameProfile,
  tokenDistanceCache?: Map<string, number>,
  scoreFloor = 0,
): number {
  const a = profileA.normalized;
  const b = profileB.normalized;
  if (!a || !b) return 0;
  if (a === b) return 100;

  const tokensA = profileA.tokens;
  const tokensB = profileB.tokens;
  if (tokensA.length === 0 || tokensB.length === 0) return 0;

  const sortedA = profileA.sorted;
  const sortedB = profileB.sorted;
  if (sortedA === sortedB) return 96;

  // Token overlap + initial prefix matching (handles First Last vs First Middle Last)
  let matchedWeight = 0;
  const usedB = new Set<number>();
  for (const ta of tokensA) {
    let bestTokenScore = 0;
    let bestIdx = -1;
    for (let j = 0; j < tokensB.length; j++) {
      if (usedB.has(j)) continue;
      const tb = tokensB[j];
      if (ta === tb) {
        bestTokenScore = 1;
        bestIdx = j;
        break;
      }
      if ((ta.length === 1 && tb.startsWith(ta)) || (tb.length === 1 && ta.startsWith(tb))) {
        if (0.8 > bestTokenScore) {
          bestTokenScore = 0.8;
          bestIdx = j;
        }
      } else {
        const maxL = Math.max(ta.length, tb.length);
        const scoreUpperBound = 1 - Math.abs(ta.length - tb.length) / maxL;
        if (scoreUpperBound <= bestTokenScore) continue;

        const cacheKey = ta < tb ? `${ta}\u0000${tb}` : `${tb}\u0000${ta}`;
        let dist = tokenDistanceCache?.get(cacheKey);
        if (dist === undefined) {
          dist = levenshtein(ta, tb);
          // Keep the per-run cache bounded for unusually large challans.
          if (tokenDistanceCache && tokenDistanceCache.size < 50_000) {
            tokenDistanceCache.set(cacheKey, dist);
          }
        }
        const sim = 1 - dist / maxL;
        if (sim >= 0.7 && sim > bestTokenScore) {
          bestTokenScore = sim;
          bestIdx = j;
        }
      }
    }
    if (bestIdx !== -1) {
      usedB.add(bestIdx);
      matchedWeight += bestTokenScore;
    }
  }

  const maxTokens = Math.max(tokensA.length, tokensB.length);
  const minTokens = Math.min(tokensA.length, tokensB.length);
  const tokenScore = (matchedWeight / maxTokens) * 100;

  // Handle First+Last matching First+FatherName+Last cleanly (all tokens of shorter name found in longer name)
  let subsetBonusScore = 0;
  if (minTokens >= 2 && maxTokens - minTokens <= 2) {
    const subsetRatio = matchedWeight / minTokens;
    if (subsetRatio >= 0.85) {
      subsetBonusScore = subsetRatio * 88 - (maxTokens - minTokens) * 3;
    }
  }

  // The caller already has a current best candidate. Scores that cannot beat
  // it do not need full-string edit-distance work.
  let score = Math.max(tokenScore, subsetBonusScore, scoreFloor);
  const nameLengthUpperBound =
    (1 - Math.abs(a.length - b.length) / Math.max(a.length, b.length)) * 100;
  if (nameLengthUpperBound > score) {
    const maxLength = Math.max(a.length, b.length);
    const maxUsefulDistance = Math.ceil(maxLength * (1 - score / 100)) - 1;
    const distDirect = levenshteinAtMost(a, b, maxUsefulDistance);
    if (distDirect !== null) {
      score = Math.max(score, (1 - distDirect / maxLength) * 100);
    }
  }
  if (nameLengthUpperBound > score) {
    const maxLength = Math.max(sortedA.length, sortedB.length);
    const maxUsefulDistance = Math.ceil(maxLength * (1 - score / 100)) - 1;
    const distSorted = levenshteinAtMost(sortedA, sortedB, maxUsefulDistance);
    if (distSorted !== null) {
      score = Math.max(score, (1 - distSorted / maxLength) * 100);
    }
  }

  let finalScore = Math.round(score);
  // If both names have 2+ words and fewer than 1.4 tokens actually matched (e.g. only shared first name "Prakash Gaud" vs "Prakash Saw"),
  // prevent string edit distance on the shared word from causing false-positive matches.
  if (minTokens >= 2 && matchedWeight < 1.4) {
    finalScore = Math.min(finalScore, 62);
  }
  return finalScore;
}

export function computeNameSimilarity(nameA: string, nameB: string): number {
  return computeProfileSimilarity(createPersonNameProfile(nameA), createPersonNameProfile(nameB));
}

export interface IdentifierCorrectionOption {
  lineNumber: number;
  name: string;
  identifier: string;
  confidence: number;
}

export interface IdentifierCorrectionPreviewRow {
  key: string;
  kind: 'uan' | 'ipNumber';
  worksheetName: string;
  rowIndex: number;
  employeeName: string;
  employeeCode: string;
  currentValue: string | null;
  candidates: IdentifierCorrectionOption[];
  suggestedLineNumber: number | null;
}

interface ZipFileEntry {
  name: string;
  data: Buffer;
  method: number;
  flags: number;
  time: number;
  date: number;
  crc: number;
  compressedData?: Buffer;
}

const crc32Table = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < table.length; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = crc32Table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function readZipEntries(buffer: Buffer): ZipFileEntry[] {
  const minEocdOffset = Math.max(0, buffer.length - 65_557);
  let eocdOffset = -1;
  for (let offset = buffer.length - 22; offset >= minEocdOffset; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) { eocdOffset = offset; break; }
  }
  if (eocdOffset < 0) throw new Error('The generated Excel workbook could not be styled.');
  const entryCount = buffer.readUInt16LE(eocdOffset + 10);
  const centralOffset = buffer.readUInt32LE(eocdOffset + 16);
  const entries: ZipFileEntry[] = [];
  let offset = centralOffset;
  for (let index = 0; index < entryCount; index += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error('The generated Excel workbook archive is invalid.');
    const flags = buffer.readUInt16LE(offset + 8);
    const method = buffer.readUInt16LE(offset + 10);
    const time = buffer.readUInt16LE(offset + 12);
    const date = buffer.readUInt16LE(offset + 14);
    const crc = buffer.readUInt32LE(offset + 16);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength);
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const compressedData = buffer.subarray(dataStart, dataStart + compressedSize);
    let data: Buffer;
    if (method === 0) data = Buffer.from(compressedData);
    else if (method === 8) data = inflateRawSync(compressedData);
    else throw new Error('The generated Excel workbook uses an unsupported compression format.');
    if (data.length !== uncompressedSize) throw new Error('The generated Excel workbook archive is incomplete.');
    entries.push({ name, data, method, flags, time, date, crc, compressedData: Buffer.from(compressedData) });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function writeZipEntries(entries: ZipFileEntry[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let localOffset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const compressed = entry.compressedData ?? (entry.method === 0 ? entry.data : deflateRawSync(entry.data));
    const crc = entry.compressedData ? entry.crc : crc32(entry.data);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(entry.flags & ~0x0008, 6);
    local.writeUInt16LE(entry.method, 8);
    local.writeUInt16LE(entry.time, 10);
    local.writeUInt16LE(entry.date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    name.copy(local, 30);
    localParts.push(local, compressed);

    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(entry.flags & ~0x0008, 8);
    central.writeUInt16LE(entry.method, 10);
    central.writeUInt16LE(entry.time, 12);
    central.writeUInt16LE(entry.date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(entry.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(localOffset, 42);
    name.copy(central, 46);
    centralParts.push(central);
    localOffset += local.length + compressed.length;
  }
  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(localOffset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralDirectory, end]);
}

function addIdentifierStyles(stylesXml: string): { xml: string; indexes: { uan: number; ip: number; uanHeader: number; ipHeader: number } } {
  const countFor = (tag: string) => Number(stylesXml.match(new RegExp(`<${tag}\\b[^>]*\\bcount="(\\d+)"`))?.[1] ?? 0);
  const fontStart = countFor('fonts');
  const fillStart = countFor('fills');
  const borderStart = countFor('borders');
  const xfStart = countFor('cellXfs');
  const append = (tag: string, children: string, count: number) => {
    const closing = `</${tag}>`;
    if (!stylesXml.includes(closing)) throw new Error('The generated Excel workbook style table is invalid.');
    stylesXml = stylesXml.replace(new RegExp(`(<${tag}\\b[^>]*\\bcount=")\\d+("[^>]*>)`), `$1${count}$2`);
    stylesXml = stylesXml.replace(closing, `${children}${closing}`);
  };
  append('fonts',
    '<font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font>' +
    '<font><b/><color rgb="FF4338CA"/><sz val="10"/><name val="Calibri"/></font>' +
    '<font><b/><color rgb="FF0F766E"/><sz val="10"/><name val="Calibri"/></font>', fontStart + 3);
  append('fills',
    '<fill><patternFill patternType="solid"><fgColor rgb="FF4F46E5"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFEEF2FF"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF0F766E"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFECFDF5"/><bgColor indexed="64"/></patternFill></fill>', fillStart + 4);
  append('borders',
    '<border><left style="thin"><color rgb="FFD6DEEB"/></left><right style="thin"><color rgb="FFD6DEEB"/></right><top style="thin"><color rgb="FFD6DEEB"/></top><bottom style="thin"><color rgb="FFD6DEEB"/></bottom><diagonal/></border>', borderStart + 1);
  const uan = xfStart;
  const ip = xfStart + 1;
  const uanHeader = xfStart + 2;
  const ipHeader = xfStart + 3;
  const xf = (fontId: number, fillId: number, borderId: number, numberFormat = 49, horizontal = 'center') =>
    `<xf numFmtId="${numberFormat}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${horizontal}" vertical="center"/></xf>`;
  append('cellXfs',
    xf(fontStart + 1, fillStart + 1, borderStart) +
    xf(fontStart + 2, fillStart + 3, borderStart) +
    xf(fontStart, fillStart, borderStart, 0) +
    xf(fontStart, fillStart + 2, borderStart, 0), xfStart + 4);
  return { xml: stylesXml, indexes: { uan, ip, uanHeader, ipHeader } };
}

function applyIdentifierStylesToWorksheet(
  xml: string,
  columns: Array<{ index: number; headerRow: number; employeeRows: number[]; style: number; headerStyle: number }>,
): string {
  const toColumnName = (index: number) => {
    let name = '';
    for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) name = String.fromCharCode(65 + ((value - 1) % 26)) + name;
    return name;
  };
  const byRow = new Map<number, Map<string, number>>();
  for (const column of columns) {
    const headerStyles = byRow.get(column.headerRow + 1) ?? new Map<string, number>();
    headerStyles.set(toColumnName(column.index), column.headerStyle);
    byRow.set(column.headerRow + 1, headerStyles);
    for (const row of column.employeeRows) {
      const styles = byRow.get(row + 1) ?? new Map<string, number>();
      styles.set(toColumnName(column.index), column.style);
      byRow.set(row + 1, styles);
    }
  }
  return xml.replace(/<row\b([^>]*)>([\s\S]*?)<\/row>/g, (rowXml, attributes: string, contents: string) => {
    const rowNumber = Number(attributes.match(/\br="(\d+)"/)?.[1]);
    const desired = byRow.get(rowNumber);
    if (!desired) return rowXml;
    const existing = new Map<string, string>();
    let rest = contents.replace(/<c\b([^>]*)>([\s\S]*?)<\/c>|<c\b([^>]*)\/>/g, (cellXml: string, openAttrs: string, inner: string, selfAttrs: string) => {
      const cellAttrs = openAttrs ?? selfAttrs ?? '';
      const ref = cellAttrs.match(/\br="([A-Z]+)\d+"/)?.[1];
      if (!ref) return cellXml;
      const style = desired.get(ref);
      const styledAttrs = style === undefined ? cellAttrs : /\bs="\d+"/.test(cellAttrs)
        ? cellAttrs.replace(/\bs="\d+"/, `s="${style}"`)
        : `${cellAttrs} s="${style}"`;
      existing.set(ref, `<c${styledAttrs}>${inner ?? ''}</c>`);
      return '';
    });
    for (const [column, style] of desired) {
      if (existing.has(column)) continue;
      const cell = `<c r="${column}${rowNumber}" s="${style}"/>`;
      existing.set(column, cell);
    }
    const cells = Array.from(existing.entries()).sort((a, b) => columnIndexFromName(a[0]) - columnIndexFromName(b[0]));
    rest = cells.map(([, cell]) => cell).join('') + rest;
    return `<row${attributes}>${rest}</row>`;
  });
}

function columnIndexFromName(name: string): number {
  let index = 0;
  for (const char of name) index = index * 26 + char.charCodeAt(0) - 64;
  return index;
}

interface PdfIdentifierCandidate {
  lineNumber: number;
  name: string;
  identifier: string | null;
}

export function buildIdentifierCorrectionPreview(
  excelRows: ExcelEmployeeRow[],
  epfRows: EpfEcrRow[],
  esicRows: EsicIpRow[],
  scope: { uan: boolean; ipNumber: boolean } = { uan: true, ipNumber: true },
): IdentifierCorrectionPreviewRow[] {
  const preview: IdentifierCorrectionPreviewRow[] = [];
  const tokenDistanceCache = new Map<string, number>();
  const excelProfiles = excelRows.map((row) => createPersonNameProfile(row.name));

  const addIdentifierMatches = (
    kind: 'uan' | 'ipNumber',
    sourceRows: PdfIdentifierCandidate[],
    expectedLength: number,
    readCurrent: (row: ExcelEmployeeRow) => string | null,
    included: boolean,
  ) => {
    if (!included) return;
    const validSources = sourceRows
      .map((row) => ({ ...row, identifier: normalizeIdDigits(row.identifier, expectedLength) }))
      .filter((row): row is PdfIdentifierCandidate & { identifier: string } =>
        typeof row.identifier === 'string' && row.identifier.length === expectedLength,
      );
    const sourceProfiles = validSources.map((row) => createPersonNameProfile(row.name));
    const sourceTokenSets = sourceProfiles.map((profile) => new Set(profile.tokens));
    const sourceInitialSignatures = sourceProfiles.map((profile) => profile.tokens.map((token) => token[0]).sort().join(''));
    const sourceInitialPairs = sourceProfiles.map((profile) => {
      const initials = Array.from(new Set(profile.tokens.map((token) => token[0]))).sort();
      const pairs = new Set<string>();
      for (let left = 0; left < initials.length; left += 1) {
        for (let right = left + 1; right < initials.length; right += 1) pairs.add(`${initials[left]}${initials[right]}`);
      }
      return pairs;
    });
    const sourcesByCanonicalName = new Map<string, number[]>();
    const sourcesByToken = new Map<string, number[]>();
    const sourcesByInitialSignature = new Map<string, number[]>();
    const sourcesByInitialPair = new Map<string, number[]>();
    const addToIndex = (index: Map<string, number[]>, key: string, sourceIndex: number) => {
      if (!key) return;
      const sourceIndexes = index.get(key) ?? [];
      sourceIndexes.push(sourceIndex);
      index.set(key, sourceIndexes);
    };
    const initialPairKeys = (profile: PersonNameProfile): string[] => {
      const initials = Array.from(new Set(profile.tokens.map((token) => token[0]))).sort();
      const keys: string[] = [];
      for (let left = 0; left < initials.length; left += 1) {
        for (let right = left + 1; right < initials.length; right += 1) keys.push(`${initials[left]}${initials[right]}`);
      }
      return keys;
    };
    sourceProfiles.forEach((profile, sourceIndex) => {
      addToIndex(sourcesByCanonicalName, profile.sorted, sourceIndex);
      addToIndex(sourcesByInitialSignature, sourceInitialSignatures[sourceIndex], sourceIndex);
      for (const token of sourceTokenSets[sourceIndex]) addToIndex(sourcesByToken, token, sourceIndex);
      for (const pair of sourceInitialPairs[sourceIndex]) addToIndex(sourcesByInitialPair, pair, sourceIndex);
    });
    const rankedByEmployee: Array<{ employeeIndex: number; options: Array<IdentifierCorrectionOption & { sourceIndex: number }> }> = [];

    excelRows.forEach((employee, employeeIndex) => {
      const currentValue = readCurrent(employee);
      const employeeProfile = excelProfiles[employeeIndex];
      const employeeTokenSet = new Set(employeeProfile.tokens);
      const employeeInitialSignature = employeeProfile.tokens.map((token) => token[0]).sort().join('');
      const employeePairKeys = initialPairKeys(employeeProfile);
      const possibleSourceIndexes = new Set<number>();
      const addPossible = (sourceIndexes: number[] | undefined) => sourceIndexes?.forEach((sourceIndex) => possibleSourceIndexes.add(sourceIndex));
      addPossible(sourcesByCanonicalName.get(employeeProfile.sorted));
      addPossible(sourcesByInitialSignature.get(employeeInitialSignature));
      for (const token of employeeTokenSet) addPossible(sourcesByToken.get(token));
      for (const pair of employeePairKeys) addPossible(sourcesByInitialPair.get(pair));

      const candidateIndexes = Array.from(possibleSourceIndexes).filter((sourceIndex) => {
        const sourceProfile = sourceProfiles[sourceIndex];
        if (sourceProfile.sorted === employeeProfile.sorted || sourceProfile.normalized === employeeProfile.normalized) return true;
        if (sourceInitialSignatures[sourceIndex] === employeeInitialSignature) return true;
        let sharedTokens = 0;
        for (const token of employeeTokenSet) if (sourceTokenSets[sourceIndex].has(token)) sharedTokens += 1;
        if (sharedTokens >= 2) return true;
        let sharedInitialPairs = 0;
        for (const pair of employeePairKeys) {
          if (sourceInitialPairs[sourceIndex].has(pair)) sharedInitialPairs += 1;
        }
        return sharedInitialPairs >= 2;
      });
      const top: Array<IdentifierCorrectionOption & { sourceIndex: number }> = [];
      // A very broad name bucket is safer to leave unmatched than to score exhaustively.
      if (candidateIndexes.length > 250) {
        rankedByEmployee.push({ employeeIndex, options: top });
        return;
      }
      candidateIndexes.forEach((sourceIndex) => {
        const source = validSources[sourceIndex];
        const scoreFloor = top.length === 5 ? Math.max(54, top[4].confidence - 1) : 54;
        const confidence = computeProfileSimilarity(
          employeeProfile,
          sourceProfiles[sourceIndex],
          tokenDistanceCache,
          scoreFloor,
        );
        if (top.length === 5 && confidence <= scoreFloor) return;
        if (confidence < 55) return;
        top.push({
          lineNumber: source.lineNumber,
          name: source.name,
          identifier: source.identifier,
          confidence,
          sourceIndex,
        });
        top.sort((a, b) => b.confidence - a.confidence || a.lineNumber - b.lineNumber);
        if (top.length > 5) top.pop();
      });
      rankedByEmployee.push({ employeeIndex, options: top });
    });

    const strongCandidatesBySource = new Map<number, Array<{ employeeIndex: number; confidence: number }>>();
    for (const { employeeIndex, options } of rankedByEmployee) {
      for (const option of options) {
        if (option.confidence < 85) continue;
        const candidates = strongCandidatesBySource.get(option.sourceIndex) ?? [];
        candidates.push({ employeeIndex, confidence: option.confidence });
        strongCandidatesBySource.set(option.sourceIndex, candidates);
      }
    }
    for (const candidates of strongCandidatesBySource.values()) {
      candidates.sort((a, b) => b.confidence - a.confidence);
    }

    for (const { employeeIndex, options } of rankedByEmployee) {
      const employee = excelRows[employeeIndex];
      const worksheetName = employee.worksheetName ?? 'Sheet1';
      const suggested = options[0];
      const employeeNameIsUnique = Boolean(
        suggested &&
        suggested.confidence >= 85 &&
        suggested.confidence - (options[1]?.confidence ?? 0) >= 8,
      );
      const sourceCandidates = suggested
        ? (strongCandidatesBySource.get(suggested.sourceIndex) ?? [])
        : [];
      const sourceBelongsUniquelyToEmployee = Boolean(
        suggested &&
        sourceCandidates[0]?.employeeIndex === employeeIndex &&
        suggested.confidence - (sourceCandidates[1]?.confidence ?? 0) >= 8,
      );
      preview.push({
        key: JSON.stringify([kind, worksheetName, employee.rowIndex]),
        kind,
        worksheetName,
        rowIndex: employee.rowIndex,
        employeeName: employee.name,
        employeeCode: employee.empCode,
        currentValue: readCurrent(employee),
        candidates: options.map(({ sourceIndex: _sourceIndex, ...option }) => option),
        suggestedLineNumber: employeeNameIsUnique && sourceBelongsUniquelyToEmployee ? suggested!.lineNumber : null,
      });
    }
  };

  addIdentifierMatches(
    'uan',
    epfRows.map((row) => ({ lineNumber: row.lineNumber, name: row.name, identifier: row.uan })),
    12,
    (row) => row.uan,
    scope.uan,
  );
  addIdentifierMatches(
    'ipNumber',
    esicRows.map((row) => ({ lineNumber: row.lineNumber, name: row.name, identifier: row.ipNumber })),
    10,
    (row) => row.ipNumber,
    scope.ipNumber,
  );

  return preview;
}

export function buildCorrectedIdentifierWorkbook(
  excelBuffer: Buffer,
  fileName: string,
  excelRows: ExcelEmployeeRow[],
  epfRows: EpfEcrRow[],
  esicRows: EsicIpRow[],
  previewRows: IdentifierCorrectionPreviewRow[],
  scope: { uan: boolean; ipNumber: boolean },
): Buffer {
  if (excelRows.length === 0) throw new Error('No employee rows could be read from the payroll file.');

  const excelRowsByKey = new Map(
    excelRows.map((row) => [JSON.stringify([row.worksheetName ?? 'Sheet1', row.rowIndex]), row]),
  );
  const epfByLine = new Map(epfRows.map((row) => [row.lineNumber, row]));
  const esicByLine = new Map(esicRows.map((row) => [row.lineNumber, row]));
  const usedPdfRows = new Set<string>();
  const sourceCsvText = excelBuffer.toString('utf8').replace(/^\uFEFF/, '');
  const workbook = isLikelyCsvInput(excelBuffer, fileName)
    ? XLSX.read(sourceCsvText, { type: 'string', FS: detectCsvDelimiter(sourceCsvText), raw: true, cellDates: false })
    : XLSX.read(excelBuffer, { type: 'buffer', cellDates: true });
  const columnPlans = new Map<string, {
    uanColumn: number | null;
    ipColumn: number | null;
    headerRow: number;
    employeeRows: number[];
  }>();

  const setCell = (sheet: XLSX.WorkSheet, rowIndex: number, columnIndex: number, value: string) => {
    const cellAddress = XLSX.utils.encode_cell({ r: rowIndex, c: columnIndex });
    const previousCell = sheet[cellAddress] as XLSX.CellObject | undefined;
    sheet[cellAddress] = { ...previousCell, t: 's', v: value, z: 'General' };
    const range = sheet['!ref'] ? XLSX.utils.decode_range(sheet['!ref']) : { s: { r: 0, c: 0 }, e: { r: 0, c: 0 } };
    range.s.r = Math.min(range.s.r, rowIndex);
    range.s.c = Math.min(range.s.c, columnIndex);
    range.e.r = Math.max(range.e.r, rowIndex);
    range.e.c = Math.max(range.e.c, columnIndex);
    sheet['!ref'] = XLSX.utils.encode_range(range);
  };

  const rowsBySheet = new Map<string, ExcelEmployeeRow[]>();
  for (const row of excelRows) {
    const worksheetName = row.worksheetName ?? 'Sheet1';
    const sheetRows = rowsBySheet.get(worksheetName) ?? [];
    sheetRows.push(row);
    rowsBySheet.set(worksheetName, sheetRows);
  }

  for (const [worksheetName, sheetRows] of rowsBySheet) {
    const sheet = workbook.Sheets[worksheetName];
    if (!sheet) throw new Error(`Could not find the ${worksheetName} worksheet in the uploaded workbook.`);
    const firstEmployee = sheetRows[0];
    const range = sheet['!ref'] ? XLSX.utils.decode_range(sheet['!ref']) : null;
    const plan = {
      uanColumn: firstEmployee.uanColumnIndex !== undefined && firstEmployee.uanColumnIndex >= 0 ? firstEmployee.uanColumnIndex : null,
      ipColumn: firstEmployee.ipNumberColumnIndex !== undefined && firstEmployee.ipNumberColumnIndex >= 0 ? firstEmployee.ipNumberColumnIndex : null,
      headerRow: Math.max(0, (firstEmployee.sourceHeaderRow ?? 1) - 1),
      employeeRows: [...new Set(sheetRows.map((employee) => employee.rowIndex - 1))],
    };

    let nextColumn = Math.max(-1, range?.e.c ?? -1) + 1;
    if (scope.uan && plan.uanColumn === null) {
      plan.uanColumn = nextColumn++;
      setCell(sheet, plan.headerRow, plan.uanColumn, 'PF UAN No.');
    }
    if (scope.ipNumber && plan.ipColumn === null) {
      plan.ipColumn = nextColumn++;
      setCell(sheet, plan.headerRow, plan.ipColumn, 'ESIC IP No.');
    }

    const formatIdentifierColumn = (columnIndex: number | null, kind: 'uan' | 'ipNumber') => {
      if (columnIndex === null) return;
      const expectedLength = kind === 'uan' ? 12 : 10;
      for (const employee of sheetRows) {
        const address = XLSX.utils.encode_cell({ r: employee.rowIndex - 1, c: columnIndex });
        const cell = sheet[address] as XLSX.CellObject | undefined;
        const currentValue = kind === 'uan' ? employee.uan : employee.ipNumber;
        const normalized = normalizeIdDigits(currentValue, expectedLength);
        if (normalized?.length === expectedLength) {
          setCell(sheet, employee.rowIndex - 1, columnIndex, normalized);
        } else if (cell) {
          cell.z = 'General';
        }
      }
      const columns = sheet['!cols'] ?? [];
      const currentColumn = columns[columnIndex] ?? {};
      const desiredCharacters = kind === 'uan' ? 18 : 16;
      columns[columnIndex] = {
        ...currentColumn,
        wch: Math.max(currentColumn.wch ?? 0, desiredCharacters),
        wpx: Math.max(currentColumn.wpx ?? 0, desiredCharacters * 7),
      };
      sheet['!cols'] = columns;
    };

    formatIdentifierColumn(plan.uanColumn, 'uan');
    formatIdentifierColumn(plan.ipColumn, 'ipNumber');
    columnPlans.set(worksheetName, plan);
  }

  for (const match of previewRows) {
    const lineNumber = match.suggestedLineNumber;
    if (lineNumber === null) continue;
    const sourceKey = JSON.stringify([match.kind, lineNumber]);
    if (usedPdfRows.has(sourceKey)) continue;

    const worksheetName = match.worksheetName ?? 'Sheet1';
    const employee = excelRowsByKey.get(JSON.stringify([worksheetName, match.rowIndex]));
    if (!employee) throw new Error('An employee row could not be found in the uploaded workbook. Upload the file again.');
    const expectedLength = match.kind === 'uan' ? 12 : 10;
    const pdfName = match.kind === 'uan'
      ? epfByLine.get(lineNumber)?.name
      : esicByLine.get(lineNumber)?.name;
    const rawIdentifier = match.kind === 'uan'
      ? epfByLine.get(lineNumber)?.uan
      : esicByLine.get(lineNumber)?.ipNumber;
    const identifier = normalizeIdDigits(rawIdentifier, expectedLength);
    if (!pdfName || !identifier || identifier.length !== expectedLength) {
      continue;
    }
    if (computeNameSimilarity(employee.name, pdfName) < 85) {
      continue;
    }

    const sheet = workbook.Sheets[worksheetName];
    if (!sheet) throw new Error(`Could not find the ${worksheetName} worksheet in the uploaded workbook.`);
    usedPdfRows.add(sourceKey);
    const plan = columnPlans.get(worksheetName);
    if (!plan) throw new Error(`Could not prepare identifier columns for the ${worksheetName} worksheet.`);
    const columnIndex = match.kind === 'uan' ? plan.uanColumn : plan.ipColumn;
    if (columnIndex === null) continue;
    setCell(sheet, employee.rowIndex - 1, columnIndex, identifier);
  }

  const workbookBuffer = XLSX.write(workbook, {
    type: 'buffer',
    bookType: 'xlsx',
    cellStyles: true,
  }) as Buffer;
  const entries = readZipEntries(workbookBuffer);
  const stylesEntry = entries.find((entry) => entry.name === 'xl/styles.xml');
  if (!stylesEntry) throw new Error('The corrected workbook could not be styled.');
  const styledTable = addIdentifierStyles(stylesEntry.data.toString('utf8'));
  stylesEntry.data = Buffer.from(styledTable.xml, 'utf8');
  stylesEntry.compressedData = undefined;

  for (const [sheetIndex, worksheetName] of workbook.SheetNames.entries()) {
    const plan = columnPlans.get(worksheetName);
    if (!plan) continue;
    const columns = [
      scope.uan && plan.uanColumn !== null
        ? { index: plan.uanColumn, headerRow: plan.headerRow, employeeRows: plan.employeeRows, style: styledTable.indexes.uan, headerStyle: styledTable.indexes.uanHeader }
        : null,
      scope.ipNumber && plan.ipColumn !== null
        ? { index: plan.ipColumn, headerRow: plan.headerRow, employeeRows: plan.employeeRows, style: styledTable.indexes.ip, headerStyle: styledTable.indexes.ipHeader }
        : null,
    ].filter((column): column is NonNullable<typeof column> => column !== null);
    if (!columns.length) continue;
    const worksheetEntry = entries.find((entry) => entry.name === `xl/worksheets/sheet${sheetIndex + 1}.xml`);
    if (!worksheetEntry) throw new Error(`The ${worksheetName} worksheet could not be styled.`);
    worksheetEntry.data = Buffer.from(applyIdentifierStylesToWorksheet(worksheetEntry.data.toString('utf8'), columns), 'utf8');
    worksheetEntry.compressedData = undefined;
  }
  return writeZipEntries(entries);
}

function isSummaryOrBlankName(name: string): boolean {
  const n = name.toLowerCase().trim();
  if (!n || n.length < 2) return true;
  if (/^\d+$/.test(n)) return true;
  return /^(total|total amount|grand total|sub total|subtotal|summary|prepared by|checked by|approved by|signature|page \d+|sl\.?\s*no|sr\.?\s*no|names?|employee name|name of the person|emp\.?\s*code\s*no\.?)$/i.test(
    n
  );
}

/**
 * Scores a worksheet to distinguish true tabular Salary/Payroll sheets
 * from Salary Slip print sheets or Daily IN/OUT Attendance punch grids.
 */
function scorePayrollSheet(sheetName: string, grid: unknown[][]): { score: number; headerIdx: number } {
  if (grid.length < 2) return { score: -100, headerIdx: 0 };

  let isSalarySlip = false;
  let isAttendancePunch = false;

  const scanTextRows = Math.min(20, grid.length);
  for (let i = 0; i < scanTextRows; i++) {
    const row = grid[i] ?? [];
    const rowLower = row.map((c) => cleanText(c).toLowerCase()).filter(Boolean);
    const joined = rowLower.join(' ');
    if (
      joined.includes('salary slip') ||
      (rowLower.includes('earnings') && rowLower.includes('deductions')) ||
      joined.includes('empl. name :-')
    ) {
      isSalarySlip = true;
    }
    if (
      joined.includes('attendance sheet') ||
      (rowLower.includes('in') && rowLower.includes('tue') && rowLower.includes('wed'))
    ) {
      isAttendancePunch = true;
    }
  }

  let bestHeaderIdx = 0;
  let bestHeaderScore = -1;
  const headerScanLimit = Math.min(25, grid.length);
  const headerSignalRx = /\b(name|employee|employer|pf|epf|esic|esi|ip|contribution|contrib|deduction|share|uan|gross|basic|salary|wages|attendance|days|sr\.?\s*no)\b/i;

  for (let i = 0; i < headerScanLimit; i++) {
    const row = grid[i] ?? [];
    let rowScore = 0;
    let nonNumericHeaders = 0;

    const startRow = Math.max(0, i - 2);
    const width = Math.max(row.length, ...grid.slice(startRow, i).map((parentRow) => parentRow?.length ?? 0));
    const candidateHeaders = Array.from({ length: width }, (_, column) => {
      const values: string[] = [];
      for (let rowIndex = startRow; rowIndex <= i; rowIndex += 1) {
        const raw = cleanText(grid[rowIndex]?.[column]);
        if (!raw || /^\d+$/.test(raw)) continue;
        if (rowIndex < i && !headerSignalRx.test(raw)) continue;
        values.push(raw);
      }
      return values.join(' ')
        .replace(/\bp\.?\s*f\.?/gi, 'pf')
        .replace(/\be\.?\s*s\.?\s*i\.?\s*c\.?/gi, 'esic')
        .replace(/\be\.?\s*s\.?\s*i\.?/gi, 'esi')
        .toLowerCase()
        .trim();
    });

    for (const txt of candidateHeaders) {
      if (!txt || /^\d+$/.test(txt)) continue;
      nonNumericHeaders++;

      if (/^(names?|emp\.?\s*names?|employee\s*names?|staff\s*names?|worker\s*names?)$/.test(txt)) {
        rowScore += 12;
      } else if (txt.includes('name')) {
        rowScore += 5;
      }
      if (/\b(pf\s*12%?|epf\s*12%?|epf|ee|pf|provident\s*fund)\b/.test(txt) && !txt.includes('calculation')) {
        rowScore += 6;
      }
      if (/\b(esic\s*0?\.?75%?|esi\s*0?\.?75%?|esic|esi|ip\s*contribution)\b/.test(txt)) {
        rowScore += 6;
      }
      if (/\b(employee|ee)\b.*\b(pf|epf|esic|esi|ip)\b|\b(pf|epf|esic|esi|ip)\b.*\b(employee|ee)\b/.test(txt)) rowScore += 5;
      if (/\b(uan|esic\s*no|ip\s*no)\b/.test(txt)) {
        rowScore += 6;
      }
      if (/\b(total\s*gross|gross|basic|net\s*salary|net\s*pay|sr\.?\s*no)\b/.test(txt)) {
        rowScore += 3;
      }
    }

    if (nonNumericHeaders < 3) rowScore = Math.min(rowScore, 2);
    if (rowScore >= bestHeaderScore) {
      bestHeaderScore = rowScore;
      bestHeaderIdx = i;
    }
  }

  let sheetScore = bestHeaderScore;
  if (/salary|payroll|wage|register/i.test(sheetName)) sheetScore += 12;
  if (isSalarySlip) sheetScore -= 60;
  if (isAttendancePunch) sheetScore -= 50;

  return { score: sheetScore, headerIdx: bestHeaderIdx };
}

function buildPayrollHeaderLabels(sheet: XLSX.WorkSheet, grid: unknown[][], headerIdx: number): string[] {
  const width = Math.max(grid[headerIdx]?.length ?? 0, ...grid.slice(Math.max(0, headerIdx - 2), headerIdx + 1).map((row) => row?.length ?? 0));
  const merges = sheet['!merges'] ?? [];
  const parentHeadingRx = /\b(employee|employer|contribution|contrib|pf|epf|esic|esi|ip|uan|name|deduction|statutory|share|ee|er)\b/i;

  return Array.from({ length: width }, (_, column) => {
    const parts: string[] = [];
    for (let rowIndex = Math.max(0, headerIdx - 2); rowIndex <= headerIdx; rowIndex += 1) {
      let value = cleanText(grid[rowIndex]?.[column]);
      if (!value) {
        const merge = merges.find((range) => range.s.r === rowIndex && range.s.c <= column && range.e.c >= column);
        if (merge) value = cleanText(grid[rowIndex]?.[merge.s.c]);
      }
      if (!value && rowIndex < headerIdx) {
        const parentRow = grid[rowIndex] ?? [];
        const groupStarts = parentRow.flatMap((cell, index) =>
          /^(employee|employer)(?:\s+(?:contribution|share|amount|deduction))?$/i.test(cleanText(cell)) ? [index] : []
        );
        const groupStart = groupStarts.filter((index) => index < column).at(-1);
        const nextGroupStart = groupStarts.find((index) => index > (groupStart ?? -1));
        if (groupStart !== undefined && nextGroupStart !== undefined && column < nextGroupStart) {
          value = cleanText(parentRow[groupStart]);
        }
      }
      if (!value || /^\d+$/.test(value)) continue;
      if (rowIndex !== headerIdx && !parentHeadingRx.test(value)) continue;
      if (!parts.some((part) => part.toLowerCase() === value.toLowerCase())) parts.push(value);
    }
    return parts.join(' ')
      .replace(/[_]+/g, ' ')
      .replace(/\bp\.?\s*f\.?/gi, 'pf')
      .replace(/\be\.?\s*p\.?\s*f\.?/gi, 'epf')
      .replace(/\be\.?\s*s\.?\s*i\.?\s*c\.?/gi, 'esic')
      .replace(/\be\.?\s*s\.?\s*i\.?/gi, 'esi')
      .toLowerCase()
      .trim();
  });
}

function detectCsvDelimiter(csvText: string): string {
  const sampleLines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 6);
  const candidates = [',', ';', '\t'];
  let bestDelim = ',';
  let bestScore = -1;

  for (const delim of candidates) {
    let counts: number[] = [];
    for (const line of sampleLines) {
      let inQuotes = false;
      let count = 0;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          inQuotes = !inQuotes;
        } else if (!inQuotes && ch === delim) {
          count++;
        }
      }
      counts.push(count);
    }
    const maxCount = Math.max(0, ...counts);
    const nonZeroLines = counts.filter((c) => c > 0).length;
    const score = maxCount * 2 + nonZeroLines * 5;
    if (maxCount > 0 && score > bestScore) {
      bestScore = score;
      bestDelim = delim;
    }
  }
  return bestDelim;
}

function isLikelyCsvInput(buffer: Buffer, fileName: string): boolean {
  if (/\.csv$/i.test(fileName)) return true;
  if (buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b) return false; // ZIP (.xlsx)
  if (buffer.length >= 4 && buffer[0] === 0xd0 && buffer[1] === 0xcf) return false; // OLE2 (.xls)
  const head = buffer.subarray(0, Math.min(512, buffer.length)).toString('utf8');
  return head.includes('\n') && (head.includes(',') || head.includes(';') || head.includes('\t'));
}

const PERIOD_MONTHS = [
  ['January', 'Jan'],
  ['February', 'Feb'],
  ['March', 'Mar'],
  ['April', 'Apr'],
  ['May', 'May'],
  ['June', 'Jun'],
  ['July', 'Jul'],
  ['August', 'Aug'],
  ['September', 'Sep', 'Sept'],
  ['October', 'Oct'],
  ['November', 'Nov'],
  ['December', 'Dec'],
] as const;

function formatPeriod(month: number, year: number): string | null {
  return month >= 1 && month <= 12 && year >= 1900 && year <= 2200
    ? `${PERIOD_MONTHS[month - 1][0]} ${year}`
    : null;
}

function monthNumberFromName(value: string): number {
  const normalized = value.trim().replace(/\.$/, '').toLowerCase();
  return PERIOD_MONTHS.findIndex(([full, short, ...aliases]) =>
    [full, short, ...aliases].some((monthName) => monthName?.toLowerCase() === normalized)
  ) + 1;
}

function parseMonthYear(value: unknown): string | null {
  const text = cleanText(value);
  if (!text) return null;

  const monthAliases = PERIOD_MONTHS
    .flatMap((monthNames) => monthNames)
    .sort((left, right) => right.length - left.length);
  const monthPattern = monthAliases.join('|');
  const monthFirst = text.match(new RegExp(`\\b(${monthPattern})\\.?[\\s._/-]*(20\\d{2}|\\d{2})\\b`, 'i'));
  if (monthFirst) {
    const month = monthNumberFromName(monthFirst[1]);
    const matchedYear = Number(monthFirst[2]);
    const year = monthFirst[2].length === 2 ? 2000 + matchedYear : matchedYear;
    return formatPeriod(month, year);
  }

  const yearFirst = text.match(/\b(20\d{2})[\s._/-]+(0?[1-9]|1[0-2])\b/);
  if (yearFirst) return formatPeriod(Number(yearFirst[2]), Number(yearFirst[1]));

  const monthNumberFirst = text.match(/\b(0?[1-9]|1[0-2])[\s._/-]+(20\d{2})\b/);
  if (monthNumberFirst) return formatPeriod(Number(monthNumberFirst[1]), Number(monthNumberFirst[2]));
  return null;
}

/** Detect the payroll period from the workbook's own period labels, then its filename. */
export function detectPayrollPeriod(buffer: Buffer, fileName: string): string | null {
  let workbook: XLSX.WorkBook;
  try {
    if (isLikelyCsvInput(buffer, fileName)) {
      workbook = XLSX.read(buffer.toString('utf8').replace(/^\uFEFF/, ''), {
        type: 'string',
        raw: true,
        cellDates: true,
      });
    } else {
      workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
    }
  } catch {
    workbook = { SheetNames: [], Sheets: {} } as XLSX.WorkBook;
  }

  const labeledPeriods: string[] = [];
  const otherWorkbookPeriods: string[] = [];
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: null,
      raw: true,
    });
    for (let rowIndex = 0; rowIndex < grid.length; rowIndex += 1) {
      const row = grid[rowIndex] ?? [];
      const text = row.map(cleanText).filter(Boolean).join(' ');
      const hasPeriodCue = /payroll|salary|wage|contribution|challan|period|month/i.test(text);
      for (const cell of row) {
        const detected = parseMonthYear(cell);
        if (detected) (hasPeriodCue ? labeledPeriods : otherWorkbookPeriods).push(detected);
        if (cell instanceof Date && hasPeriodCue) {
          const datePeriod = formatPeriod(cell.getMonth() + 1, cell.getFullYear());
          if (datePeriod) labeledPeriods.push(datePeriod);
        }
      }

      // Handle spreadsheets that store payroll month and year in separate columns.
      for (let headerIndex = Math.max(0, rowIndex - 3); headerIndex < rowIndex; headerIndex += 1) {
        const headers = (grid[headerIndex] ?? []).map(cleanText);
        const monthColumn = headers.findIndex((value) => /^(payroll|salary)?\s*month$/i.test(value));
        const yearColumn = headers.findIndex((value) => /^(payroll|salary)?\s*year$/i.test(value));
        if (monthColumn < 0 || yearColumn < 0) continue;

        const rawMonth = row[monthColumn];
        const monthNumber = Number(rawMonth);
        const monthFromName = monthNumberFromName(cleanText(rawMonth));
        const month = Number.isInteger(monthNumber) && monthNumber >= 1 && monthNumber <= 12
          ? monthNumber
          : monthFromName;
        const year = Number(row[yearColumn]);
        const splitPeriod = formatPeriod(month, year);
        if (splitPeriod) labeledPeriods.push(splitPeriod);
      }
    }
    const sheetPeriod = parseMonthYear(sheetName);
    if (sheetPeriod) otherWorkbookPeriods.push(sheetPeriod);
  }

  if (labeledPeriods.length) return labeledPeriods[0];
  if (otherWorkbookPeriods.length) return otherWorkbookPeriods[0];
  return parseMonthYear(fileName);
}

/**
 * Parses an Attendance / Salary Excel (.xlsx / .xls) or CSV (.csv) workbook into structured rows.
 * Selects the true tabular payroll worksheet, handles plural headers ("Names"),
 * statutory deduction headers ("PF 12%", "ESIC 0.75%"), unlabeled UAN/IP/Dept columns,
 * UTF-8 BOM / multi-delimiter CSVs, and distinguishes Blank cells from numeric 0.
 */
export function parseAttendanceExcel(
  buffer: Buffer,
  fileName: string
): { rows: ExcelEmployeeRow[]; warnings: string[]; diagnostics?: UploadParseDiagnostics } {
  const warnings: string[] = [];
  let workbook: XLSX.WorkBook;

  if (isLikelyCsvInput(buffer, fileName)) {
    const csvText = buffer.toString('utf8').replace(/^\uFEFF/, '');
    if (!csvText.trim()) {
      return { rows: [], warnings: ['Uploaded CSV file is empty.'] };
    }
    const delimiter = detectCsvDelimiter(csvText);
    workbook = XLSX.read(csvText, {
      type: 'string',
      FS: delimiter,
      raw: true,
      cellDates: false,
    });
  } else {
    workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false });
  }

  if (!workbook.SheetNames.length) {
    return { rows: [], warnings: ['Workbook contains no readable worksheets.'] };
  }

  if (workbook.SheetNames.length > 1) {
    const payrollSheetNames: string[] = [];

    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      if (!sheet) continue;
      const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        defval: null,
        raw: true,
      });
      if (!grid.length) continue;

      const evaluated = scorePayrollSheet(sheetName, grid);
      const header = buildPayrollHeaderLabels(sheet, grid, evaluated.headerIdx);
      const nameColumn = header.findIndex((value) => {
        return /\bname\b/.test(value) && !/father|husband|company|branch|bank|department|dept/.test(value);
      });
      const hasContributionOrMemberIdHeader = header.some((value) =>
        /\b(pf|epf|esic|esi|uan|ip\s*(?:no|number|id)?)\b/i.test(value)
      );
      if (nameColumn === -1 || !hasContributionOrMemberIdHeader || evaluated.score < 10) {
        continue;
      }

      const employeeRows = grid.slice(evaluated.headerIdx + 1).filter((row) => {
        const name = cleanText(row[nameColumn]);
        return /[a-z]/i.test(name) && name.length >= 3 && !isSummaryOrBlankName(name);
      });
      if (employeeRows.length >= 3) payrollSheetNames.push(sheetName);
    }

    const namedPayrollSheets = payrollSheetNames.filter(
      (sheetName) => !/^sheet\s*\d*$/i.test(sheetName.trim())
    );
    // A default-named sheet can be a consolidated copy of the named
    // contractor sheets. Prefer the named sheets when they are present.
    const sheetsToParse = namedPayrollSheets.length > 0 ? namedPayrollSheets : payrollSheetNames;

    if (sheetsToParse.length > 0) {
      const combinedRows: ExcelEmployeeRow[] = [];
      const combinedWarnings: string[] = [];
      const combinedSheets: UploadParseDiagnostics['sheets'] = [];

      for (const sheetName of sheetsToParse) {
        const sourceSheet = workbook.Sheets[sheetName];
        if (!sourceSheet) continue;

        const oneSheetWorkbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(oneSheetWorkbook, sourceSheet, sheetName);
        const oneSheetBuffer = XLSX.write(oneSheetWorkbook, {
          type: 'buffer',
          bookType: 'xlsx',
        }) as Buffer;
        const result = parseAttendanceExcel(oneSheetBuffer, `${sheetName}.xlsx`);

        combinedRows.push(
          ...result.rows.map((row) => ({ ...row, worksheetName: sheetName }))
        );
        combinedWarnings.push(...result.warnings);
        if (result.diagnostics?.sheets) combinedSheets.push(...result.diagnostics.sheets);
      }

      if (combinedRows.length > 0) {
        const duplicateIdentifierCount = (field: 'uan' | 'ipNumber') => {
          const counts = new Map<string, number>();
          for (const row of combinedRows) {
            const value = row[field];
            if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
          }
          return [...counts.values()].filter((count) => count > 1).length;
        };
        const duplicateUans = duplicateIdentifierCount('uan');
        const duplicateIps = duplicateIdentifierCount('ipNumber');
        if (duplicateUans > 0 || duplicateIps > 0) {
          combinedWarnings.push(
            `Found ${duplicateUans} repeated UANs and ${duplicateIps} repeated ESIC IP numbers in the payroll sheets. Review these records before relying on the comparison.`
          );
        }

        return {
          rows: combinedRows,
          warnings: [...new Set(combinedWarnings)],
          ...(combinedSheets.length ? { diagnostics: { sheets: combinedSheets } } : {}),
        };
      }
    }
  }

  let bestRows: unknown[][] = [];
  let bestSheet: XLSX.WorkSheet | undefined;
  let bestSheetName = '';
  let headerIdx = 0;
  let bestSheetScore = -Infinity;

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: null,
      raw: true,
    });
    if (grid.length === 0) continue;

    const evaluated = scorePayrollSheet(sheetName, grid);
    if (evaluated.score > bestSheetScore) {
      bestSheetScore = evaluated.score;
      bestRows = grid;
      bestSheet = sheet;
      bestSheetName = sheetName;
      headerIdx = evaluated.headerIdx;
    }
  }

  if (bestRows.length === 0) {
    return { rows: [], warnings: ['Uploaded spreadsheet is empty.'] };
  }

  const combinedHeaders = bestSheet
    ? buildPayrollHeaderLabels(bestSheet, bestRows, headerIdx)
    : (bestRows[headerIdx] ?? []).map((cell) => cleanText(cell).toLowerCase());

  const findCol = (matchers: RegExp[], exclude?: RegExp[]): number => {
    for (const rx of matchers) {
      const idx = combinedHeaders.findIndex((h) => {
        if (!h) return false;
        if (exclude && exclude.some((ex) => ex.test(h))) return false;
        return rx.test(h);
      });
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const nameCol = findCol(
    [
      /^(names?|employee\s*names?|emp\.?\s*names?|member\s*names?|worker\s*names?|staff\s*names?|ip\s*names?|full\s*names?)$/,
      /\b(employee\s*names?|emp\.?\s*names?|member\s*names?|worker\s*names?|staff\s*names?|ip\s*names?|full\s*names?|names?\s*of\s*emp)\b/,
      /\bnames?\b/,
    ],
    [/father|husband|company|branch|bank|department|dept|sheet|dpt/]
  );

  const empCodeCol = findCol([
    /\b(emp\.?\s*code|employee\s*code|emp\.?\s*id|employee\s*id|emp\.?\s*no|staff\s*id|worker\s*id)\b/,
    /^(code|emp|id)$/,
  ]);

  let deptCol = findCol([/\b(department|dept|division|designation|unit|branch)\b/]);

  let uanCol = findCol([/\buan\b/, /universal\s*account/]);
  const pfNumberCol = findCol([/\b(pf|epf)\s*(member\s*)?(number|no\.?|account|id)\b/, /\bmember\s*id\b/], [/contrib|amount|share|deduction|12\s*%/]);
  const locationCol = findCol([/\b(location|work\s*site|worksite|site\s*location)\b/]);

  let ipNumberCol = findCol(
    [/\b(ip\s*no|ip\s*number|ip\s*code|ip\s*id|esic\s*no|esic\s*number|esi\s*no|esi\s*number|insurance\s*no|esic\s*id)\b/],
    [/contrib|amt|amount|ded|share|salary|wages|0\.75|3\.25/]
  );

  const attCol = findCol([
    /\b(paid\s*days|attendance\s*days|present\s*days|worked\s*days|att\.?\s*days|payable\s*days|attendance|present)\b/,
    /^days$/,
  ]);

  const workingDaysCol = findCol([
    /\b(working\s*days|total\s*days|month\s*days|std\.?\s*days|calendar\s*days)\b/,
  ]);

  const chooseHeadingColumn = (label: string, indices: number[]): number => {
    const unique = [...new Set(indices)];
    if (unique.length === 1) return unique[0];
    if (unique.length > 1) {
      warnings.push(`Multiple ${label} contribution headings were found (${unique.map((index) => combinedHeaders[index]).join(', ')}). The amount was left blank; keep one clearly labelled employee contribution column.`);
    }
    return -1;
  };
  const findHeadingColumns = (patterns: RegExp[], exclude: RegExp[]): number[] =>
    combinedHeaders.flatMap((heading, index) =>
      heading && patterns.some((pattern) => pattern.test(heading)) && !exclude.some((pattern) => pattern.test(heading))
        ? [index]
        : []
    );

  const pfEmployerHeading = /\b(employer|er)\b|13\s*%/;
  const pfIdentityOrWageHeading = /\b(uan|number|no\b|account|member\s*id|eps|edli|wages|salary|rate|calculation|calc)\b/;
  const hasPfEmployerColumn = combinedHeaders.some((heading) =>
    heading && /\b(pf|epf)\b/.test(heading) && pfEmployerHeading.test(heading)
  );
  const pfEmployeeHeadings = findHeadingColumns(
    [
      /\b(?:pf|epf)\b.*\b12\s*%/,
      /\b(?:pf|epf)\b.*\b(?:ee|employee)\b/,
      /\b(?:employee|ee)\b.*\b(?:pf|epf)\b/,
      /\b(?:ee|employee)\s*(?:share|contribution)\b/,
      /\b(?:excel\s*)?ee\b/,
    ],
    [pfEmployerHeading, pfIdentityOrWageHeading, /\b(?:total|combined)\b/]
  );
  const pfGenericHeadings = findHeadingColumns(
    [
      /\b(?:pf|epf)\b.*\b(?:contribution|amount|deduction)\b/,
      /\b(?:contribution|amount|deduction)\b.*\b(?:pf|epf)\b/,
      /^(?:pf|epf)(?:\s+amount)?$/,
    ],
    [pfEmployerHeading, pfIdentityOrWageHeading, /\b(?:employee|ee|total|combined)\b/]
  );
  let excelEECol = chooseHeadingColumn('PF employee', pfEmployeeHeadings);
  if (excelEECol === -1) {
    excelEECol = chooseHeadingColumn('PF', pfGenericHeadings);
  }
  if (excelEECol === -1 && hasPfEmployerColumn && pfEmployeeHeadings.length === 0) {
    warnings.push('An employer PF column is present, but no employee PF contribution heading was found. Employer PF was not used as the employee amount.');
  }

  const esicEmployerHeading = /\b(employer|er)\b|3\s*\.\s*25\s*%/;
  const esicIdentityOrWageHeading = /\b(number|no\b|code|id\b|wages|salary|reason|days|rate|calculation|calc)\b/;
  const hasEsicEmployerColumn = combinedHeaders.some((heading) =>
    heading && /\b(esic|esi|ip)\b/.test(heading) && esicEmployerHeading.test(heading)
  );
  const esicEmployeeHeadings = findHeadingColumns(
    [
      /\b(?:esic|esi)\b.*\b0?\s*\.\s*75\s*%/,
      /\b(?:employee|ee)\b.*\b(?:esic|esi|ip)\b/,
      /\b(?:esic|esi|ip)\b.*\b(?:employee|ee)\b/,
    ],
    [esicEmployerHeading, esicIdentityOrWageHeading, /\b(?:total|combined)\b/]
  );
  const esicGenericHeadings = findHeadingColumns(
    [
      /\b(?:esic|esi|ip)\b.*\b(?:contribution|contrib|amount|deduction)\b/,
      /\b(?:contribution|contrib|amount|deduction)\b.*\b(?:esic|esi|ip)\b/,
      /^(?:esic|esi|ip)(?:\s+amount)?$/,
    ],
    [esicEmployerHeading, esicIdentityOrWageHeading, /\b(?:employee|ee|total|combined)\b/]
  );
  let excelIPCol = chooseHeadingColumn('ESIC/IP employee', esicEmployeeHeadings);
  if (excelIPCol === -1) {
    excelIPCol = chooseHeadingColumn('ESIC/IP', esicGenericHeadings);
  }
  if (excelIPCol === -1 && hasEsicEmployerColumn && esicEmployeeHeadings.length === 0) {
    warnings.push('An employer ESIC column is present, but no employee ESIC/IP contribution heading was found. Employer ESIC was not used as the employee amount.');
  }

  const employeeGroupColumns = combinedHeaders.flatMap((heading, index) => {
    if (!/\bemployee\b/.test(heading) || /\b(employer|name|code|id|uan|ip\s*(?:no|number)|attendance|days|department|location)\b/.test(heading)) return [];
    const childHeading = cleanText(bestRows[headerIdx]?.[index]).toLowerCase().replace(/[_]+/g, ' ').trim();
    if (childHeading && !/^(?:employee|contribution|contrib|amount|share|value|deduction|pf|epf|esic|esi|ip|pf\s*amount|esic\s*amount)$/i.test(childHeading)) return [];
    return [index];
  });
  let usedPositionFallback = false;
  if (employeeGroupColumns.length > 0) {
    const firstEmployeePosition = employeeGroupColumns[0];
    const secondEmployeePosition = employeeGroupColumns[1];
    if (excelEECol === -1) {
      const fallbackPf = firstEmployeePosition !== excelIPCol ? firstEmployeePosition : secondEmployeePosition;
      if (fallbackPf !== undefined) {
        excelEECol = fallbackPf;
        usedPositionFallback = true;
      }
    }
    if (excelIPCol === -1) {
      const fallbackIp = secondEmployeePosition !== excelEECol ? secondEmployeePosition : firstEmployeePosition;
      if (fallbackIp !== undefined && fallbackIp !== excelEECol) {
        excelIPCol = fallbackIp;
        usedPositionFallback = true;
      }
    }
  }
  if (usedPositionFallback) {
    warnings.push('PF/ESIC headings were missing inside the Employee section. Employee-section column order was used as a fallback (first amount = PF, second amount = ESIC); review these values before relying on the comparison.');
  }
  if ((excelEECol === -1 || excelIPCol === -1) && employeeGroupColumns.length > 0 && !usedPositionFallback) {
    warnings.push('The Employee section did not contain enough unlabelled amount columns to map missing PF/ESIC values. Unmapped amounts were left blank for review.');
  }

  let grossCol = findCol(
    [/\b(total\s*gross|gross\s*wages|gross\s*salary|gross\s*pay|total\s*wages|earned\s*wages|epf\s*wages|gross)\b/],
    [/deduction|contrib|share|ee|er|ip/]
  );

  const headerLabel = (columnIndex: number): string | null =>
    columnIndex >= 0 ? combinedHeaders[columnIndex] || `Column ${columnIndex + 1}` : null;
  const columnDiagnostics: NonNullable<UploadParseDiagnostics['sheets']>[number]['columns'] = {
    employeeName: headerLabel(nameCol),
    employeeCode: headerLabel(empCodeCol),
    uan: headerLabel(uanCol),
    ipNumber: headerLabel(ipNumberCol),
    pfEmployeeContribution: headerLabel(excelEECol),
    esicEmployeeContribution: headerLabel(excelIPCol),
    department: headerLabel(deptCol),
    location: headerLabel(locationCol),
  };

  // Prefer semantic contribution headings. When those are absent, use only the
  // established left-to-right positions inside an explicitly identified Employee group.
  // Never infer columns from the values themselves or include an Employer group.

  if (nameCol === -1) {
    warnings.push(
      'Could not find an "Employee Name" column automatically. Ensure the Excel header row includes Employee Name or Names.'
    );
    return {
      rows: [],
      warnings,
      diagnostics: {
        sheets: [{ sheetName: bestSheetName || fileName, columns: columnDiagnostics, sampleRows: [] }],
      },
    };
  }

  const parsed: ExcelEmployeeRow[] = [];
  for (let r = headerIdx + 1; r < bestRows.length; r++) {
    const row = bestRows[r];
    if (!row || row.every((cell) => cleanText(cell) === '')) continue;

    const rawName = cleanText(row[nameCol]);
    if (isSummaryOrBlankName(rawName)) continue;

    const rawCode = empCodeCol !== -1 ? cleanText(row[empCodeCol]) : '';
    const empCode = rawCode && !/^\d+$/.test(rawCode) ? rawCode : `EMP-${rawCode || String(parsed.length + 1001)}`;
    const department =
      deptCol !== -1 && cleanText(row[deptCol]) ? cleanText(row[deptCol]) : 'General';
    const uan = uanCol !== -1 ? normalizeIdDigits(row[uanCol], 12) : null;
    const ipNumber = ipNumberCol !== -1 ? normalizeIdDigits(row[ipNumberCol], 10) : null;
    const pfNumber = pfNumberCol !== -1 ? cleanText(row[pfNumberCol]) || null : null;
    const location = locationCol !== -1 ? cleanText(row[locationCol]) || null : null;

    let attVal = attCol !== -1 ? parseNullableNumber(row[attCol]) : null;
    let workVal = workingDaysCol !== -1 ? parseNullableNumber(row[workingDaysCol]) : null;
    if (attVal === null && attCol !== -1) {
      const attFrac = cleanText(row[attCol]).match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
      if (attFrac) {
        attVal = Math.round(Number(attFrac[1]));
        if (workVal === null) workVal = Math.round(Number(attFrac[2]));
      }
    }
    const workingDays = workVal && workVal > 0 ? workVal : 26;
    const attendanceDays = attVal !== null ? attVal : workingDays;

    const grossVal = grossCol !== -1 ? parseNullableNumber(row[grossCol]) : null;
    const excelEE = excelEECol !== -1 ? parseNullableNumber(row[excelEECol]) : null;
    const excelIP = excelIPCol !== -1 ? parseNullableNumber(row[excelIPCol]) : null;

    const grossWages =
      grossVal !== null ? grossVal : excelEE !== null ? Math.round(excelEE / 0.12) : 0;

    parsed.push({
      rowIndex: r + 1,
      worksheetName: bestSheetName || undefined,
      sourceHeaderRow: headerIdx + 1,
      uanColumnIndex: uanCol,
      ipNumberColumnIndex: ipNumberCol,
      empCode,
      name: rawName,
      department,
      pfNumber,
      location,
      uan,
      ipNumber,
      attendanceDays,
      workingDays,
      grossWages,
      excelEE,
      excelIP,
    });
  }

  if (parsed.length === 0) {
    warnings.push('No employee data rows were detected below the Excel header row.');
  } else {
    if (excelEECol === -1) {
      warnings.push('No Excel EE (PF 12% / EPF) column detected; EE cells will appear Blank.');
    }
    if (excelIPCol === -1) {
      warnings.push('No Excel IP (ESIC 0.75% / IP) column detected; IP cells will appear Blank.');
    }
  }

  return {
    rows: parsed,
    warnings,
    diagnostics: {
      sheets: [{
        sheetName: bestSheetName || fileName,
        columns: columnDiagnostics,
        sampleRows: parsed.slice(0, 3).map((row) => ({
          employee: row.name,
          empCode: row.empCode,
          pf: row.excelEE,
          ip: row.excelIP,
        })),
      }],
    },
  };
}

/**
 * Parses every payroll-style worksheet for the standalone identifier editor.
 * Contractor tabs are kept separate so one tab's employee rows are never
 * discarded just because another tab contains more employees.
 */
export function parseIdentifierCorrectionWorkbook(
  buffer: Buffer,
  fileName: string,
): { rows: ExcelEmployeeRow[]; warnings: string[]; diagnostics?: UploadParseDiagnostics } {
  if (isLikelyCsvInput(buffer, fileName)) return parseAttendanceExcel(buffer, fileName);

  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false });
  if (workbook.SheetNames.length <= 1) return parseAttendanceExcel(buffer, fileName);

  const rows: ExcelEmployeeRow[] = [];
  const warnings: string[] = [];
  for (const worksheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[worksheetName];
    if (!sheet) continue;
    const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: null,
      raw: true,
    });
    const evaluated = scorePayrollSheet(worksheetName, grid);
    const headers = buildPayrollHeaderLabels(sheet, grid, evaluated.headerIdx);
    const nameColumn = headers.findIndex((value) =>
      /\bname\b/.test(value) && !/father|husband|company|branch|bank|department|dept/.test(value),
    );
    const hasPayrollStructureHeading = headers.some((value) =>
      /\b(uan|pf|epf|esic|esi|ip|employee\s*(?:id|code)|emp\.?\s*(?:id|code)|contractor|department|dept|salary|wages|gross|attendance|joining|sr\.?\s*no)\b/i.test(value),
    );
    if (nameColumn < 0 || (evaluated.score < 10 && !hasPayrollStructureHeading)) continue;

    const oneSheetWorkbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(oneSheetWorkbook, sheet, worksheetName);
    const oneSheetBuffer = XLSX.write(oneSheetWorkbook, {
      type: 'buffer',
      bookType: 'xlsx',
    }) as Buffer;
    const parsed = parseAttendanceExcel(oneSheetBuffer, `${worksheetName}.xlsx`);
    warnings.push(...parsed.warnings);
    rows.push(...parsed.rows.map((row) => ({ ...row, worksheetName })));
  }

  if (rows.length > 0) return { rows, warnings };
  return parseAttendanceExcel(buffer, fileName);
}

/**
 * Extracts visually oriented text tokens (x left-to-right, y top-to-bottom)
 * per page using viewport transforms, automatically handling 90°/180°/270° rotated PDFs.
 */
async function extractPdfPageTokens(buffer: Buffer): Promise<PdfPageTokens[]> {
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useWorkerFetch: false,
    verbosity: 0,
  });

  const pdf = await loadingTask.promise;
  const pages: PdfPageTokens[] = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();

    const tokens: PdfTextToken[] = [];
    for (const item of content.items) {
      if ('str' in item && typeof item.str === 'string') {
        const str = item.str.replace(/\s+/g, ' ').trim();
        if (!str) continue;
        const tr = pdfjsLib.Util.transform(
          viewport.transform,
          item.transform as number[]
        );
        tokens.push({
          x: tr[4] ?? 0,
          y: tr[5] ?? 0,
          str,
        });
      }
    }

    tokens.sort((a, b) => a.y - b.y || a.x - b.x);
    pages.push({
      page: pageNum,
      width: viewport.width,
      height: viewport.height,
      tokens,
    });
  }

  await loadingTask.destroy();
  return pages;
}

function parseNumericToken(str: string): number | null {
  const cleaned = str.replace(/[*#₹,\s]/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function expandTokenAtoms(tokens: PdfTextToken[]): PdfTextToken[] {
  const atoms: PdfTextToken[] = [];
  for (const tok of tokens) {
    const parts = tok.str.split(/\s+/).filter(Boolean);
    if (parts.length <= 1) {
      atoms.push(tok);
    } else {
      let offset = 0;
      for (const p of parts) {
        atoms.push({ x: tok.x + offset * 4.5, y: tok.y, str: p });
        offset += p.length + 1;
      }
    }
  }
  return atoms;
}

function stripSalutation(name: string): string {
  return name
    .replace(/\b(mr|mrs|ms|miss|shri|smt|kumari|dr)\.?\s+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function findPdfColumnBounds(
  tokens: PdfTextToken[],
  targetX: number,
  targetY: number,
  pageWidth: number,
  siblingHeaderRx: RegExp
): [number, number] | null {
  const yTolerance = 24;
  const siblingXs = [...new Set(tokens
    .filter((token) =>
      Math.abs(token.y - targetY) <= yTolerance &&
      Math.abs(token.x - targetX) > 4 &&
      siblingHeaderRx.test(token.str.trim())
    )
    .map((token) => token.x))].sort((a, b) => a - b);
  const leftHeader = siblingXs.filter((x) => x < targetX).at(-1);
  const rightHeader = siblingXs.find((x) => x > targetX);
  if (leftHeader === undefined && rightHeader === undefined) return null;
  return [
    leftHeader === undefined ? 0 : (leftHeader + targetX) / 2,
    rightHeader === undefined ? pageWidth : (rightHeader + targetX) / 2,
  ];
}

/**
 * Parses an EPF ECR Challan PDF into member rows (UAN, Name, EPF Wages, EE Contribution).
 * Handles rotated landscape EPFO ECR layouts, dual ECR/UAN Repository name columns,
 * multi-line wrapped names, page-break surname overflow, and Combined Challan detection.
 */
export async function parseEpfEcrPdf(
  buffer: Buffer
): Promise<{ rows: EpfEcrRow[]; warnings: string[]; diagnostics: NonNullable<UploadParseDiagnostics['pdf']> }> {
  const warnings: string[] = [];
  const pages = await extractPdfPageTokens(buffer);
  if (pages.length === 0) {
    return {
      rows: [],
      warnings: ['No readable text found in EPF ECR PDF (scanned image PDFs require OCR).'],
      diagnostics: { contributionHeading: null, identifierHeading: 'UAN', sampleRows: [] },
    };
  }

  // Detect layout column coordinates across document
  let isStandardEpfoEcr = false;
  let uanColX: number | null = null;
  let ecrColX: number | null = null;
  let repoColX: number | null = null;
  let grossColX: number | null = null;
  let epfWagesColX: number | null = null;
  let eeColX: number | null = null;
  let eeColumnBounds: [number, number] | null = null;
  let eeHeadingLabel: string | null = null;
  let eeHeadingAmbiguous = false;
  const eeColumnByPage = new Map<number, { x: number; bounds: [number, number] | null }>();
  const standardPfSiblingHeaderRx = /^(uan|ecr|repository|gross|epf|eps|edli|ee|er|refunds?|ncp|days|share|employee|employer|contribution|wages|total)$/i;
  const customPfSiblingHeaderRx = /^(uan|member|name|employee|employer|ee|er|eps|edli|epf|pf|wages|gross|refunds?|total|contribution|share)$/i;
  const explicitEeHeaderRx = /^(ee|ee\s*share|epf\s*ee|ee\s*cont(?:ribution)?|ee\s*contribution|employee(?:'s)?\s*(?:pf\s*)?(?:share|cont(?:ribution)?)|employee\s*share)$/i;

  for (const pg of pages) {
    const hasMemberHeader = pg.tokens.some((t) => /member\s*details/i.test(t.str)) ||
      (pg.tokens.some((t) => /^uan$/i.test(t.str)) &&
        pg.tokens.some((t) => /^repository$/i.test(t.str) || /^edli$/i.test(t.str)));

    if (hasMemberHeader) {
      isStandardEpfoEcr = true;
      const eeHeaders = pg.tokens.filter((t) => t.y < 140 && /^ee$/i.test(t.str.trim()));
      const eeHeaderXs = [...new Set(eeHeaders.map((t) => t.x))];
      if (eeHeaderXs.length > 1) {
        eeHeadingAmbiguous = true;
        warnings.push('Multiple EE contribution headings were found in the PF ECR PDF. PF amounts were left blank for manual review.');
      } else if (eeHeaders.length > 0) {
        const eeHeader = eeHeaders[0];
        eeHeadingLabel = eeHeader.str.trim();
        eeColX = eeHeader.x;
        eeColumnBounds = findPdfColumnBounds(pg.tokens, eeHeader.x, eeHeader.y, pg.width, standardPfSiblingHeaderRx);
        eeColumnByPage.set(pages.indexOf(pg), { x: eeHeader.x, bounds: eeColumnBounds });
      }
      for (const t of pg.tokens) {
        if (t.y > 140) continue;
        const tl = t.str.toLowerCase();
        if (tl === 'uan' && t.x < 120 && uanColX === null) uanColX = t.x;
        else if (tl === 'ecr' && ecrColX === null) ecrColX = t.x;
        else if (tl === 'repository' && repoColX === null) repoColX = t.x;
        else if (tl === 'gross' && grossColX === null) grossColX = t.x;
        else if (tl === 'epf' && epfWagesColX === null) epfWagesColX = t.x;
      }
    }

    // Also support custom/simple single-row EPF PDFs
    if (!isStandardEpfoEcr) {
      const eeHeaders = pg.tokens.filter((t) => t.y < pg.height * 0.45 && explicitEeHeaderRx.test(t.str.trim()));
      const eeHeaderXs = [...new Set(eeHeaders.map((t) => t.x))];
      if (eeHeaderXs.length > 1) {
        eeHeadingAmbiguous = true;
        warnings.push('Multiple employee contribution headings were found in the PF PDF. PF amounts were left blank for manual review.');
      } else if (eeHeaders.length > 0) {
        const eeHeader = eeHeaders[0];
        eeHeadingLabel = eeHeader.str.trim();
        eeColX = eeHeader.x;
        eeColumnBounds = findPdfColumnBounds(pg.tokens, eeHeader.x, eeHeader.y, pg.width, customPfSiblingHeaderRx);
        eeColumnByPage.set(pages.indexOf(pg), { x: eeHeader.x, bounds: eeColumnBounds });
      }
      for (const t of pg.tokens) {
        const tl = t.str.trim().toLowerCase();
        if (/^(epf\s*wages|wages|gross\s*wages)$/.test(tl) && epfWagesColX === null) epfWagesColX = t.x;
      }
    }
  }

  const parsed: EpfEcrRow[] = [];

  if (isStandardEpfoEcr) {
    const uanMinX = uanColX !== null ? uanColX - 35 : 40;
    const uanMaxX = ecrColX !== null ? Math.min(ecrColX - 24, (uanColX ?? 75) + 34) : 108;
    const ecrNameMinX = uanMaxX;
    const ecrNameMaxX = repoColX !== null ? repoColX - 8 : 168;
    const repoNameMinX = ecrNameMaxX;
    const repoNameMaxX = grossColX !== null ? grossColX - 10 : 225;
    const epfWagesTargetX = epfWagesColX;
    
    for (let pageIndex = 0; pageIndex < pages.length; pageIndex += 1) {
      const pg = pages[pageIndex];
      const eeColumn = eeColumnByPage.get(pageIndex) ??
        (eeColX !== null ? { x: eeColX, bounds: eeColumnBounds } : null);
      // Determine vertical bounds of the table on this page
      let headerBottomY = 45;
      for (const t of pg.tokens) {
        if (t.y < 140 && /^(days|share|ecr|repository|gross|edli)$/i.test(t.str)) {
          headerBottomY = Math.max(headerBottomY, t.y + 3);
        }
      }

      let footerTopY = pg.height - 25;
      for (const t of pg.tokens) {
        if (
          t.y > 160 &&
          (/^(reason\s*code|reason\s*name|abry\s*benefit)/i.test(t.str) ||
            /^EC\d{5}$/i.test(t.str) ||
            /^GK\d{5}$/i.test(t.str) ||
            /^\d+\s*\/\s*\d+$/.test(t.str) ||
            /APR-\d{4}|MAY-\d{4}|\/\s*\d{2}:\d{2}/.test(t.str))
        ) {
          if (t.y > 180) {
            footerTopY = Math.min(footerTopY, t.y - 6);
          }
        }
      }

      const anchors = pg.tokens
        .filter(
          (t) =>
            t.y >= headerBottomY &&
            t.y <= footerTopY &&
            t.x >= uanMinX &&
            t.x <= uanMaxX &&
            /^[*#]?\d{12}$/.test(t.str)
        )
        .sort((a, b) => a.y - b.y);

      if (anchors.length === 0) continue;

      for (let i = 0; i < anchors.length; i++) {
        const anchor = anchors[i];
        const uan = anchor.str.replace(/\D/g, '');
        const topY =
          i === 0
            ? Math.max(headerBottomY, anchor.y - 16)
            : Math.max(anchor.y - 14, (anchors[i - 1].y + anchor.y) / 2);
        const bottomY =
          i === anchors.length - 1
            ? Math.min(footerTopY, anchor.y + 15)
            : Math.min(anchor.y + 14, (anchor.y + anchors[i + 1].y) / 2);

        // Handle rare page-break surname overflow above row 0 on this page
        if (i === 0 && parsed.length > 0) {
          const overflowToks = pg.tokens.filter(
            (t) =>
              t.y >= headerBottomY &&
              t.y < topY &&
              t.x >= ecrNameMinX &&
              t.x < ecrNameMaxX &&
              /[a-zA-Z]{2,}/.test(t.str) &&
              !/^(mr|mrs|ms|miss|shri|smt)\.?$/i.test(t.str)
          );
          if (overflowToks.length > 0) {
            const extra = overflowToks.map((t) => t.str).join(' ').trim();
            const prev = parsed[parsed.length - 1];
            if (extra && !prev.name.toLowerCase().includes(extra.toLowerCase())) {
              prev.name = `${prev.name} ${extra}`.replace(/\s+/g, ' ').trim();
            }
          }
        }

        const bandTokens = pg.tokens.filter((t) => t.y >= topY && t.y <= bottomY);

        // Extract Name from "Name as per ECR" column cleanly; ignore stray single-char top wrap before Mr./Mrs./Ms.
        let ecrNameToks = bandTokens
          .filter((t) => t.x >= ecrNameMinX && t.x < ecrNameMaxX)
          .sort((a, b) => a.y - b.y || a.x - b.x);

        const salIdx = ecrNameToks.findIndex((t) => /^(mr|mrs|ms|miss|shri|smt)\b\.?/i.test(t.str));
        if (salIdx > 0) {
          ecrNameToks = ecrNameToks.slice(salIdx);
        }

        let memberName = stripSalutation(ecrNameToks.map((t) => t.str).join(' '));
        if (!memberName) {
          const repoNameToks = bandTokens
            .filter((t) => t.x >= repoNameMinX && t.x < repoNameMaxX)
            .sort((a, b) => a.y - b.y || a.x - b.x);
          memberName = stripSalutation(repoNameToks.map((t) => t.str).join(' '));
        }

        if (!memberName || isSummaryOrBlankName(memberName)) continue;

        const numericNearRow = bandTokens
          .map((t) => ({ x: t.x, y: t.y, val: parseNumericToken(t.str) }))
          .filter((t): t is { x: number; y: number; val: number } => t.val !== null);

        const eeTok = eeHeadingAmbiguous || !eeColumn?.bounds ? undefined : numericNearRow
          .filter((t) => t.x >= eeColumn.bounds![0] && t.x < eeColumn.bounds![1])
          .sort((a, b) => Math.abs(a.y - anchor.y) - Math.abs(b.y - anchor.y) || Math.abs(a.x - eeColumn.x) - Math.abs(b.x - eeColumn.x))[0];

        const wagesTok = epfWagesTargetX === null ? undefined : numericNearRow
          .filter((t) => Math.abs(t.x - epfWagesTargetX) <= 35)
          .sort((a, b) => Math.abs(a.y - anchor.y) - Math.abs(b.y - anchor.y) || Math.abs(a.x - epfWagesTargetX) - Math.abs(b.x - epfWagesTargetX))[0];

        parsed.push({
          lineNumber: parsed.length + 1,
          uan,
          name: memberName,
          epfWages: wagesTok ? wagesTok.val : null,
          epfEE: eeTok ? eeTok.val : null,
        });
      }
    }
  } else {
    // Generic / custom EPF PDF fallback (row-clustered in visual viewport coordinates)
    const skipLineRx =
      /\b(grand\s*total|establishment|trrn|challan|wage\s*month|total\s*members|total\s*epf|summary|page\s*\d+|generated\s*on)\b/i;

    for (let pageIndex = 0; pageIndex < pages.length; pageIndex += 1) {
      const pg = pages[pageIndex];
      const eeColumn = eeColumnByPage.get(pageIndex) ??
        (eeColX !== null ? { x: eeColX, bounds: eeColumnBounds } : null);
      const yRows: Array<{ y: number; tokens: PdfTextToken[] }> = [];
      for (const tok of pg.tokens) {
        const last = yRows[yRows.length - 1];
        if (last && Math.abs(last.y - tok.y) <= 4) {
          last.tokens.push(tok);
        } else {
          yRows.push({ y: tok.y, tokens: [tok] });
        }
      }

      for (const row of yRows) {
        row.tokens.sort((a, b) => a.x - b.x);
        const text = row.tokens.map((t) => t.str).join(' ').replace(/\s+/g, ' ').trim();
        if (!text || skipLineRx.test(text)) continue;

        const atoms = expandTokenAtoms(row.tokens);
        let uan: string | null = null;
        let uanTokenIdx = -1;
        for (let i = 0; i < atoms.length; i++) {
          const m = atoms[i].str.match(/^[*#]?(\d{12})$/);
          if (m) {
            uan = m[1];
            uanTokenIdx = i;
            break;
          }
        }
        if (!uan) {
          const mText = text.match(/\b(\d{12})\b/);
          if (mText) uan = mText[1];
        }

        const nameTokens: string[] = [];
        const numericTokens: Array<{ x: number; val: number }> = [];
        for (let i = 0; i < atoms.length; i++) {
          if (i === uanTokenIdx) continue;
          const cleanTok = atoms[i].str.trim();
          if (!cleanTok || (uan && cleanTok.includes(uan))) continue;
          const num = parseNumericToken(cleanTok);
          if (num !== null) {
            if (uanTokenIdx !== -1 && i < uanTokenIdx && num < 5000) continue;
            if (uanTokenIdx === -1 && i === 0 && num < 5000) continue;
            numericTokens.push({ x: atoms[i].x, val: num });
          } else if (/[a-zA-Z]/.test(cleanTok) && !/^(mr|mrs|ms|nil|na)$/i.test(cleanTok)) {
            nameTokens.push(cleanTok);
          }
        }

        const memberName = stripSalutation(nameTokens.join(' '));
        if (!memberName || isSummaryOrBlankName(memberName)) continue;

        let epfEE: number | null = null;
        let epfWages: number | null = null;

        if (!eeHeadingAmbiguous && eeColumn?.bounds) {
          const closest = [...numericTokens].sort(
            (a, b) => Math.abs(a.x - eeColumn.x) - Math.abs(b.x - eeColumn.x)
          ).find((item) => item.x >= eeColumn.bounds![0] && item.x < eeColumn.bounds![1]);
          if (closest) epfEE = closest.val;
        }
        if (epfWagesColX !== null) {
          const closestWage = [...numericTokens].sort(
            (a, b) => Math.abs(a.x - epfWagesColX!) - Math.abs(b.x - epfWagesColX!)
          )[0];
          if (closestWage && Math.abs(closestWage.x - epfWagesColX) <= 65) epfWages = closestWage.val;
        }
        parsed.push({
          lineNumber: parsed.length + 1,
          uan,
          name: memberName,
          epfWages,
          epfEE,
        });
      }
    }
  }

  if (parsed.length === 0) {
    const allText = pages.map((p) => p.tokens.map((t) => t.str).join(' ')).join(' ');
    if (/combined\s*challan/i.test(allText)) {
      warnings.push(
        'Uploaded PDF is an EPF Combined Challan summary (totals only, no individual UAN rows). Please upload the member-wise EPF ECR PDF.'
      );
    } else {
      warnings.push(
        'No EPF ECR member rows (12-digit UAN + EE contribution) could be extracted from the PDF.'
      );
    }
  }
  if (eeColX === null) {
    warnings.push('Could not identify an EE employee contribution heading in the PF ECR PDF. PF amounts were left blank for manual review.');
  } else if (!eeHeadingAmbiguous && !eeColumnBounds) {
    warnings.push('The EE heading was found, but its numeric column could not be isolated from neighboring headings. PF amounts were left blank for manual review.');
  }

  return {
    rows: parsed,
    warnings,
    diagnostics: {
      contributionHeading: eeHeadingAmbiguous ? null : eeHeadingLabel,
      identifierHeading: 'UAN',
      sampleRows: parsed.slice(0, 3).map((row) => ({ employee: row.name, identifier: row.uan, amount: row.epfEE })),
    },
  };
}

/**
 * Parses an ESIC IP Contribution PDF into member rows (IP Number, IP Name, Paid Days, Wages, IP Contribution).
 * Uses column-bounded vertical anchor banding so wrapped IP Names and Reason codes ("No Work",
 * "Out of Coverage", "Doesnt Belong To This") stay strictly isolated.
 */
export async function parseEsicIpPdf(
  buffer: Buffer
): Promise<{ rows: EsicIpRow[]; warnings: string[]; diagnostics: NonNullable<UploadParseDiagnostics['pdf']> }> {
  const warnings: string[] = [];
  const pages = await extractPdfPageTokens(buffer);
  if (pages.length === 0) {
    return {
      rows: [],
      warnings: ['No readable text found in ESIC IP PDF (scanned image PDFs require OCR).'],
      diagnostics: { contributionHeading: null, identifierHeading: 'IP Number', sampleRows: [] },
    };
  }

  let ipNumHeaderX: number | null = null;
  let ipNameHeaderX: number | null = null;
  let daysHeaderX: number | null = null;
  let wagesHeaderX: number | null = null;
  let ipContribHeaderX: number | null = null;
  let ipContributionHeadingLabel: string | null = null;
  let reasonHeaderX: number | null = null;
  let ipContribHeadingAmbiguous = false;

  for (const pg of pages) {
    const ipNumberHeader = pg.tokens.find((t) => /^ip\s*(number|no\.?)$/i.test(t.str.trim()));
    const ipNameHeader = pg.tokens.find((t) => /^ip\s*name$/i.test(t.str.trim()));
    const ipLabelTokens = pg.tokens.filter((t) => /^ip$/i.test(t.str.trim()));
    const numberWords = pg.tokens.filter((t) => /^(number|no\.?)$/i.test(t.str.trim()));
    const nameWords = pg.tokens.filter((t) => /^name$/i.test(t.str.trim()));
    const splitIpNumber = ipLabelTokens.flatMap((ipWord) => numberWords
      .filter((word) => Math.abs(ipWord.x - word.x) <= 18 && Math.abs(ipWord.y - word.y) <= 42)
      .map(() => ({ x: ipWord.x, y: ipWord.y })))[0];
    const splitIpName = ipLabelTokens.flatMap((ipWord) => nameWords
      .filter((word) => Math.abs(ipWord.x - word.x) <= 18 && Math.abs(ipWord.y - word.y) <= 42)
      .map(() => ({ x: ipWord.x, y: ipWord.y })))[0];
    const numberHeader = ipNumberHeader ?? splitIpNumber;
    const nameHeader = ipNameHeader ?? splitIpName;
    if (numberHeader && ipNumHeaderX === null) ipNumHeaderX = numberHeader.x;
    if (nameHeader && ipNameHeaderX === null) ipNameHeaderX = nameHeader.x;

    const contributionHeaders = pg.tokens.filter((t) =>
      /^(ip\s*contribution|ip\s*contrib(?:ution)?|employee\s*contribution|ip\s*share|contribution)$/i.test(t.str.trim())
    ).map((t) => ({ x: t.x, y: t.y }));
    const contributionWords = pg.tokens.filter((t) => /^contribution$/i.test(t.str.trim()));
    for (const ipWord of ipLabelTokens) {
      for (const contributionWord of contributionWords) {
        if (Math.abs(ipWord.x - contributionWord.x) <= 18 && Math.abs(ipWord.y - contributionWord.y) <= 42) {
          contributionHeaders.push({ x: ipWord.x, y: (ipWord.y + contributionWord.y) / 2 });
        }
      }
    }
    const employeeWords = pg.tokens.filter((t) => /^employee$/i.test(t.str.trim()));
    for (const employeeWord of employeeWords) {
      for (const contributionWord of contributionWords) {
        if (Math.abs(employeeWord.x - contributionWord.x) <= 18 && Math.abs(employeeWord.y - contributionWord.y) <= 42) {
          contributionHeaders.push({ x: employeeWord.x, y: (employeeWord.y + contributionWord.y) / 2 });
        }
      }
    }
    const headingAnchor = nameHeader ?? numberHeader;
    if (headingAnchor && contributionHeaders.length) {
      const nearTableHeading = contributionHeaders.filter((heading) =>
        heading.x > headingAnchor.x && Math.abs(heading.y - headingAnchor.y) <= Math.max(42, pg.height * 0.08)
      );
      const distinctContributionXs = [...new Set(nearTableHeading.map((heading) => heading.x))];
      if (distinctContributionXs.length > 1) {
        ipContribHeadingAmbiguous = true;
        warnings.push('Multiple IP contribution headings were found in the ESIC PDF. IP amounts were left blank for manual review.');
      } else if (distinctContributionXs.length === 1 && ipContribHeaderX === null) {
        ipContribHeaderX = distinctContributionXs[0];
        ipContributionHeadingLabel = 'IP Contribution';
      }
    }

    for (const t of pg.tokens) {
      const tl = t.str.trim().toLowerCase();
      if (/^days$|^no\.?\s*of\s*days$/.test(tl) && daysHeaderX === null) daysHeaderX = t.x;
      else if (/^(total\s*wages|monthly\s*wages|wages|gross)$/.test(tl) && wagesHeaderX === null) wagesHeaderX = t.x;
      else if (/^reason$/.test(tl) && reasonHeaderX === null) reasonHeaderX = t.x;
    }
  }

  const parsed: EsicIpRow[] = [];

  if (ipNumHeaderX !== null && ipNameHeaderX !== null) {
    for (const pg of pages) {
      const columns = [
        { key: 'ip', x: ipNumHeaderX },
        { key: 'name', x: ipNameHeaderX },
        { key: 'days', x: daysHeaderX },
        { key: 'wages', x: wagesHeaderX },
        { key: 'contribution', x: ipContribHeaderX },
        { key: 'reason', x: reasonHeaderX },
      ].filter((column): column is { key: string; x: number } => column.x !== null)
        .sort((a, b) => a.x - b.x);
      const getBounds = (key: string): [number, number] | null => {
        const index = columns.findIndex((column) => column.key === key);
        if (index === -1) return null;
        const current = columns[index].x;
        const left = index > 0 ? (columns[index - 1].x + current) / 2 : 0;
        const right = index < columns.length - 1 ? (current + columns[index + 1].x) / 2 : pg.width;
        return [left, right];
      };
      const ipBounds = getBounds('ip')!;
      const nameBounds = getBounds('name')!;
      const daysBounds = getBounds('days');
      const wagesBounds = getBounds('wages');
      const contributionBounds = ipContribHeadingAmbiguous ? null : getBounds('contribution');
      const reasonBounds = getBounds('reason');
      const headerTextRx = /^(sno\.?|ip\s*(number|no\.?|name)|days|no\.?\s*of\s*days|wages|total\s*wages|ip\s*contribution|ip\s*contrib(?:ution)?|contribution|reason)$/i;
      const headerBottomY = Math.max(0, ...pg.tokens
        .filter((t) => t.y < pg.height * 0.45 && headerTextRx.test(t.str.trim()))
        .map((t) => t.y + 3));

      let footerTopY = pg.height - 25;
      for (const t of pg.tokens) {
        if (t.y > 450 && (/^page\s+\d+\s+of\s+\d+/i.test(t.str) || /^printed\s*on:/i.test(t.str))) {
          footerTopY = Math.min(footerTopY, t.y - 12);
        }
      }

      const anchors = pg.tokens
        .filter(
          (t) =>
            t.y >= headerBottomY &&
            t.y <= footerTopY &&
            t.x >= ipBounds[0] &&
            t.x < ipBounds[1] &&
            /^\d{10}$/.test(t.str)
        )
        .sort((a, b) => a.y - b.y);

      for (let i = 0; i < anchors.length; i++) {
        const anchor = anchors[i];
        const topY =
          i === 0
            ? Math.max(headerBottomY, anchor.y - 15)
            : Math.max(anchor.y - 14, (anchors[i - 1].y + anchor.y) / 2);
        const bottomY =
          i === anchors.length - 1
            ? Math.min(footerTopY, anchor.y + 15)
            : Math.min(anchor.y + 14, (anchor.y + anchors[i + 1].y) / 2);

        const bandTokens = pg.tokens.filter((t) => t.y >= topY && t.y <= bottomY);

        const nameToks = bandTokens
          .filter((t) => t.x >= nameBounds[0] && t.x < nameBounds[1])
          .sort((a, b) => a.y - b.y || a.x - b.x);
        const ipName = nameToks.map((t) => t.str).join(' ').replace(/\s+/g, ' ').trim();
        if (!ipName || isSummaryOrBlankName(ipName)) continue;

        const daysTok = daysBounds ? bandTokens
          .filter((t) => t.x >= daysBounds[0] && t.x < daysBounds[1])
          .map((t) => ({ ...t, val: parseNumericToken(t.str) }))
          .filter((t) => t.val !== null)
          .sort((a, b) => Math.abs(a.y - anchor.y) - Math.abs(b.y - anchor.y))[0] : undefined;

        const wagesTok = wagesBounds ? bandTokens
          .filter((t) => t.x >= wagesBounds[0] && t.x < wagesBounds[1])
          .map((t) => ({ ...t, val: parseNumericToken(t.str) }))
          .filter((t) => t.val !== null)
          .sort((a, b) => Math.abs(a.y - anchor.y) - Math.abs(b.y - anchor.y))[0] : undefined;

        const contribTok = contributionBounds ? bandTokens
          .filter((t) => t.x >= contributionBounds[0] && t.x < contributionBounds[1])
          .map((t) => ({ ...t, val: parseNumericToken(t.str) }))
          .filter((t) => t.val !== null)
          .sort((a, b) => Math.abs(a.y - anchor.y) - Math.abs(b.y - anchor.y))[0] : undefined;

        const reasonText = bandTokens
          .filter(
            (t) =>
              reasonBounds !== null && t.x >= reasonBounds[0] && t.x < reasonBounds[1] &&
              Math.abs(t.y - anchor.y) <= 14
          )
          .sort((a, b) => a.y - b.y || a.x - b.x)
          .map((t) => t.str)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        const normalizedReason = reasonText.toLowerCase().replace(/[^a-z]+/g, ' ').trim();
        const recognizedReason = [
          'out of coverage',
          'doesnt belong to this',
          'does not belong to this',
          'left service',
          'no work',
          'on leave',
        ].find((reason) => normalizedReason.includes(reason)) ?? null;

        parsed.push({
          lineNumber: parsed.length + 1,
          ipNumber: anchor.str,
          name: ipName,
          paidDays: daysTok ? daysTok.val : null,
          wages: wagesTok ? wagesTok.val : null,
          esicIP: contribTok ? contribTok.val : null,
          reason: recognizedReason,
        });
      }
    }
  } else {
    // Custom ESIC PDF fallback
    const skipLineRx =
      /\b(grand\s*total|employer\s*code|challan|contribution\s*period|total\s*ip|summary|page\s*\d+|generated\s*on)\b/i;

    for (const pg of pages) {
      const fallbackColumns = [
        { key: 'ip', x: ipNumHeaderX },
        { key: 'name', x: ipNameHeaderX },
        { key: 'days', x: daysHeaderX },
        { key: 'wages', x: wagesHeaderX },
        { key: 'contribution', x: ipContribHeaderX },
        { key: 'reason', x: reasonHeaderX },
      ].filter((column): column is { key: string; x: number } => column.x !== null)
        .sort((a, b) => a.x - b.x);
      const fallbackBounds = (key: string): [number, number] | null => {
        const index = fallbackColumns.findIndex((column) => column.key === key);
        if (index === -1) return null;
        const current = fallbackColumns[index].x;
        return [
          index > 0 ? (fallbackColumns[index - 1].x + current) / 2 : 0,
          index < fallbackColumns.length - 1 ? (current + fallbackColumns[index + 1].x) / 2 : pg.width,
        ];
      };
      const daysBounds = fallbackBounds('days');
      const wagesBounds = fallbackBounds('wages');
      const contributionBounds = ipContribHeadingAmbiguous ? null : fallbackBounds('contribution');
      const yRows: Array<{ y: number; tokens: PdfTextToken[] }> = [];
      for (const tok of pg.tokens) {
        const last = yRows[yRows.length - 1];
        if (last && Math.abs(last.y - tok.y) <= 4) {
          last.tokens.push(tok);
        } else {
          yRows.push({ y: tok.y, tokens: [tok] });
        }
      }

      for (const row of yRows) {
        row.tokens.sort((a, b) => a.x - b.x);
        const text = row.tokens.map((t) => t.str).join(' ').replace(/\s+/g, ' ').trim();
        if (!text || skipLineRx.test(text)) continue;

        const atoms = expandTokenAtoms(row.tokens);
        let ipNumber: string | null = null;
        let ipTokenIdx = -1;
        for (let i = 0; i < atoms.length; i++) {
          const m = atoms[i].str.match(/^\D*(\d{10})\D*$/);
          if (m) {
            ipNumber = m[1];
            ipTokenIdx = i;
            break;
          }
        }
        if (!ipNumber) {
          const mText = text.match(/\b(\d{10})\b/);
          if (mText) ipNumber = mText[1];
        }

        const nameTokens: string[] = [];
        const numericTokens: Array<{ x: number; val: number }> = [];
        for (let i = 0; i < atoms.length; i++) {
          if (i === ipTokenIdx) continue;
          const cleanTok = atoms[i].str.trim();
          if (!cleanTok || (ipNumber && cleanTok.includes(ipNumber))) continue;
          const num = parseNumericToken(cleanTok);
          if (num !== null) {
            if (ipTokenIdx !== -1 && i < ipTokenIdx && num < 5000) continue;
            if (ipTokenIdx === -1 && i === 0 && num < 5000) continue;
            numericTokens.push({ x: atoms[i].x, val: num });
          } else if (/[a-zA-Z]/.test(cleanTok) && !/^(mr|mrs|ms|nil|na|-)$/i.test(cleanTok)) {
            nameTokens.push(cleanTok);
          }
        }

        const ipName = nameTokens.join(' ').replace(/\s+/g, ' ').trim();
        if (!ipName || isSummaryOrBlankName(ipName)) continue;

        let esicIP: number | null = null;
        let wages: number | null = null;
        let paidDays: number | null = null;

        if (contributionBounds) {
          const contributionCell = numericTokens
            .filter((item) => item.x >= contributionBounds[0] && item.x < contributionBounds[1])
            .sort((a, b) => Math.abs(a.x - ipContribHeaderX!) - Math.abs(b.x - ipContribHeaderX!))[0];
          if (contributionCell) esicIP = contributionCell.val;
        }
        if (wagesBounds) {
          const wagesCell = numericTokens.find((item) => item.x >= wagesBounds[0] && item.x < wagesBounds[1]);
          if (wagesCell) wages = wagesCell.val;
        }
        if (daysBounds) {
          const daysCell = numericTokens.find((item) => item.x >= daysBounds[0] && item.x < daysBounds[1]);
          if (daysCell && daysCell.val <= 31) paidDays = daysCell.val;
        }
        parsed.push({
          lineNumber: parsed.length + 1,
          ipNumber,
          name: ipName,
          paidDays,
          wages,
          esicIP,
        });
      }
    }
  }

  if (parsed.length === 0) {
    warnings.push(
      'No ESIC IP member rows (10-digit IP number + contribution) could be extracted from the PDF.'
    );
  }
  if (ipContribHeaderX === null && !ipContribHeadingAmbiguous) {
    warnings.push('Could not identify an IP Contribution heading in the ESIC PDF. IP amounts were left blank for manual review.');
  }

  return {
    rows: parsed,
    warnings,
    diagnostics: {
      contributionHeading: ipContribHeadingAmbiguous ? null : ipContributionHeadingLabel,
      identifierHeading: 'IP Number',
      sampleRows: parsed.slice(0, 3).map((row) => ({ employee: row.name, identifier: row.ipNumber, amount: row.esicIP })),
    },
  };
}

/**
 * Classifies a single EmployeeAuditRecord against current AuditSettings
 * (PF/IP thresholds, fuzzyNameThreshold, strictUanMatching, flagBlankIpAsReview).
 */
export function classifyRecordWithSettings(
  rec: EmployeeAuditRecord,
  settings: AuditSettings,
  flags: { hasEpf: boolean; hasEsic: boolean }
): EmployeeAuditRecord {
  const pfThreshold = settings.pfDifferenceThreshold ?? settings.differenceThreshold;
  const ipThreshold = settings.ipDifferenceThreshold ?? settings.differenceThreshold;
  const pfZeroAmountsAgree =
    flags.hasEpf && rec.excelEE === 0 && rec.epfEE === 0;
  if (
    rec.flagReason.startsWith('Manually approved match') &&
    rec.matchConfidence === 100
  ) {
    const eeDiff = pfZeroAmountsAgree
      ? 0
      : rec.excelEE !== null && rec.epfEE !== null
        ? Math.abs(rec.excelEE - rec.epfEE)
        : 0;
    const ipDiff =
      rec.excelIP !== null && rec.esicIP !== null ? Math.abs(rec.excelIP - rec.esicIP) : 0;
    if (eeDiff <= pfThreshold && ipDiff <= ipThreshold) {
      return { ...rec, status: 'Matched' };
    }
  }

  const eeDiff = pfZeroAmountsAgree
    ? 0
    : rec.excelEE !== null && rec.epfEE !== null
      ? Math.abs(rec.excelEE - rec.epfEE)
      : null;
  const ipDiff =
    rec.excelIP !== null && rec.esicIP !== null ? Math.abs(rec.excelIP - rec.esicIP) : null;

  let status: VerificationStatus = 'Matched';
  let flagReason = rec.flagReason;
  const normalizedEsicReason = (rec.esicReason ?? '').toLowerCase();
  const esicZeroNotDue =
    flags.hasEsic && rec.excelIP === 0 && rec.esicIP === null;
  const esicZeroAmountsAgree =
    flags.hasEsic && rec.excelIP === 0 && rec.esicIP === 0;
  const pfZeroNotDue =
    flags.hasEpf && rec.excelEE === 0 && rec.epfEE === null;
  const zeroAmountMissingPdf = esicZeroNotDue || pfZeroNotDue;
  const esicCoverageNeedsReview =
    !esicZeroNotDue &&
    !esicZeroAmountsAgree &&
    (/out of coverage|doesnt belong|does not belong/.test(normalizedEsicReason) ||
      ((/no work|left service|on leave/.test(normalizedEsicReason)) && (rec.excelIP ?? 0) > 0));

  // 1. Keep the explicit zero-contribution/no-payment rule visible and configurable.
  if (zeroAmountMissingPdf && !settings.zeroContributionMissingPdfAsMatched) {
    status = 'Needs Review';
    flagReason = 'Excel contribution is ₹0 and the employee is absent from the statutory PDF. Confirm that no payment was due.';
  }
  // 2. Blank IP handling (never coerce blank to 0; only flag when PDF reports positive IP contribution)
  else if (
    settings.flagBlankIpAsReview &&
    rec.excelIP === null &&
    rec.esicIP !== null &&
    rec.esicIP > 0
  ) {
    status = 'Blank IP';
    flagReason = `Excel IP cell is blank while ESIC IP PDF shows ₹${rec.esicIP.toLocaleString('en-IN')}. Blank values are flagged explicitly.`;
  }
  // ESIC coverage reasons need review instead of being treated as a numeric match.
  else if (esicCoverageNeedsReview) {
    status = 'Needs Review';
    flagReason = `ESIC statement reason: ${rec.esicReason}. Excel expected ₹${(rec.excelIP ?? 0).toLocaleString('en-IN')}; PDF records ₹${(rec.esicIP ?? 0).toLocaleString('en-IN')}. Review the coverage status.`;
  }
  // 3. Fuzzy / uncertain identity match
  else if (
    rec.matchConfidence < 100 &&
    (rec.matchConfidence < settings.fuzzyNameThreshold ||
      (settings.strictUanMatching &&
        ((flags.hasEpf && !rec.uan) || (flags.hasEsic && !rec.ipNumber))))
  ) {
    status = 'Needs Review';
    if (
      !rec.flagReason ||
      rec.flagReason.startsWith('All available') ||
      rec.flagReason.startsWith('Matched within')
    ) {
      flagReason = `Uncertain identity / unmapped ID (${rec.matchConfidence}% name similarity); queued for manual verification.`;
    }
  }
  // 4. Missing from uploaded EPF or ESIC PDFs
  else if (
    (flags.hasEpf && rec.excelEE !== null && rec.excelEE > 0 && rec.epfEE === null) ||
    (flags.hasEsic && rec.excelIP !== null && rec.excelIP > 0 && rec.esicIP === null) ||
    (rec.excelEE === null && rec.excelIP === null && (rec.epfEE !== null || rec.esicIP !== null))
  ) {
    status = 'Missing Record';
    if (rec.excelEE === null && rec.excelIP === null) {
      flagReason =
        'Present in statutory PDF challan, but missing from Attendance / Salary Excel register.';
    } else if (flags.hasEpf && rec.excelEE !== null && rec.excelEE > 0 && rec.epfEE === null) {
      flagReason = `Employee present in Excel (₹${rec.excelEE.toLocaleString('en-IN')} EE), but missing from uploaded EPF ECR PDF.`;
    } else {
      flagReason = `Employee present in Excel (₹${(rec.excelIP ?? 0).toLocaleString('en-IN')} IP), but missing from uploaded ESIC IP PDF.`;
    }
  }
  // 5. Excel EE blank when EPF PDF has positive contribution
  else if (rec.excelEE === null && rec.epfEE !== null && rec.epfEE > 0) {
    status = 'Needs Review';
    flagReason = `Excel EE cell is blank while EPF ECR PDF reports ₹${rec.epfEE.toLocaleString('en-IN')}.`;
  }
  // 6. No PDFs uploaded yet — scanned from Excel only
  else if (!flags.hasEpf && !flags.hasEsic) {
    status = settings.verificationScope !== 'pf' && rec.excelIP === null && settings.flagBlankIpAsReview ? 'Blank IP' : 'Needs Review';
    flagReason =
      'Scanned from Attendance / Salary Excel. Upload the selected statutory PDF to verify contributions.';
  }
  // 7. Numeric difference threshold check
  else if (
    (eeDiff !== null && eeDiff > pfThreshold) ||
    (ipDiff !== null && ipDiff > ipThreshold)
  ) {
    status = 'Mismatch';
    const parts: string[] = [];
    if (eeDiff !== null && eeDiff > pfThreshold) {
      parts.push(
        `PF variance of ₹${eeDiff.toLocaleString('en-IN')} (Excel ₹${rec.excelEE!.toLocaleString('en-IN')} vs PDF ₹${rec.epfEE!.toLocaleString('en-IN')}, limit ₹${pfThreshold.toLocaleString('en-IN')})`
      );
    }
    if (ipDiff !== null && ipDiff > ipThreshold) {
      parts.push(
        `ESIC IP variance of ₹${ipDiff.toLocaleString('en-IN')} (Excel ₹${rec.excelIP!.toLocaleString('en-IN')} vs PDF ₹${rec.esicIP!.toLocaleString('en-IN')}, limit ₹${ipThreshold.toLocaleString('en-IN')})`
      );
    }
    flagReason = parts.join('; ');
  }
  // 8. Matched within threshold
  else {
    status = 'Matched';
    const maxVar = Math.max(eeDiff ?? 0, ipDiff ?? 0);
    flagReason =
      maxVar === 0
        ? 'All available contribution fields match with ₹0 variance.'
        : `Matched within PF ₹${pfThreshold.toLocaleString('en-IN')} / IP ₹${ipThreshold.toLocaleString('en-IN')} limits (max variance ₹${maxVar.toLocaleString('en-IN')}).`;
  }

  return {
    ...rec,
    status,
    flagReason,
  };
}

/**
 * Performs cross-document reconciliation across parsed Excel, EPF ECR, and ESIC IP rows.
 * Uses O(1) UAN / IP lookup indices + fuzzy Indian name matching fallback.
 * When an Excel register is uploaded, keeps Total Employees scoped to the Excel roster
 * so site-level payroll sheets aren't flooded by 1,700+ multi-site PDF records.
 */
export function reconcileAuditData(params: {
  excelRows: ExcelEmployeeRow[];
  epfRows: EpfEcrRow[];
  esicRows: EsicIpRow[];
  settings: AuditSettings;
  hasExcel: boolean;
  hasEpf: boolean;
  hasEsic: boolean;
}): {
  records: EmployeeAuditRecord[];
  manualCandidates: ManualMatchCandidate[];
} {
  const { excelRows, epfRows, esicRows, settings, hasExcel } = params;
  const hasEpf = params.hasEpf && settings.verificationScope !== 'esic';
  const hasEsic = params.hasEsic && settings.verificationScope !== 'pf';

  const epfByUan = new Map<string, number>();
  epfRows.forEach((r, idx) => {
    if (r.uan && !epfByUan.has(r.uan)) epfByUan.set(r.uan, idx);
  });

  const esicByIp = new Map<string, number>();
  esicRows.forEach((r, idx) => {
    if (r.ipNumber && !esicByIp.has(r.ipNumber)) esicByIp.set(r.ipNumber, idx);
  });

  // Normalize each name once. The fuzzy fallback can compare one payroll row
  // against thousands of challan rows, so repeating normalization and token
  // distances inside that loop adds avoidable work.
  const excelNameProfiles = excelRows.map((row) => createPersonNameProfile(row.name));
  const epfNameProfiles = hasEpf ? epfRows.map((row) => createPersonNameProfile(row.name)) : [];
  const esicNameProfiles = hasEsic ? esicRows.map((row) => createPersonNameProfile(row.name)) : [];
  const tokenDistanceCache = new Map<string, number>();

  const matchedEpfIdx = new Set<number>();
  const matchedEsicIdx = new Set<number>();
  const manualCandidates: ManualMatchCandidate[] = [];
  const rawRecords: EmployeeAuditRecord[] = [];

  for (let i = 0; i < excelRows.length; i++) {
    const ex = excelRows[i];
    const recId = `scan-emp-${i + 1}`;

    // 1. Match against EPF ECR
    let epfMatch: EpfEcrRow | null = null;
    let epfConf = 100;
    let epfNote = '';

    if (hasEpf && epfRows.length > 0) {
      if (ex.uan) {
        const idx = epfByUan.get(ex.uan);
        if (idx !== undefined && !matchedEpfIdx.has(idx)) {
          epfMatch = epfRows[idx];
          matchedEpfIdx.add(idx);
          epfConf = 100;
          epfNote = `EPF ECR matched by UAN (${ex.uan}).`;
        }
      }

      if (!epfMatch) {
        let bestIdx = -1;
        let bestSim = 0;
        for (let rIdx = 0; rIdx < epfRows.length; rIdx++) {
          if (matchedEpfIdx.has(rIdx)) continue;
          const sim = computeProfileSimilarity(
            excelNameProfiles[i],
            epfNameProfiles[rIdx],
            tokenDistanceCache,
            bestSim,
          );
          if (sim > bestSim) {
            bestSim = sim;
            bestIdx = rIdx;
          }
        }

        if (bestIdx !== -1 && bestSim >= Math.min(68, settings.fuzzyNameThreshold - 5)) {
          epfMatch = epfRows[bestIdx];
          matchedEpfIdx.add(bestIdx);
          const exactEpfNameMatch =
            normalizePersonName(ex.name) === normalizePersonName(epfMatch.name);
          epfConf = !ex.uan && bestSim >= 95 && !exactEpfNameMatch ? 90 : bestSim;
          const reason = !ex.uan
            ? `Excel UAN is blank; matched "${epfMatch.name}" in EPF ECR (${epfConf}% similarity).`
            : `UAN mismatch or variation; fuzzy matched "${epfMatch.name}" (${epfConf}% similarity).`;
          epfNote = reason;

          if (
            epfConf < 98 ||
            (!exactEpfNameMatch && !ex.uan && settings.strictUanMatching)
          ) {
            manualCandidates.push({
              id: `mr-epf-${i + 1}`,
              employeeRecordId: recId,
              excelName: ex.name,
              empCode: ex.empCode,
              excelUan: ex.uan,
              excelIp: ex.ipNumber,
              suggestedPdfName: epfMatch.name,
              pdfSource: 'EPF ECR PDF',
              pdfUanOrIp: epfMatch.uan ?? 'N/A',
              pdfLineNumber: epfMatch.lineNumber,
              confidence: epfConf,
              reason,
              decision: 'Pending',
              excelAmount: ex.excelEE,
              pdfAmount: epfMatch.epfEE,
            });
          }
        }
      }
    }

    // 2. Match against ESIC IP
    let esicMatch: EsicIpRow | null = null;
    let esicConf = 100;
    let esicNote = '';

    if (hasEsic && esicRows.length > 0) {
      if (ex.ipNumber) {
        const idx = esicByIp.get(ex.ipNumber);
        if (idx !== undefined && !matchedEsicIdx.has(idx)) {
          esicMatch = esicRows[idx];
          matchedEsicIdx.add(idx);
          esicConf = 100;
          esicNote = `ESIC IP matched by IP No (${ex.ipNumber}).`;
        }
      }

      // Skip weak fuzzy ESIC matching for employees above statutory ₹21,000 ESIC ceiling who have neither an IP number nor an ESIC deduction in Excel
      const skipNonEsicFuzzy =
        !ex.ipNumber &&
        (ex.excelIP === null || ex.excelIP === 0) &&
        ex.grossWages > 21000;

      if (!esicMatch && !skipNonEsicFuzzy) {
        let bestIdx = -1;
        let bestSim = 0;
        for (let rIdx = 0; rIdx < esicRows.length; rIdx++) {
          if (matchedEsicIdx.has(rIdx)) continue;
          const sim = computeProfileSimilarity(
            excelNameProfiles[i],
            esicNameProfiles[rIdx],
            tokenDistanceCache,
            bestSim,
          );
          if (sim > bestSim) {
            bestSim = sim;
            bestIdx = rIdx;
          }
        }

        const minRequiredEsicSim =
          !ex.ipNumber && (ex.excelIP === null || ex.excelIP === 0)
            ? 88
            : Math.min(68, settings.fuzzyNameThreshold - 5);

        if (bestIdx !== -1 && bestSim >= minRequiredEsicSim) {
          const candidateEsic = esicRows[bestIdx];
          // Avoid pulling a 100% UAN-verified EPF employee into Needs Review for a ₹0 "No Work" ESIC line when Excel has blank IP
          const isZeroNoWorkNoise =
            !ex.ipNumber &&
            ex.excelIP === null &&
            candidateEsic.esicIP === 0 &&
            epfMatch !== null &&
            epfConf === 100;

          if (!isZeroNoWorkNoise) {
            esicMatch = candidateEsic;
            matchedEsicIdx.add(bestIdx);
            const exactEsicNameMatch =
              normalizePersonName(ex.name) === normalizePersonName(esicMatch.name);
            esicConf = !ex.ipNumber && bestSim >= 95 && !exactEsicNameMatch ? 90 : bestSim;
            const reason = !ex.ipNumber
              ? `Excel IP number is blank; matched "${esicMatch.name}" in ESIC IP (${esicConf}% similarity).`
              : `IP number mismatch or variation; fuzzy matched "${esicMatch.name}" (${esicConf}% similarity).`;
            esicNote = reason;

            if (
              esicConf < 98 ||
              (!exactEsicNameMatch && !ex.ipNumber && settings.strictUanMatching)
            ) {
              manualCandidates.push({
                id: `mr-esic-${i + 1}`,
                employeeRecordId: recId,
                excelName: ex.name,
                empCode: ex.empCode,
                excelUan: ex.uan,
                excelIp: ex.ipNumber,
                suggestedPdfName: esicMatch.name,
                pdfSource: 'ESIC IP PDF',
                pdfUanOrIp: esicMatch.ipNumber ?? 'N/A',
                pdfLineNumber: esicMatch.lineNumber,
                confidence: esicConf,
                reason,
                decision: 'Pending',
                excelAmount: ex.excelIP,
                pdfAmount: esicMatch.esicIP,
              });
            }
          }
        }
      }
    }

    const overallConf = Math.min(epfConf, esicConf);
    const sourceNotesParts = [
      `Excel ${ex.worksheetName ? `Sheet "${ex.worksheetName}" ` : ''}Row #${ex.rowIndex}`,
      epfNote ||
        (hasEpf
          ? ex.excelEE === 0
            ? 'No PF payment due (Excel PF EE amount is ₹0).'
            : 'Not matched in EPF ECR'
          : null),
      esicNote ||
        (hasEsic
          ? ex.excelIP === 0
            ? 'No ESIC payment due (Excel IP amount is ₹0).'
            : 'Not matched in ESIC IP'
          : null),
      esicMatch?.reason ? `ESIC reason: ${esicMatch.reason}` : null,
    ].filter(Boolean);

    const baseRecord: EmployeeAuditRecord = {
      id: recId,
      empCode: ex.empCode,
      name: ex.name,
      department: ex.department,
      contractorName: ex.worksheetName ?? null,
      pfNumber: ex.pfNumber,
      location: ex.location,
      uan: ex.uan ?? epfMatch?.uan ?? null,
      ipNumber: ex.ipNumber ?? esicMatch?.ipNumber ?? null,
      attendanceDays: ex.attendanceDays,
      workingDays: ex.workingDays,
      grossWages: ex.grossWages,
      excelEE: hasEpf ? ex.excelEE : null,
      epfEE: epfMatch
        ? epfMatch.epfEE
        : hasEpf && ex.excelEE === 0
          ? 0
          : null,
      excelIP: hasEsic ? ex.excelIP : null,
      esicIP: esicMatch
        ? esicMatch.esicIP
        : hasEsic && ex.excelIP === 0
          ? 0
          : null,
      esicReason: esicMatch?.reason ?? null,
      status: 'Matched',
      flagReason: overallConf < 100 ? epfNote || esicNote : '',
      sourceNotes: sourceNotesParts.join(' · '),
      matchConfidence: overallConf,
    };

    rawRecords.push(classifyRecordWithSettings(baseRecord, settings, { hasEpf, hasEsic }));
  }

  // 3. When NO Excel register is uploaded, surface PDF challan records directly for inspection
  if (!hasExcel) {
    if (hasEpf) {
      epfRows.forEach((epf, idx) => {
        if (matchedEpfIdx.has(idx)) return;
        let pairedEsicIdx = -1;
        if (hasEsic && esicRows.length <= 300) {
          let bestSim = 0;
          esicRows.forEach((esic, eIdx) => {
            if (matchedEsicIdx.has(eIdx)) return;
            const sim = computeNameSimilarity(epf.name, esic.name);
            if (sim >= 85 && sim > bestSim) {
              bestSim = sim;
              pairedEsicIdx = eIdx;
            }
          });
          if (pairedEsicIdx !== -1) matchedEsicIdx.add(pairedEsicIdx);
        }
        const pairedEsic = pairedEsicIdx !== -1 ? esicRows[pairedEsicIdx] : null;
        const baseRec: EmployeeAuditRecord = {
          id: `scan-epf-only-${idx + 1}`,
          empCode: `PDF-EPF-${idx + 1}`,
          name: epf.name,
          department: 'EPF Challan',
          uan: epf.uan,
          ipNumber: pairedEsic?.ipNumber ?? null,
          attendanceDays: pairedEsic?.paidDays ?? 0,
          workingDays: 26,
          grossWages: epf.epfWages ?? pairedEsic?.wages ?? 0,
          excelEE: null,
          epfEE: epf.epfEE,
          excelIP: null,
          esicIP: pairedEsic?.esicIP ?? null,
          status: 'Missing Record',
          flagReason: 'Present in statutory PDF challan; upload Attendance / Salary Excel to verify.',
          sourceNotes: `EPF ECR Line #${epf.lineNumber}${pairedEsic ? ` · ESIC Line #${pairedEsic.lineNumber}` : ''}`,
          matchConfidence: 100,
        };
        rawRecords.push(classifyRecordWithSettings(baseRec, settings, { hasEpf, hasEsic }));
      });
    }

    if (hasEsic) {
      esicRows.forEach((esic, idx) => {
        if (matchedEsicIdx.has(idx)) return;
        const baseRec: EmployeeAuditRecord = {
          id: `scan-esic-only-${idx + 1}`,
          empCode: `PDF-ESI-${idx + 1}`,
          name: esic.name,
          department: 'ESIC Challan',
          uan: null,
          ipNumber: esic.ipNumber,
          attendanceDays: esic.paidDays ?? 0,
          workingDays: 26,
          grossWages: esic.wages ?? 0,
          excelEE: null,
          epfEE: null,
          excelIP: null,
          esicIP: esic.esicIP,
          status: 'Missing Record',
          flagReason: 'Present in ESIC IP PDF; upload Attendance / Salary Excel to verify.',
          sourceNotes: `ESIC IP Line #${esic.lineNumber}`,
          matchConfidence: 100,
        };
        rawRecords.push(classifyRecordWithSettings(baseRec, settings, { hasEpf, hasEsic }));
      });
    }
  }

  return { records: rawRecords, manualCandidates };
}
