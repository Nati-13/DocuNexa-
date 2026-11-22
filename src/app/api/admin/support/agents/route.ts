import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/auth';
import { createAdminSupabaseClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { profile: currentAdmin } = await requireAdmin();
    const admin = createAdminSupabaseClient();

    let staffList: Array<{ id: string; email: string; name: string }> = [];

    try {
      const { data: adminRows } = await admin
        .from('admin_users')
        .select('user_id');

      if (adminRows && adminRows.length > 0) {
        const userIds = adminRows.map((r: any) => r.user_id).filter(Boolean);
        const { data: profiles } = await admin
          .from('profiles')
          .select('id, email')
          .in('id', userIds);

        if (profiles && profiles.length > 0) {
          staffList = profiles.map((p: any) => ({
            id: p.id,
            email: p.email || '',
            name: p.email ? p.email.split('@')[0] : 'Admin Agent',
          }));
        }
      }
    } catch {
      // Fallback
    }

    // Always include current admin if list is empty
    if (staffList.length === 0) {
      staffList = [
        {
          id: currentAdmin.id,
          email: currentAdmin.email || '',
          name: currentAdmin.email ? currentAdmin.email.split('@')[0] : 'Current Admin',
        },
      ];
    }

    return NextResponse.json({
      success: true,
      agents: staffList,
    });
  } catch (err: any) {
    const s = err.statusCode || 500;
    return NextResponse.json(
      { error: err.message || 'Error fetching agents' },
      { status: s }
    );
  }
}
