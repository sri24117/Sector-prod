import { it, expect } from "vitest";
import {
  PACK_SLOTS,
  canonical,
  realDate,
  briefBlockers,
  manifestBlockers,
} from "./content-packs.js";
it("defines seven distinct compatible slots and stable nested fingerprints", () => {
  expect(PACK_SLOTS).toHaveLength(7);
  expect(new Set(PACK_SLOTS.map((s) => s.key)).size).toBe(7);
  expect(canonical({ b: [1, { z: 2, a: 3 }], a: 4 })).toBe(
    canonical({ a: 4, b: [1, { a: 3, z: 2 }] }),
  );
  expect(canonical([1, 2])).not.toBe(canonical([2, 1]));
});
it("validates real dates and fails closed on incomplete briefs", () => {
  expect(realDate("2024-02-29")).toBe(true);
  expect(realDate("2026-02-29")).toBe(false);
  expect(realDate("2026-13-01")).toBe(false);
  expect(
    briefBlockers(
      {
        objective: "",
        audience: "",
        language: "",
        facts: [],
        brand: null,
        scope: { description: "", outputs: {} },
      },
      "concierge_rendered",
    ),
  ).toHaveLength(5);
});
it("requires every agreed output and reported video/image measurements", () => {
  expect(
    manifestBlockers(
      [],
      [
        { role: "video", count: 1 },
        { role: "caption", count: 1 },
        { role: "transcript", count: 1 },
      ],
    ),
  ).toHaveLength(3);
  expect(
    manifestBlockers(
      [
        {
          role: "video",
          filename: "reel.mp4",
          reportedMimeType: "video/mp4",
          reportedSha256: "a".repeat(64),
          restrictedReference: "Private",
        },
      ],
      [{ role: "video", count: 1 }],
    ),
  ).toHaveLength(1);
});
