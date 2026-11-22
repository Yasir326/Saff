import { redirect } from 'next/navigation';
import { genericError, validateOrigin } from '@/lib/http';
import { logoutStaff } from '@/lib/services/auth';

export async function POST(request: Request) {
  if (!validateOrigin(request)) return genericError(403);
  await logoutStaff();
  redirect('/admin');
}
