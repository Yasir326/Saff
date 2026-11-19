import 'server-only';
import { google } from 'googleapis';

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing configuration: ${name}`);
  return value;
}

export async function getMembers(): Promise<unknown[][]> {
  const spreadsheetId = requiredEnv('GOOGLE_SPREADSHEET_ID');
  const clientEmail = requiredEnv('GOOGLE_CLIENT_EMAIL');
  const privateKey = requiredEnv('GOOGLE_PRIVATE_KEY').replace(/\\n/g, '\n');
  const configuredRange = process.env.GOOGLE_SHEET_RANGE ?? 'members!A1:C';

  if (configuredRange !== 'members!A1:C' && configuredRange !== 'members') {
    throw new Error('Unexpected membership sheet range');
  }

  const auth = new google.auth.GoogleAuth({
    credentials: {
      client_email: clientEmail,
      private_key: privateKey,
    },
    scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'],
  });
  const sheets = google.sheets({ version: 'v4', auth });

  try {
    const response = await sheets.spreadsheets.values.get(
      {
        spreadsheetId,
        range: "'members'",
        valueRenderOption: 'UNFORMATTED_VALUE',
        majorDimension: 'ROWS',
      },
      { timeout: 15_000 },
    );
    const rows: unknown[][] = response.data.values ?? [];
    if (rows.length < 2 || !rows.every(Array.isArray)) {
      throw new Error('Empty or invalid membership sheet');
    }
    if (
      rows.some((row) =>
        row.slice(3).some((value) => value !== '' && value !== null && value !== undefined),
      )
    ) {
      throw new Error('Unexpected membership sheet columns');
    }
    return rows.map((row) => row.slice(0, 3));
  } catch (error) {
    if (error instanceof Error && error.message === 'Unexpected membership sheet columns') throw error;
    if (error instanceof Error && error.message === 'Empty or invalid membership sheet') throw error;
    if (error instanceof Error && error.message.startsWith('Missing configuration')) throw error;
    if (error instanceof Error && error.message === 'Unexpected membership sheet range') throw error;
    throw new Error('Unable to read membership spreadsheet');
  }
}
