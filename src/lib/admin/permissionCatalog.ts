export const ADMIN_PERMISSION_DEFINITIONS = [
  { key: 'dashboard.view', label: 'Dashboard overview', description: 'View platform summary and key operational metrics.', group: 'Dashboard', ownerOnly: false },
  { key: 'users.view', label: 'View users', description: 'Search and inspect registered user profiles.', group: 'Users', ownerOnly: false },
  { key: 'users.manage', label: 'Edit user profiles', description: 'Update permitted profile and account fields.', group: 'Users', ownerOnly: false },
  { key: 'users.status.manage', label: 'Suspend or restore users', description: 'Change user account status.', group: 'Users', ownerOnly: false },
  { key: 'users.entitlements.manage', label: 'Manage user plans', description: 'Grant or revoke ad-free entitlements.', group: 'Users', ownerOnly: false },
  { key: 'payments.view', label: 'View payments', description: 'View payment orders and transaction records.', group: 'Payments', ownerOnly: false },
  { key: 'payments.review', label: 'Review payments', description: 'Approve or reject pending payment reviews.', group: 'Payments', ownerOnly: false },
  { key: 'payments.export', label: 'Export payment records', description: 'Download permitted payment reports.', group: 'Payments', ownerOnly: false },
  { key: 'coupons.view', label: 'View coupons', description: 'View coupon configuration and redemption data.', group: 'Coupons', ownerOnly: false },
  { key: 'coupons.manage', label: 'Create and edit coupons', description: 'Create, update, and delete coupon campaigns.', group: 'Coupons', ownerOnly: false },
  { key: 'tools.view', label: 'View tool access', description: 'Inspect tool availability and access policies.', group: 'Tools', ownerOnly: false },
  { key: 'tools.manage', label: 'Manage tool access', description: 'Change published tool access settings.', group: 'Tools', ownerOnly: false },
  { key: 'analytics.view', label: 'View analytics', description: 'View traffic and platform analytics.', group: 'Analytics', ownerOnly: false },
  { key: 'support.view', label: 'View support tickets', description: 'Read customer support tickets.', group: 'Support', ownerOnly: false },
  { key: 'support.reply', label: 'Reply to support tickets', description: 'Send replies to customers.', group: 'Support', ownerOnly: false },
  { key: 'support.manage', label: 'Manage support tickets', description: 'Update ticket status, priority, and assignment.', group: 'Support', ownerOnly: false },
  { key: 'monitoring.view', label: 'View monitoring', description: 'Inspect errors, heartbeats, and system health.', group: 'Monitoring', ownerOnly: false },
  { key: 'monitoring.manage', label: 'Manage monitoring', description: 'Resolve and maintain permitted monitoring records.', group: 'Monitoring', ownerOnly: false },
  { key: 'audit.view', label: 'View audit log', description: 'Read administrator action history.', group: 'Audit', ownerOnly: false },
  { key: 'plans.view', label: 'View plan configuration', description: 'Read published plans and plan settings.', group: 'Plans', ownerOnly: false },
  { key: 'users.password.reset', label: 'Reset customer passwords', description: 'Issue password recovery for customer accounts.', group: 'Owner controls', ownerOnly: true },
  { key: 'security.ip.manage', label: 'Manage administrator IP policy', description: 'Configure allowlists, deny rules, and enforcement.', group: 'Owner controls', ownerOnly: true },
  { key: 'security.accounts.manage', label: 'Manage security lockouts', description: 'Manage administrator security lockouts.', group: 'Owner controls', ownerOnly: true },
  { key: 'settings.environment.view', label: 'Inspect runtime environment', description: 'View server environment configuration status.', group: 'Owner controls', ownerOnly: true },
  { key: 'account.security.manage', label: 'Change Owner security credentials', description: 'Change the Owner account security credentials.', group: 'Owner controls', ownerOnly: true },
  { key: 'account.retention.manage', label: 'Run account retention operations', description: 'Run sensitive account deletion reconciliation.', group: 'Owner controls', ownerOnly: true },
  { key: 'support.team.manage', label: 'Manage support agents', description: 'Manage internal support-agent access.', group: 'Owner controls', ownerOnly: true },
  { key: 'support.telegram.manage', label: 'Manage Telegram administration', description: 'Manage Telegram enrollment and owner routing.', group: 'Owner controls', ownerOnly: true },
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSION_DEFINITIONS)[number]['key'];

export const GRANTABLE_ADMIN_PERMISSIONS = ADMIN_PERMISSION_DEFINITIONS
  .filter((permission) => !permission.ownerOnly);

const GRANTABLE_PERMISSION_KEYS = new Set<string>(
  GRANTABLE_ADMIN_PERMISSIONS.map((permission) => permission.key)
);

export function normalizeAdminPermissions(value: unknown): AdminPermission[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(
    value.filter((permission): permission is AdminPermission =>
      typeof permission === 'string' && GRANTABLE_PERMISSION_KEYS.has(permission)
    )
  ));
}

export function hasAdminPermission(
  role: string,
  permissions: unknown,
  required: AdminPermission,
): boolean {
  if (role === 'owner') return true;
  if (role !== 'sub_admin') return false;
  return normalizeAdminPermissions(permissions).includes(required);
}
