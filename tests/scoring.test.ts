import { describe, expect, it } from "vitest";
import {
  clampScoreComponents,
  computeContactAvailabilityPoints,
  computeDeterministicBaselineScore,
} from "../src/lib/ai/scoring";
import { scoreToClassification, scoreToTier } from "../src/lib/crypto";

describe("5-factor lead scoring & classification", () => {
  it("clamps component scores to exact weight limits and sums accurately", () => {
    const res = clampScoreComponents(
      {
        industry_relevance_score: 30, // max 25
        technology_opportunity_score: 22,
        software_requirement_score: 25, // max 20
        growth_signals_score: 14,
        contact_availability_score: 12,
      },
      "Test breakdown"
    );

    expect(res.industry_relevance_score).toBe(25);
    expect(res.software_requirement_score).toBe(20);
    expect(res.total_score).toBe(25 + 22 + 20 + 14 + 12);
    expect(res.classification).toBe("High priority");
    expect(res.score_tier).toBe("high_priority");
  });

  it("maps exact score classification boundaries (80, 65, 40, 0)", () => {
    expect(scoreToClassification(80)).toBe("High priority");
    expect(scoreToClassification(79)).toBe("Qualified");
    expect(scoreToClassification(65)).toBe("Qualified");
    expect(scoreToClassification(64)).toBe("Potential");
    expect(scoreToClassification(40)).toBe("Potential");
    expect(scoreToClassification(39)).toBe("Low priority");

    expect(scoreToTier(85)).toBe("high_priority");
    expect(scoreToTier(70)).toBe("qualified");
    expect(scoreToTier(45)).toBe("potential");
    expect(scoreToTier(10)).toBe("low_priority");
  });

  it("scores contact availability solely from observed contact channels", () => {
    expect(
      computeContactAvailabilityPoints({
        publicEmail: "hello@acme.com",
        contactPage: "https://acme.com/contact",
        publicPhone: "+1-512-555-0199",
        hasContactForm: true,
      })
    ).toBe(15);

    expect(
      computeContactAvailabilityPoints({
        publicEmail: null,
        contactPage: null,
        publicPhone: null,
        hasContactForm: false,
      })
    ).toBe(0);
  });

  it("produces deterministic baseline scores with explicit heuristic explanation", () => {
    const baseline = computeDeterministicBaselineScore({
      industry: "Healthcare",
      description: "Multi-clinic healthcare practice providing outpatient dental and medical services.",
      publicEmail: "appointments@clinic.example",
      publicPhone: "+44 20 7946 0958",
      contactPage: "https://clinic.example/contact",
      signals: {
        fetched: true,
        fetch_status: "ok",
        https: false,
        has_viewport_meta: false,
        has_contact_form: false,
        has_booking_or_portal_signal: false,
        detected_cms_or_stack: ["WordPress", "jQuery"],
      },
    });

    expect(baseline.total_score).toBeGreaterThanOrEqual(65);
    expect(baseline.explanation).toContain("Deterministic baseline");
  });
});
