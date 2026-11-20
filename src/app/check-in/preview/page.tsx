import { notFound } from 'next/navigation';
import { CheckInAnimationPreview } from '@/components/CheckInAnimationPreview';

export default function CheckInPreviewPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return (
    <main>
      <CheckInAnimationPreview />
    </main>
  );
}
