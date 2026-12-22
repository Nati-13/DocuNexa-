'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutDashboard, Users, Globe, CreditCard, Layers, Tag, ScrollText, ShieldAlert, Settings, LifeBuoy, Wrench, Activity, UserCog, BookOpen } from 'lucide-react';
import type { AdminPermission } from '@/lib/admin/permissionCatalog';

const NAV_ITEMS: Array<{ href: string; label: string; icon: React.ComponentType<{ size?: number; className?: string }>; exact?: boolean; permission?: AdminPermission; ownerOnly?: boolean }> = [
  { href: '/admin', label: 'Dashboard', icon: LayoutDashboard, exact: true, permission: 'dashboard.view' },
  { href: '/admin/users', label: 'Users', icon: Users, permission: 'users.view' },
  { href: '/admin/tools', label: 'Tool Access', icon: Wrench, permission: 'tools.view' },
  { href: '/admin/analytics', label: 'Analytics', icon: Globe, permission: 'analytics.view' },
  { href: '/admin/payments', label: 'Payments', icon: CreditCard, permission: 'payments.view' },
  { href: '/admin/plans', label: 'Plans', icon: Layers, permission: 'plans.view' },
  { href: '/admin/coupons', label: 'Coupons', icon: Tag, permission: 'coupons.view' },
  { href: '/admin/support', label: 'Support', icon: LifeBuoy, permission: 'support.view' },
  { href: '/admin/audit', label: 'Audit Log', icon: ScrollText, permission: 'audit.view' },
  { href: '/admin/security', label: 'Security & MFA', icon: ShieldAlert, permission: 'security.ip.manage', ownerOnly: true },
  { href: '/admin/monitoring', label: 'Errors & Health', icon: Activity, permission: 'monitoring.view' },
  { href: '/admin/settings', label: 'Settings', icon: Settings, permission: 'settings.environment.view', ownerOnly: true },
  { href: '/admin/sub-admins', label: 'Sub-admins', icon: UserCog, ownerOnly: true },
  { href: '/admin/owner-manual', label: 'Owner Manual', icon: BookOpen, ownerOnly: true },
];

export const AdminNav: React.FC<{ role: 'owner' | 'sub_admin'; permissions: AdminPermission[] }> = ({ role, permissions }) => {
  const pathname = usePathname();

  return (
    <nav className="flex items-center gap-1 sm:gap-2 overflow-x-auto py-2 -mx-2 px-2 scrollbar-none">
      {NAV_ITEMS.filter((item) => role === 'owner' || (!item.ownerOnly && (!item.permission || permissions.includes(item.permission)))).map((item) => {
        const Icon = item.icon;
        const isActive = item.exact
          ? pathname === item.href
          : pathname === item.href || pathname.startsWith(`${item.href}/`);

        return (
          <Link
            key={item.href}
            href={item.href}
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-transparent text-xs font-semibold whitespace-nowrap transition-all duration-200 ${
              isActive
                ? 'bg-brand-500/10 text-brand font-bold border border-white/40 dark:border-white/10 shadow-md shadow-brand/5 backdrop-blur-xl'
                : 'text-muted hover:text-slate-900 dark:hover:text-white hover:bg-white/40 dark:hover:bg-white/5 hover:border-white/20'
            }`}
          >
            <Icon size={14} className={isActive ? 'text-brand' : 'text-muted'} />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
};
