import assert from "node:assert/strict";
import test from "node:test";
import {
  firstRecognitionYearOf,
  isGrosslyImplausiblePublicationYear,
  isPlausibleEnrichedPublicationYear,
  predatesFirstRecognition,
} from "./publication-year";

test("firstRecognitionYearOf returns the earliest prize year", () => {
  assert.equal(firstRecognitionYearOf([2017, 2016, 2018]), 2016);
  assert.equal(firstRecognitionYearOf([]), undefined);
});

test("enrichment rejects years from an earlier volume or a polluted work record", () => {
  // Master of the Senate (2002) matched to an earlier Caro volume dated 1983.
  assert.equal(isPlausibleEnrichedPublicationYear(1983, 2002, 2026), false);
  // The Underground Railroad (2016 prizes) matched to an Open Library work whose first year read 2000.
  assert.equal(isPlausibleEnrichedPublicationYear(2000, 2016, 2026), false);
  assert.equal(predatesFirstRecognition(2006, 2014), true);
});

test("enrichment accepts years near the first prize appearance", () => {
  assert.equal(isPlausibleEnrichedPublicationYear(2016, 2016, 2026), true);
  assert.equal(isPlausibleEnrichedPublicationYear(2015, 2017, 2026), true);
  assert.equal(isPlausibleEnrichedPublicationYear(2011, 2016, 2026), true);
  assert.equal(isPlausibleEnrichedPublicationYear(2019, 2016, 2026), true);
  assert.equal(isPlausibleEnrichedPublicationYear(2020, 2016, 2026), false);
  assert.equal(isPlausibleEnrichedPublicationYear(1990, undefined, 2026), true);
  assert.equal(isPlausibleEnrichedPublicationYear(2030, undefined, 2026), false);
});

test("the build drops only grossly implausible uncurated years", () => {
  assert.equal(isGrosslyImplausiblePublicationYear(1983, 2002), false);
  assert.equal(isGrosslyImplausiblePublicationYear(1960, 2002), true);
  assert.equal(isGrosslyImplausiblePublicationYear(2006, 2002), true);
});
