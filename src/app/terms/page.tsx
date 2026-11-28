import { permanentRedirect } from 'next/navigation';
export { metadata } from '../terms-of-service/page';

/**
 * Permanent redirect from legacy /terms route to canonical /terms-of-service.
 * Ensures consistent canonical SEO indexing and unified legal disclosures.
 */
export default function TermsRedirectPage() {
  permanentRedirect('/terms-of-service');
}
