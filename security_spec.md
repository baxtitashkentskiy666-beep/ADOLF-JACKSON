# MyBazar Firestore Security Specification

## 1. Data Invariants
- Owner identity is strictly `request.auth.token.email.lower() == 'artemmakima@gmail.com'` with `request.auth.token.email_verified == true`.
- Only the Owner can create or delete documents in `/admins/{adminId}`.
- Every user-submitted listing in `/products/{productId}` MUST start with `is_active == false`, `sellerUid == request.auth.uid`, `createdAt == request.time`, and an atomic sibling `/products/{productId}/private/contact` document verified via `existsAfter()`.
- Public visitors can ONLY read `/products/{productId}` documents where `is_active == true`.
- Seller phone numbers (`seller_phone`) live exclusively in `/products/{productId}/private/contact` and are readable ONLY by Admins/Owner or the listing creator.
- Non-admin users cannot approve listings (`is_active: true`), unpublish/restore listings (`status: 'unpublished'` / `'active'`), edit or extend admin-unpublished listings, or mutate other users' listings or orders.
- Only verified admins can unpublish a listing (requiring `is_active == false`, `status == 'unpublished'`, and a non-empty `unpublishReason`) or restore it (`is_active == true`, `status == 'active'`).
- User favorites live in `/users/{userId}/favorites/{productId}` and are strictly readable/writable only by `request.auth.uid == userId`, validating that the target product document exists.
- Product thumbnails live in `thumb` on `/products/{productId}` (<= 150 KB), and full-resolution photos live in `/products/{productId}/photos/{photoId}` (<= 850 KB), inheriting parent product visibility (`active & !unpublished`, seller, or admin) and writable only by the listing seller (when not unpublished) or admin.

## 2. Dirty Dozen Attack Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated write to `/products/fake-1`
2. Non-admin creating `/products/fake-2` with `is_active: true`
3. Non-admin updating `/products/pending-1` to `is_active: true`
4. Non-admin listing `/products` without `is_active == true` constraint
5. Unauthenticated or non-admin/non-owner read of `/products/pending-1/private/contact` (`seller_phone` leak)
6. Non-owner attempting to add themselves to `/admins/evil_gmail_com`
7. Non-verified email spoofing `artemmakima@gmail.com` (`email_verified: false`)
8. Creating `/products/p1` with an extra shadow field (`isFeatured: true`)
9. Creating `/products/p2` with oversized ID (> 128 chars or invalid characters)
10. Creating `/products/p3` without atomic `/products/p3/private/contact` document
11. User reading another user's `/orders/{orderId}`
12. User mutating `uid` or `createdAt` on `/users/{userId}` update
13. Seller trying to restore or edit/extend their own admin-unpublished `/products/unpub-1`
14. Non-admin trying to unpublish a listing (`status: 'unpublished'`) or approve without admin role
15. Buyer trying to decrement stock on an unpublished listing during checkout
16. Non-admin/non-owner reading or writing `/products/pending-1/photos/photo-0`
