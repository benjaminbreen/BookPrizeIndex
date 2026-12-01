/**
 * ISBN helpers. Books published before 2007 usually carry only an ISBN-10, and
 * Open Library often records first editions that way. Every ISBN-10 has exactly
 * one ISBN-13: prefix 978, drop the old check digit, and compute a new one.
 */

function digitsOnly(value: string) {
  return value.replace(/[^0-9X]/gi, "").toUpperCase();
}

export function isValidIsbn10(value: string) {
  const isbn = digitsOnly(value);
  if (!/^\d{9}[\dX]$/.test(isbn)) return false;
  let sum = 0;
  for (let index = 0; index < 10; index++) {
    const digit = isbn[index] === "X" ? 10 : Number(isbn[index]);
    sum += digit * (10 - index);
  }
  return sum % 11 === 0;
}

export function isValidIsbn13(value: string) {
  const isbn = digitsOnly(value);
  if (!/^\d{13}$/.test(isbn)) return false;
  return isbn13CheckDigit(isbn.slice(0, 12)) === isbn[12];
}

function isbn13CheckDigit(first12: string) {
  let sum = 0;
  for (let index = 0; index < 12; index++) sum += Number(first12[index]) * (index % 2 === 0 ? 1 : 3);
  return String((10 - (sum % 10)) % 10);
}

/** The ISBN-13 for a valid ISBN-10, or undefined when the input is not one. */
export function isbn10ToIsbn13(value: string) {
  if (!isValidIsbn10(value)) return undefined;
  const first12 = `978${digitsOnly(value).slice(0, 9)}`;
  return `${first12}${isbn13CheckDigit(first12)}`;
}
