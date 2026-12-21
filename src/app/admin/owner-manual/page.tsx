import type { Metadata } from 'next';
import { AdminOwnerGate } from '@/components/admin/AdminOwnerGate';
import { OwnerOperationsManual } from '@/components/admin/OwnerOperationsManual';
import {
  OWNER_ERROR_GUIDES,
  OWNER_MANUAL_REVISION,
  OWNER_OPERATIONS_SECTIONS,
  buildOwnerToolDiagnostics,
} from '@/lib/admin/ownerOperationsManual';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = {
  title: 'Owner Operations & Recovery Manual | DocuNexa Admin',
  description: 'Private Owner-only incident response and troubleshooting reference.',
  robots: { index: false, follow: false, noarchive: true },
};

export default function OwnerOperationsManualPage() {
  const tools = buildOwnerToolDiagnostics();
  return (
    <AdminOwnerGate>
      <OwnerOperationsManual
        sections={OWNER_OPERATIONS_SECTIONS}
        errors={OWNER_ERROR_GUIDES}
        tools={tools}
        revision={OWNER_MANUAL_REVISION}
      />
    </AdminOwnerGate>
  );
}
