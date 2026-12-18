import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const rulesSource = readFileSync('firestore.rules', 'utf8');

describe('Firestore Security Rules Structural Audit', () => {
  it('enforces global default-deny catch-all and rules_version 2', () => {
    assert.match(rulesSource, /rules_version\s*=\s*'2';/);
    assert.match(rulesSource, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
  });

  it('requires email verification and isolates PII private subcollection', () => {
    assert.match(rulesSource, /request\.auth\.token\.email_verified == true/);
    assert.match(rulesSource, /match \/private\/\{docId\}/);
  });

  it('guards every collection with validation helpers and strict timestamps', () => {
    const helpers = [
      'isValidRestaurantSettings',
      'isValidBranch',
      'isValidMenuCategory',
      'isValidMenuItem',
      'isValidPromotion',
      'isValidDiningTable',
      'isValidUserProfile',
      'isValidUserPrivateInfo',
      'isValidStaffMember',
      'isValidAdminGrant',
      'isValidOrder',
      'isValidPaymentRecord',
      'isValidInventoryItem',
      'isValidSupplier',
      'isValidPurchaseOrder',
      'isValidExpense',
      'isValidNotification',
    ];
    for (const helper of helpers) {
      assert.ok(rulesSource.includes(helper), `Missing validation helper ${helper}`);
    }
    assert.ok(rulesSource.includes('request.time'), 'Must validate server request.time');
  });
});
