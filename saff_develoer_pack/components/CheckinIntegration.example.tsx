'use client';
import { useState, type FormEvent } from 'react';
import { BadgeUnlockQueue } from './BadgeUnlockModal';
import { badgeCatalog, type BadgeDefinition, type BadgeKey } from './badgeCatalog';

type Progress = { year: number; fajr: number; isha: number; week: number; month: number; badgeCount: number };
type CheckinResponse =
 | { verified: false; status: 'verification_required' | 'submitted' }
 | { verified: true; status: 'checked_in' | 'already_recorded' | 'voided_contact_organiser'; progress?: Progress; newBadges: BadgeKey[]; celebrationsEnabled: boolean };

// Integration example: server must validate ownership, QR/presence and data before returning.
export function CheckinAction({ sessionId, presenceToken, sessionLabel }: { sessionId: string; presenceToken: string; sessionLabel: string }) {
 const [aimsId, setAimsId] = useState('');
 const [busy, setBusy] = useState(false);
 const [message, setMessage] = useState('');
 const [progress, setProgress] = useState<Progress | null>(null);
 const [unlocked, setUnlocked] = useState<BadgeDefinition[]>([]);
 async function checkIn(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  if (busy) return;
  setBusy(true); setProgress(null); setUnlocked([]); setMessage('');
  try {
   const response = await fetch('/api/check-in', { method:'POST', credentials:'same-origin', cache:'no-store',
    headers:{'Content-Type':'application/json'}, body: JSON.stringify({ aimsId: aimsId.trim(), sessionId, presenceToken }) });
   if (!response.ok) throw new Error('Unable to check in. Please speak with an organiser.');
   const data = (await response.json()) as CheckinResponse;
   if (!data.verified) {
    setMessage(data.status==='verification_required' ? 'Please verify your device with an organiser.' : 'Submission received. Verify your device to see personal progress.');
    return;
   }
   setProgress(data.progress ?? null);
   if (data.status==='already_recorded') { setMessage('Already checked in for this session.'); return; }
   if (data.status==='voided_contact_organiser') { setMessage('Please speak with the organiser about your check-in.'); return; }
   setMessage('Check-in successful.');
   if (data.status==='checked_in' && data.celebrationsEnabled) {
    setUnlocked([...new Set(data.newBadges)].filter(k=>Object.hasOwn(badgeCatalog,k)).map(k=>badgeCatalog[k]));
   }
  } catch { setMessage('Unable to check in. Please try again or speak with an organiser.'); }
  finally { setBusy(false); setAimsId(''); }
 }
 return <section>
  <h1>{sessionLabel}</h1>
  <form onSubmit={checkIn}>
   <label htmlFor="aims">AIMS ID</label>
   <input id="aims" name="aims" value={aimsId} onChange={e=>{setAimsId(e.target.value);setProgress(null);}} inputMode="numeric" autoComplete="off" type="text" pattern="[0-9]{1,32}" maxLength={32} required disabled={busy}/>
   <button type="submit" disabled={busy}>{busy?'Checking in…':'Check in'}</button>
  </form>
  <p role="status" aria-live="polite">{message}</p>
  {progress && <div aria-label="Your private attendance summary">
   <h2>{progress.year} congregational prayers this Khuddam year</h2>
   <p>Fajr: {progress.fajr} · Isha: {progress.isha}</p><p>This week: {progress.week} · This month: {progress.month}</p><p>{progress.badgeCount} badges earned</p>
   <button type="button" onClick={()=>setProgress(null)}>Hide personal progress</button>
  </div>}
  {unlocked.length>0 && <BadgeUnlockQueue key={unlocked.map(x=>x.key).join(':')} badges={unlocked} onComplete={()=>setUnlocked([])}/>}
 </section>;
}
