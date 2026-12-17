import { redirect } from 'next/navigation';
import { requireAdminPermission } from '@/lib/admin/auth';
import type { AdminPermission } from '@/lib/admin/permissionCatalog';

export async function AdminPermissionGate({
  permission,
  children,
}: {
  permission: AdminPermission;
  children: React.ReactNode;
}) {
  try {
    await requireAdminPermission(permission);
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode === 403) {
      redirect('/admin/forbidden');
    }
    throw error;
  }
  return <>{children}</>;
}
