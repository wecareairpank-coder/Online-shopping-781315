# Brand Store Firestore Security Specification

## Data Invariants
1. Products (`/products/{productId}`) and store settings (`/settings/{settingId}`) are publicly readable for storefront visitors, and writable only by verified admins (`wecareairpank@gmail.com`, `saidull8011003074@gmail.com`, or `/admins/{uid}`).
2. Orders (`/orders/{orderId}`) contain customer PII (email, phone, address, and refund bank details). `get` and `list` are strictly restricted to the order owner (`userId == request.auth.uid`) or verified admins.
3. Customers can cancel their own order only while `fulfillmentStatus == 'Confirmed'`, and submit a return request only when `fulfillmentStatus == 'Delivered'`.
4. Reviews (`/products/{productId}/reviews/{reviewId}`) are publicly readable; create/update/delete require verified auth and ownership (or admin).
5. Likes (`/products/{productId}/likes/{userId}`) and Wishlists (`/users/{userId}/wishlist/{productId}`) are private to the owning verified user.
6. Product stats (`/productStats/{productId}`) contain only compact numeric aggregates (`likeCount`, `reviewCount`, `avgRating`).
7. All document IDs must pass `isValidId` (`^[a-zA-Z0-9_\-]+$`, max 128 chars), and all strings/lists/numbers are type- and size-validated.

## Red Team Adversarial Cases
1. Shadow field injection on product create -> rejected by `hasOnly(...)`.
2. Non-admin modifying product price or stock -> rejected by `isAdmin()`.
3. Unverified email spoofing admin address -> rejected by `request.auth.token.email_verified == true`.
4. Authenticated non-owner reading another customer's order PII -> rejected by `existing().userId == request.auth.uid || isAdmin()`.
5. Blanket `list` query on `/orders` by a regular customer -> rejected by `resource.data.userId == request.auth.uid`.
6. Customer cancelling an order after `Packed` -> rejected by `existing().fulfillmentStatus == 'Confirmed'`.
7. Customer modifying `totalInr` or `userId` on order update -> rejected by `incoming().totalInr == existing().totalInr` and `affectedKeys().hasOnly(...)`.
8. Oversized ID poisoning (`>128` chars or special chars) -> rejected by `isValidId()`.
9. Client creating an admin doc in `/admins/{uid}` -> rejected by `allow create: if false`.
10. Review rating outside `1..5` -> rejected by `data.rating >= 1 && data.rating <= 5`.
11. Deleting another user's review or like -> rejected by ownership check.
12. Accessing another user's wishlist -> rejected by `request.auth.uid == userId`.
