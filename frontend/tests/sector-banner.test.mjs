// Sopralluogo: the "DVR simili nel tuo settore" banner stays closed for a
// company once the assessor has dismissed it.
//
//   node --experimental-strip-types --test tests/sector-banner.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  sectorBannerDismissed,
  sectorBannerKey,
} from "../src/components/survey/sector-banner.ts";

const storageWith = (entries = {}) => ({
  getItem: (key) => (key in entries ? entries[key] : null),
});

test("the choice is kept per company", () => {
  assert.equal(sectorBannerKey("az-1"), "n2o:sector-banner-dismissed:az-1");
});

test("dismissed only for the company it was dismissed for", () => {
  const storage = storageWith({ "n2o:sector-banner-dismissed:az-1": "1" });
  assert.equal(sectorBannerDismissed(storage, "az-1"), true);
  assert.equal(sectorBannerDismissed(storage, "az-2"), false);
});

test("anything but the saved mark means it was not dismissed", () => {
  assert.equal(sectorBannerDismissed(storageWith(), "az-1"), false);
  assert.equal(
    sectorBannerDismissed(storageWith({ "n2o:sector-banner-dismissed:az-1": "0" }), "az-1"),
    false,
  );
});

test("no storage, or one that refuses to be read: the banner shows", () => {
  assert.equal(sectorBannerDismissed(null, "az-1"), false);
  assert.equal(
    sectorBannerDismissed(
      {
        getItem() {
          throw new Error("SecurityError");
        },
      },
      "az-1",
    ),
    false,
  );
});
