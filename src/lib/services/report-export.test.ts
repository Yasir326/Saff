import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import type { AdminReport } from './admin-report';
import { reportToCsv, reportToXlsx } from './report-export';

const report: AdminReport = {
  selfReported: true,
  period: 'week',
  start: '2026-11-16',
  end: '2026-11-23',
  anchor: '2026-11-20',
  prayer: 'all',
  qiadat: 'all',
  summary: { eligible: 40, participants: 12, credits: 18, rate: 30, suppressed: false },
  prayers: [{ prayer: 'fajr', credits: 4, participants: 4, suppressed: true }],
  qiadats: [
    {
      qiadat: 'blackburn',
      label: 'Blackburn',
      eligible: 3,
      participants: 1,
      credits: 1,
      rate: null,
      rank: null,
      suppressed: true,
    },
  ],
  trend: [{ date: '2026-11-20', credits: null, participants: null, suppressed: true }],
};

describe('report export', () => {
  it('writes a CSV of aggregates and withholds suppressed cells', () => {
    const csv = reportToCsv(report);
    expect(csv).toContain('Attendance is self-reported');
    expect(csv).toContain('Blackburn,Suppressed,Suppressed,Suppressed,Suppressed,Suppressed');
    expect(csv).not.toMatch(/\b900001\b/);
  });

  it('writes a real Excel workbook with the five report sheets', async () => {
    const bytes = await reportToXlsx(report);
    expect(bytes.subarray(0, 2).toString()).toBe('PK');
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(bytes as unknown as ExcelJS.Buffer);
    expect(book.worksheets.map((sheet) => sheet.name)).toEqual([
      'Regional Summary',
      'Qiadat Breakdown',
      'Prayer Breakdown',
      'Daily Attendance',
      'Report Information',
    ]);
    expect(book.getWorksheet('Report Information')?.getCell('B1').value).toBe('Self-reported');
  });
});
