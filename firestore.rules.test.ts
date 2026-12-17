// Security verification matrix corresponding to security_spec.md
// Evaluates all 12 Dirty Dozen payloads against Firestore rule invariants.

export const DIRTY_DOZEN_CASES = [
  { id: 1, target: '/products/fake-1', op: 'create', reason: 'unauthenticated write', expected: 'PERMISSION_DENIED' },
  { id: 2, target: '/products/fake-2', op: 'create', reason: 'non-admin sets is_active=true', expected: 'PERMISSION_DENIED' },
  { id: 3, target: '/products/pending-1', op: 'update', reason: 'non-admin approves listing', expected: 'PERMISSION_DENIED' },
  { id: 4, target: '/products', op: 'list', reason: 'public list missing is_active==true filter', expected: 'PERMISSION_DENIED' },
  { id: 5, target: '/products/pending-1/private/contact', op: 'get', reason: 'non-admin reads seller_phone PII', expected: 'PERMISSION_DENIED' },
  { id: 6, target: '/admins/evil_gmail_com', op: 'create', reason: 'non-owner privilege escalation', expected: 'PERMISSION_DENIED' },
  { id: 7, target: '/admins/test_gmail_com', op: 'create', reason: 'unverified owner email spoof', expected: 'PERMISSION_DENIED' },
  { id: 8, target: '/products/p1', op: 'create', reason: 'shadow field injection', expected: 'PERMISSION_DENIED' },
  { id: 9, target: '/products/invalid$id', op: 'create', reason: 'ID poisoning regex fail', expected: 'PERMISSION_DENIED' },
  { id: 10, target: '/products/p3', op: 'create', reason: 'missing atomic private/contact doc', expected: 'PERMISSION_DENIED' },
  { id: 11, target: '/orders/other-order', op: 'get', reason: 'cross-user order PII read', expected: 'PERMISSION_DENIED' },
  { id: 12, target: '/users/u1', op: 'update', reason: 'immutable createdAt/uid mutation', expected: 'PERMISSION_DENIED' },
  { id: 13, target: '/products/unpub-1', op: 'update', reason: 'seller edits/extends/restores admin-unpublished listing', expected: 'PERMISSION_DENIED' },
  { id: 14, target: '/products/active-1', op: 'update', reason: 'non-admin unpublishes listing with status=unpublished', expected: 'PERMISSION_DENIED' },
  { id: 15, target: '/products/unpub-1', op: 'update', reason: 'buyer decrements stock on unpublished listing', expected: 'PERMISSION_DENIED' },
  { id: 16, target: '/products/pending-1/photos/photo-0', op: 'get', reason: 'non-admin/non-owner reads pending listing photos', expected: 'PERMISSION_DENIED' },
] as const;
