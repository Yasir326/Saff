import Link from 'next/link';
import { AdminRosterClient } from '@/components/AdminRosterClient';
import { getStaffSession } from '@/lib/services/auth';
import { lastSuccessfulRosterSync } from '@/lib/services/roster-sync';

export default async function AdminRosterPage() {
  const staff = await getStaffSession();
  if (!staff) {
    return (
      <main className="saff-card">
        <p>
          <Link href="/admin">Sign in</Link> required.
        </p>
      </main>
    );
  }
  const last = await lastSuccessfulRosterSync();
  return (
    <main>
      <h1 className="saff-brand" style={{ fontSize: '1.8rem' }}>
        Roster sync
      </h1>
      <AdminRosterClient
        last={
          last
            ? {
                id: last.id,
                status: last.status,
                startedAt: last.startedAt,
                finishedAt: last.finishedAt,
                rowCount: last.rowCount,
                added: last.added,
                transferred: last.transferred,
                deactivated: last.deactivated,
                errorCount: last.errorCount,
                errors: last.errors,
              }
            : null
        }
      />
    </main>
  );
}
