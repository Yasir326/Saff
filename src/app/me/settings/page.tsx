import Link from 'next/link';
import { SettingsForm } from '@/components/SettingsForm';
import { getVerifiedMember } from '@/lib/services/auth';
import { getPreferences } from '@/lib/store/gateway';

export default async function SettingsPage() {
  const member = await getVerifiedMember();
  if (!member) {
    return (
      <main className="saff-card">
        <h1>Settings</h1>
        <p>
          <Link href="/me/enrol">Verify your device</Link> to manage settings.
        </p>
      </main>
    );
  }
  const pref = await getPreferences(member.memberId);
  return (
    <main className="saff-card">
      <h1 style={{ marginTop: 0 }}>Settings</h1>
      <SettingsForm celebrationsEnabled={pref.celebrationsEnabled} />
    </main>
  );
}
