import { redirect } from 'next/navigation';
import { requireOwner } from '@/lib/admin/auth';

export async function AdminOwnerGate({ children }: { children: React.ReactNode }) {
  try {
    await requireOwner();
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode === 403) {
      redirect('/admin/forbidden');
    }
    throw error;
  }
  return <>{children}</>;
}
