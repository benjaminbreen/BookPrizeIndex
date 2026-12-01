import assert from "node:assert/strict";
import test from "node:test";
import { isbn10ToIsbn13, isValidIsbn10, isValidIsbn13 } from "./isbn";

test("converts ISBN-10 to ISBN-13", () => {
  assert.equal(isbn10ToIsbn13("0-394-52087-4"), "9780394520872");
  // Check digit X.
  assert.equal(isbn10ToIsbn13("080442957X"), "9780804429573");
});

test("rejects malformed or wrong-checksum ISBN-10s", () => {
  assert.equal(isbn10ToIsbn13("0394520875"), undefined);
  assert.equal(isbn10ToIsbn13("12345"), undefined);
  assert.equal(isValidIsbn10("039452087X"), false);
});

test("validates ISBN-13 check digits", () => {
  assert.equal(isValidIsbn13("9780394520872"), true);
  assert.equal(isValidIsbn13("9780394520873"), false);
});
