import { permanentRedirect } from 'next/navigation';
export { metadata } from '../privacy-policy/page';

/**
 * Permanent redirect from legacy /privacy route to canonical /privacy-policy.
 * Ensures consistent canonical SEO indexing and unified legal disclosures.
 */
export default function PrivacyRedirectPage() {
  permanentRedirect('/privacy-policy');
}
