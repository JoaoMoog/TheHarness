/**
 * Uma planilha do Excel (.xlsx) feita aqui mesmo, sem biblioteca: o arquivo é
 * um ZIP com alguns XML dentro. Só o que o app usa: texto, número, fórmula,
 * estilos simples, larguras, células mescladas, cabeçalho congelado, lista
 * de opções numa coluna e cor conforme o valor. Roda no navegador e no Node.
 */

export interface CellStyle {
  bold?: boolean;
  italic?: boolean;
  /** Tamanho da fonte, em pontos (11 se não disser). */
  size?: number;
  /** Cor da letra, "RRGGBB". */
  color?: string;
  /** Cor de fundo, "RRGGBB". */
  fill?: string;
  wrap?: boolean;
  align?: 'left' | 'center' | 'right';
  valign?: 'top' | 'center';
  border?: boolean;
}

export type CellValue = string | number | { formula: string } | null | undefined;

export interface Cell {
  value: CellValue;
  style?: CellStyle;
}

export interface SheetRow {
  cells: Array<Cell | CellValue>;
  /** Altura em pontos; sem ela, o Excel usa a padrão. */
  height?: number;
}

export interface Sheet {
  name: string;
  /** Larguras das colunas, em caracteres, da primeira em diante. */
  columns?: number[];
  rows: SheetRow[];
  /** Células mescladas, como "A1:F1". */
  merges?: string[];
  /** Quantas linhas do topo ficam paradas ao rolar. */
  freezeRows?: number;
  /** Lista de opções numa faixa ("G8:G40"). */
  choices?: Array<{ range: string; options: string[]; prompt?: string }>;
  /** Cor da célula conforme o texto dela. */
  highlights?: Array<{ range: string; equals: string; style: CellStyle }>;
  /** Imprime deitado, cabendo na largura da página. */
  landscape?: boolean;
}

/* ----------------------------------------------------------------- XML */

const escapeXml = (text: string): string =>
  text
    // O XML não aceita os caracteres de controle (fora tab e quebra de linha).
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** A coluna em letras: 0 → A, 25 → Z, 26 → AA. */
export function columnName(index: number): string {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

const isCell = (value: Cell | CellValue): value is Cell => typeof value === 'object' && value !== null && 'value' in value;

/** Os estilos, cada um uma vez: o índice de cada um é o "s" da célula. */
class Styles {
  private readonly keys: string[] = [''];
  private readonly list: CellStyle[] = [{}];
  private readonly dxfs: CellStyle[] = [];

  index(style: CellStyle | undefined): number {
    if (!style) return 0;
    const key = JSON.stringify(style, Object.keys(style).sort());
    const found = this.keys.indexOf(key);
    if (found >= 0) return found;
    this.keys.push(key);
    this.list.push(style);
    return this.list.length - 1;
  }

  /** Um estilo de "cor conforme o valor". */
  dxf(style: CellStyle): number {
    this.dxfs.push(style);
    return this.dxfs.length - 1;
  }

  xml(): string {
    const font = (style: CellStyle): string =>
      `<font>${style.bold ? '<b/>' : ''}${style.italic ? '<i/>' : ''}<sz val="${style.size ?? 11}"/>${style.color ? `<color rgb="FF${style.color}"/>` : ''}<name val="Calibri"/><family val="2"/></font>`;
    const fill = (style: CellStyle): string =>
      style.fill ? `<fill><patternFill patternType="solid"><fgColor rgb="FF${style.fill}"/><bgColor indexed="64"/></patternFill></fill>` : '';
    const side = (name: string): string => `<${name} style="thin"><color rgb="FFBFBFBF"/></${name}>`;
    const border = `<border>${side('left')}${side('right')}${side('top')}${side('bottom')}<diagonal/></border>`;
    // Os dois primeiros preenchimentos são reservados pelo Excel.
    const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>', ...this.list.slice(1).map(fill).filter(Boolean)];
    let nextFill = 2;
    const xfs = this.list.map((style, index) => {
      const fillId = index > 0 && style.fill ? nextFill++ : 0;
      const alignment =
        style.wrap || style.align || style.valign
          ? `<alignment${style.align ? ` horizontal="${style.align}"` : ''}${style.valign ? ` vertical="${style.valign}"` : ''}${style.wrap ? ' wrapText="1"' : ''}/>`
          : '';
      return `<xf numFmtId="0" fontId="${index}" fillId="${fillId}" borderId="${style.border ? 1 : 0}" xfId="0"${index > 0 ? ' applyFont="1"' : ''}${fillId ? ' applyFill="1"' : ''}${style.border ? ' applyBorder="1"' : ''}${alignment ? ` applyAlignment="1">${alignment}</xf>` : '/>'}`;
    });
    const dxfs = this.dxfs.map(
      (style) =>
        `<dxf>${style.bold || style.color ? `<font>${style.bold ? '<b/>' : ''}${style.color ? `<color rgb="FF${style.color}"/>` : ''}</font>` : ''}${style.fill ? `<fill><patternFill patternType="solid"><bgColor rgb="FF${style.fill}"/></patternFill></fill>` : ''}</dxf>`,
    );
    return [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
      `<fonts count="${this.list.length}">${this.list.map(font).join('')}</fonts>`,
      `<fills count="${fills.length}">${fills.join('')}</fills>`,
      `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>${border}</borders>`,
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>',
      `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>`,
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>',
      `<dxfs count="${dxfs.length}">${dxfs.join('')}</dxfs>`,
      '</styleSheet>',
    ].join('');
  }
}

function sheetXml(sheet: Sheet, styles: Styles): string {
  const rows = sheet.rows.map((row, r) => {
    const cells = row.cells.map((entry, c) => {
      const cell: Cell = isCell(entry) ? entry : { value: entry };
      const ref = `${columnName(c)}${r + 1}`;
      const s = styles.index(cell.style);
      const style = s ? ` s="${s}"` : '';
      const value = cell.value;
      if (value === null || value === undefined || value === '') return style ? `<c r="${ref}"${style}/>` : '';
      if (typeof value === 'number') return `<c r="${ref}"${style}><v>${Number.isFinite(value) ? value : 0}</v></c>`;
      if (typeof value === 'object') return `<c r="${ref}"${style}><f>${escapeXml(value.formula)}</f></c>`;
      return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
    });
    const height = row.height ? ` ht="${row.height}" customHeight="1"` : '';
    return `<row r="${r + 1}"${height}>${cells.join('')}</row>`;
  });
  const freeze = sheet.freezeRows
    ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${sheet.freezeRows}" topLeftCell="A${sheet.freezeRows + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${sheet.freezeRows + 1}" sqref="A${sheet.freezeRows + 1}"/></sheetView></sheetViews>`
    : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>';
  const columns = sheet.columns?.length
    ? `<cols>${sheet.columns.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join('')}</cols>`
    : '';
  const merges = sheet.merges?.length ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map((range) => `<mergeCell ref="${range}"/>`).join('')}</mergeCells>` : '';
  const highlights = (sheet.highlights ?? [])
    .map(
      (rule, index) =>
        `<conditionalFormatting sqref="${rule.range}"><cfRule type="cellIs" dxfId="${styles.dxf(rule.style)}" priority="${index + 1}" operator="equal"><formula>"${escapeXml(rule.equals.replace(/"/g, '""'))}"</formula></cfRule></conditionalFormatting>`,
    )
    .join('');
  const choices = sheet.choices?.length
    ? `<dataValidations count="${sheet.choices.length}">${sheet.choices
        .map(
          (choice) =>
            `<dataValidation type="list" allowBlank="1" showInputMessage="${choice.prompt ? 1 : 0}" showErrorMessage="1"${choice.prompt ? ` prompt="${escapeXml(choice.prompt)}"` : ''} sqref="${choice.range}"><formula1>"${escapeXml(choice.options.map((option) => option.replace(/[",]/g, ' ')).join(','))}"</formula1></dataValidation>`,
        )
        .join('')}</dataValidations>`
    : '';
  const page = sheet.landscape ? '<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>' : '';
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    sheet.landscape ? '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' : '',
    freeze,
    '<sheetFormatPr defaultRowHeight="15"/>',
    columns,
    `<sheetData>${rows.join('')}</sheetData>`,
    merges,
    highlights,
    choices,
    '<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>',
    page,
    '</worksheet>',
  ].join('');
}

/** O nome de uma aba: até 31 caracteres, sem os que o Excel recusa, sem repetir. */
function sheetNames(sheets: readonly Sheet[]): string[] {
  const used = new Set<string>();
  return sheets.map((sheet, index) => {
    const base = sheet.name.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || `Planilha${index + 1}`;
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base.slice(0, 28)} ${n}`;
    used.add(name.toLowerCase());
    return name;
  });
}

/** Os arquivos de dentro do .xlsx. */
export function workbookFiles(sheets: readonly Sheet[], title?: string): Array<{ name: string; text: string }> {
  if (sheets.length === 0) throw new Error('A workbook needs at least one sheet.');
  const styles = new Styles();
  const names = sheetNames(sheets);
  const sheetFiles = sheets.map((sheet, index) => ({ name: `xl/worksheets/sheet${index + 1}.xml`, text: sheetXml(sheet, styles) }));
  const header = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  return [
    {
      name: '[Content_Types].xml',
      text: `${header}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets
        .map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
        .join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    },
    {
      name: '_rels/.rels',
      text: `${header}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    },
    {
      name: 'docProps/core.xml',
      text: `${header}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escapeXml(title ?? '')}</dc:title><dc:creator>mharness</dc:creator></cp:coreProperties>`,
    },
    {
      name: 'xl/workbook.xml',
      text: `${header}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets>${names
        .map((name, index) => `<sheet name="${escapeXml(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`)
        .join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      text: `${header}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
        .map(
          (_, index) =>
            `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`,
        )
        .join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    },
    ...sheetFiles,
    // Os estilos por último: as abas é que dizem quais existem.
    { name: 'xl/styles.xml', text: styles.xml() },
  ];
}

/* ----------------------------------------------------------------- ZIP */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Um ZIP sem compressão ("store"): o Excel lê, e o arquivo de um roteiro é pequeno. */
export function zipStore(files: ReadonlyArray<{ name: string; data: Uint8Array }>): Uint8Array {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  // 1º de janeiro de 2026, 00:00, no formato do DOS: a data não importa e assim o arquivo sai sempre igual.
  const dosTime = 0;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const crc = crc32(file.data);
    const size = file.data.length;
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // nomes em UTF-8
    local.setUint16(8, 0, true);
    local.setUint16(10, dosTime, true);
    local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, size, true);
    local.setUint32(22, size, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    parts.push(new Uint8Array(local.buffer), name, file.data);

    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(8, 0x0800, true);
    entry.setUint16(10, 0, true);
    entry.setUint16(12, dosTime, true);
    entry.setUint16(14, dosDate, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, size, true);
    entry.setUint32(24, size, true);
    entry.setUint16(28, name.length, true);
    entry.setUint32(42, offset, true);
    central.push(new Uint8Array(entry.buffer), name);
    offset += 30 + name.length + size;
  }
  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of all) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** O arquivo .xlsx pronto, em bytes. */
export function writeXlsx(sheets: readonly Sheet[], title?: string): Uint8Array {
  const encoder = new TextEncoder();
  return zipStore(workbookFiles(sheets, title).map((file) => ({ name: file.name, data: encoder.encode(file.text) })));
}

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
