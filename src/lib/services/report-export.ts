import 'server-only';
import ExcelJS from 'exceljs';
import type { AdminReport } from './admin-report';

function cell(value: number | null, suppressed: boolean): string | number {
  if (suppressed || value == null) return 'Suppressed';
  return value;
}

export function reportToCsv(report: AdminReport): string {
  const lines = [
    'Saff regional report',
    'Attendance is self-reported',
    'Qiadat and cohort are self-selected',
    `Period,${report.period}`,
    `From,${report.start}`,
    `Until,${report.end}`,
    `Prayer,${report.prayer}`,
    `Qiadat,${report.qiadat}`,
    '',
    'Qiadat,Registered Saff profiles,Unique participants,Salat recorded,Registered-profile participation %,Rank',
  ];
  for (const row of report.qiadats) {
    lines.push(
      [
        row.label,
        cell(row.eligible, row.suppressed),
        cell(row.participants, row.suppressed),
        cell(row.credits, row.suppressed),
        row.suppressed || row.rate == null ? 'Suppressed' : row.rate,
        row.suppressed || row.rank == null ? 'Suppressed' : row.rank,
      ].join(','),
    );
  }
  lines.push('', 'Prayer,Salat recorded,Unique participants');
  for (const row of report.prayers) {
    lines.push([row.prayer, cell(row.credits, row.suppressed), cell(row.participants, row.suppressed)].join(','));
  }
  lines.push('', 'Date,Salat recorded,Unique participants');
  for (const row of report.trend) {
    lines.push([row.date, cell(row.credits, row.suppressed), cell(row.participants, row.suppressed)].join(','));
  }
  return `${lines.join('\n')}\n`;
}

export async function reportToXlsx(report: AdminReport): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  book.creator = 'Saff';
  const summary = book.addWorksheet('Regional Summary');
  summary.addRows([
    ['Saff regional summary'],
    ['Attendance', 'Self-reported'],
    ['Period', report.period],
    ['From', report.start],
    ['Until', report.end],
    ['Prayer', report.prayer],
    ['Qiadat', report.qiadat],
    [],
    ['Registered Saff profiles', cell(report.summary.eligible, report.summary.suppressed)],
    ['Unique participants', cell(report.summary.participants, report.summary.suppressed)],
    ['Salat recorded', cell(report.summary.credits, report.summary.suppressed)],
    ['Registered-profile participation %', report.summary.suppressed || report.summary.rate == null ? 'Suppressed' : report.summary.rate],
    ['Note', 'Self-reported attendance. Qiadat and cohort are self-selected.'],
  ]);

  const qiadats = book.addWorksheet('Qiadat Breakdown');
  qiadats.addRow(['Qiadat', 'Registered Saff profiles', 'Unique participants', 'Salat recorded', 'Registered-profile participation %', 'Rank']);
  for (const row of report.qiadats) {
    qiadats.addRow([
      row.label,
      cell(row.eligible, row.suppressed),
      cell(row.participants, row.suppressed),
      cell(row.credits, row.suppressed),
      row.suppressed || row.rate == null ? 'Suppressed' : row.rate,
      row.suppressed || row.rank == null ? 'Suppressed' : row.rank,
    ]);
  }

  const prayers = book.addWorksheet('Prayer Breakdown');
  prayers.addRow(['Prayer', 'Salat recorded', 'Unique participants']);
  for (const row of report.prayers) {
    prayers.addRow([row.prayer, cell(row.credits, row.suppressed), cell(row.participants, row.suppressed)]);
  }

  const daily = book.addWorksheet('Daily Attendance');
  daily.addRow(['Date', 'Salat recorded', 'Unique participants']);
  for (const row of report.trend) {
    daily.addRow([row.date, cell(row.credits, row.suppressed), cell(row.participants, row.suppressed)]);
  }

  const info = book.addWorksheet('Report Information');
  info.addRows([
    ['Attendance verification', 'Self-reported'],
    ['Personal data', 'This workbook contains Qiadat aggregates only. It has no names, AIMS IDs, or individual histories.'],
    ['Suppression', 'A Qiadat figure is withheld when it is too small, empty, or complete, using the published privacy rules.'],
    ['Generated for', `${report.period} from ${report.start} until ${report.end}`],
  ]);

  const bytes = await book.xlsx.writeBuffer();
  return Buffer.from(bytes);
}
