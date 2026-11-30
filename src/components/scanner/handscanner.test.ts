import { describe, expect, it } from "vitest";
import { istMengeEingabe, vomScanner } from "./handscanner";

describe("vomScanner", () => {
  it("Scanner tippt in wenigen ms je Zeichen", () => {
    expect(vomScanner([0, 8, 15, 24, 31, 40, 48])).toBe(true);
  });
  it("Mensch tippt langsamer oder macht Pausen", () => {
    expect(vomScanner([0, 120, 260, 390, 500])).toBe(false);
    expect(vomScanner([0, 10, 20, 200, 210])).toBe(false);
  });
  it("zu kurz für einen Code", () => {
    expect(vomScanner([0, 5, 10])).toBe(false);
  });
});

describe("istMengeEingabe", () => {
  it("Mengen", () => {
    for (const s of ["1", "3", "12,5", "0,25", "100", "999999", " 2 ", "1.5"]) expect(istMengeEingabe(s), s).toBe(true);
  });
  it("Codes, die der Scanner ins Mengenfeld tippt", () => {
    for (const s of ["4012345678901", "40123455", "1234567", "https://setec.handwerkapp.at/artikel/x", "ABC-123", "12,5555", ""]) {
      expect(istMengeEingabe(s), s).toBe(false);
    }
  });
});
