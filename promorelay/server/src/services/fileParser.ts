import path from 'node:path';
import ExcelJS from 'exceljs';
import Papa from 'papaparse';

export interface ParsedRow {
  rowNumber: number; // as the user sees it in Excel (header is row 1)
  data: Record<string, string>;
}

export interface ParsedSheet {
  headers: string[];
  rows: ParsedRow[];
}

export class FileParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FileParseError';
  }
}

export const MAX_ROWS = 50_000;

export async function parseSpreadsheet(buffer: Buffer, fileName: string): Promise<ParsedSheet> {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === '.csv' || ext === '.txt') return parseCsv(buffer);
  if (ext === '.xlsx') return parseXlsx(buffer);
  if (ext === '.xls')
    throw new FileParseError(
      'Old Excel (.xls) files are not supported. Open the file in Excel or Google Sheets and save it as .xlsx or .csv.',
    );
  throw new FileParseError('Upload a .csv or .xlsx file.');
}

function parseCsv(buffer: Buffer): ParsedSheet {
  let text = buffer.toString('utf8');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // Excel's UTF-8 BOM
  const result = Papa.parse<string[]>(text, { skipEmptyLines: false });
  const rowNumbers = result.data.map((_row, index) => index + 1);
  return fromMatrix(result.data, rowNumbers);
}

async function parseXlsx(buffer: Buffer): Promise<ParsedSheet> {
  const workbook = new ExcelJS.Workbook();
  try {
    // exceljs's typings predate Node's generic Buffer type.
    await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  } catch {
    throw new FileParseError('Could not read this Excel file. Make sure it is a valid .xlsx file.');
  }
  const sheet = workbook.worksheets.find((ws) => ws.actualRowCount > 0) ?? workbook.worksheets[0];
  if (!sheet) throw new FileParseError('The Excel file has no sheets.');

  const matrix: string[][] = [];
  const rowNumbers: number[] = [];
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    const cells: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell, column) => {
      cells[column - 1] = cellToString(cell.value);
    });
    matrix.push(Array.from(cells, (c) => c ?? ''));
    rowNumbers.push(rowNumber);
  });
  return fromMatrix(matrix, rowNumbers);
}

function cellToString(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  // Phone numbers typed into Excel are often stored as numbers.
  if (typeof value === 'number') return Number.isInteger(value) ? value.toFixed(0) : String(value);
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if ('richText' in value) return value.richText.map((part) => part.text).join('');
    if ('formula' in value || 'sharedFormula' in value)
      return cellToString((value as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue);
    if ('hyperlink' in value) {
      const text = (value as ExcelJS.CellHyperlinkValue).text as unknown;
      return typeof text === 'string' ? text : cellToString(text as ExcelJS.CellValue);
    }
    if ('error' in value) return '';
  }
  return String(value);
}

function fromMatrix(matrix: unknown[][], rowNumbers: number[]): ParsedSheet {
  const isEmpty = (row: unknown[]) => row.every((cell) => String(cell ?? '').trim() === '');
  const headerIndex = matrix.findIndex((row) => !isEmpty(row));
  if (headerIndex === -1) throw new FileParseError('The file is empty.');

  const used = new Map<string, number>();
  const headers = matrix[headerIndex].map((cell, i) => {
    const base = String(cell ?? '').trim() || `Column ${i + 1}`;
    const count = (used.get(base) ?? 0) + 1;
    used.set(base, count);
    return count === 1 ? base : `${base} (${count})`;
  });

  const rows: ParsedRow[] = [];
  for (let i = headerIndex + 1; i < matrix.length; i++) {
    const cells = matrix[i];
    if (isEmpty(cells)) continue;
    const data: Record<string, string> = {};
    headers.forEach((header, col) => {
      data[header] = String(cells[col] ?? '').trim();
    });
    rows.push({ rowNumber: rowNumbers[i], data });
    if (rows.length > MAX_ROWS)
      throw new FileParseError(`The file has more than ${MAX_ROWS.toLocaleString()} rows. Split it into smaller files.`);
  }

  if (!rows.length) throw new FileParseError('The file has a header row but no data rows.');
  return { headers, rows };
}
