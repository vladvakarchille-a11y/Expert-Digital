import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

export type ExportCell = string | number | boolean | null | undefined;

/** Neutralizes spreadsheet formula injection (CSV/Excel) for string cells. */
export function sanitizeSpreadsheetCell(value: ExportCell): string | number {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? value : '';
  if (typeof value === 'boolean') return value ? 'Oui' : 'Non';
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

/** Cleans French thin spaces/smart quotes so Helvetica in jsPDF renders crisply. */
export function sanitizePdfText(value: ExportCell): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/\u202F|\u00A0/g, ' ')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/•/g, '-')
    .replace(/→/g, '->')
    .replace(/€/g, 'EUR');
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

export function exportToCSV(filename: string, headers: string[], rows: ExportCell[][]) {
  const escape = (val: ExportCell) => {
    const safe = String(sanitizeSpreadsheetCell(val)).replace(/"/g, '""');
    return `"${safe}"`;
  };
  const csv = [
    headers.map(escape).join(';'),
    ...rows.map((r) => r.map(escape).join(';')),
  ].join('\r\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`);
}

export function exportToXLSX(
  filename: string,
  sheetName: string,
  headers: string[],
  rows: ExportCell[][],
  summaryRows?: ExportCell[][],
) {
  const wb = XLSX.utils.book_new();
  const safeRows = rows.map((r) => r.map(sanitizeSpreadsheetCell));
  const ws = XLSX.utils.aoa_to_sheet([headers.map(sanitizeSpreadsheetCell), ...safeRows]);

  // Estimate column widths for crisp Excel layout
  ws['!cols'] = headers.map((h, colIdx) => {
    let maxLen = h.length;
    for (const r of safeRows.slice(0, 100)) {
      const len = String(r[colIdx] ?? '').length;
      if (len > maxLen) maxLen = len;
    }
    return { wch: Math.min(48, Math.max(12, maxLen + 3)) };
  });

  const cleanSheetName = sheetName.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'DONNEES';
  XLSX.utils.book_append_sheet(wb, ws, cleanSheetName);

  if (summaryRows && summaryRows.length > 0) {
    const safeSummary = summaryRows.map((r) => r.map(sanitizeSpreadsheetCell));
    const sumWs = XLSX.utils.aoa_to_sheet(safeSummary);
    sumWs['!cols'] = [{ wch: 28 }, { wch: 30 }];
    XLSX.utils.book_append_sheet(wb, sumWs, 'SYNTHESE');
  }

  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function exportMultiSheetXLSX(
  filename: string,
  sheets: Array<{ name: string; headers: string[]; rows: ExportCell[][] }>,
  summaryRows?: ExportCell[][],
) {
  const wb = XLSX.utils.book_new();
  if (summaryRows && summaryRows.length > 0) {
    const sumWs = XLSX.utils.aoa_to_sheet(summaryRows.map((r) => r.map(sanitizeSpreadsheetCell)));
    sumWs['!cols'] = [{ wch: 28 }, { wch: 24 }, { wch: 30 }];
    XLSX.utils.book_append_sheet(wb, sumWs, 'SYNTHESE');
  }
  for (const s of sheets) {
    const safeRows = s.rows.map((r) => r.map(sanitizeSpreadsheetCell));
    const ws = XLSX.utils.aoa_to_sheet([s.headers.map(sanitizeSpreadsheetCell), ...safeRows]);
    ws['!cols'] = s.headers.map((h, ci) => {
      let maxLen = h.length;
      for (const r of safeRows.slice(0, 80)) {
        const len = String(r[ci] ?? '').length;
        if (len > maxLen) maxLen = len;
      }
      return { wch: Math.min(44, Math.max(12, maxLen + 2)) };
    });
    const cleanName = s.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'FEUILLE';
    XLSX.utils.book_append_sheet(wb, ws, cleanName);
  }
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function exportToPDF(options: {
  filename: string;
  title: string;
  companyName?: string;
  subtitle?: string;
  summaryLine?: string;
  headers: string[];
  rows: ExportCell[][];
  orientation?: 'landscape' | 'portrait';
}) {
  const orientation = options.orientation ?? (options.headers.length > 6 ? 'landscape' : 'portrait');
  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  // Branded Expert Digital header bar
  doc.setFillColor(16, 24, 40);
  doc.rect(0, 0, pageWidth, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(sanitizePdfText(options.companyName || 'EXPERT DIGITAL'), 14, 12);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(191, 219, 254);
  doc.text(
    sanitizePdfText(
      options.subtitle || `${options.title}  -  Genere le ${new Date().toLocaleDateString('fr-FR')}`,
    ),
    14,
    20,
  );

  let startY = 34;
  if (options.summaryLine) {
    doc.setTextColor(30, 41, 59);
    doc.setFontSize(9);
    doc.text(sanitizePdfText(options.summaryLine), 14, startY);
    startY += 6;
  }

  autoTable(doc, {
    startY,
    head: [options.headers.map(sanitizePdfText)],
    body: options.rows.map((r) => r.map(sanitizePdfText)),
    styles: {
      fontSize: options.headers.length > 8 ? 7.2 : 8.2,
      cellPadding: 2.5,
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [37, 99, 235],
      textColor: 255,
      fontStyle: 'bold',
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    margin: { left: 14, right: 14, bottom: 16 },
    didDrawPage: (hookData) => {
      doc.setFontSize(8);
      doc.setTextColor(148, 163, 184);
      doc.text(
        sanitizePdfText(`${options.companyName || 'Expert Digital'} - Export confidentiel`),
        14,
        pageHeight - 8,
      );
      doc.text(`Page ${hookData.pageNumber}`, pageWidth - 14, pageHeight - 8, { align: 'right' });
    },
  });

  doc.save(options.filename.endsWith('.pdf') ? options.filename : `${options.filename}.pdf`);
}
