import { describe, expect, it } from "vitest";
import {
  computeDeterministicBaselineScore,
  computeInfoCompletenessPoints,
  evaluateAndClampScore,
} from "../src/lib/ai/scoring";
import { scoreToClassification, scoreToTier } from "../src/lib/crypto";

describe("Strict 25/25/20/20/10 evidence-based lead scoring", () => {
  it("clamps components to exact weight caps and requires verified evidence for 80+", () => {
    const res = evaluateAndClampScore({
      raw: {
        service_fit_score: 30, // clamped to 25
        verified_problems_score: 22,
        growth_potential_score: 25, // clamped to 20
        service_need_score: 16,
        info_completeness_score: 8,
      },
      explanation: "Strong verified technical problems and fit.",
      hasVerifiedEvidence: true,
      confidenceLevel: "high",
    });

    expect(res.service_fit_score).toBe(25);
    expect(res.growth_potential_score).toBe(20);
    expect(res.total_score).toBe(25 + 22 + 20 + 16 + 8); // 91
    expect(res.classification).toBe("Excellent");
    expect(res.score_tier).toBe("excellent");
    expect(res.verification_status).toBe("verified");
  });

  it("never qualifies leads with insufficient evidence (caps strictly below 80 and marks unverified)", () => {
    const unverified = evaluateAndClampScore({
      raw: {
        service_fit_score: 25,
        verified_problems_score: 25,
        growth_potential_score: 20,
        service_need_score: 20,
        info_completeness_score: 10,
      },
      explanation: "Website unreachable.",
      hasVerifiedEvidence: false,
      confidenceLevel: "high",
      insufficientReason: "Website could not be loaded.",
    });

    expect(unverified.total_score).toBeLessThan(80);
    expect(unverified.verification_status).toBe("unverified");
    expect(unverified.confidence_level).toBe("low");
    expect(unverified.rejection_reason).toContain("Website could not be loaded");
  });

  it("maps exact strict classification boundaries (90, 80, 60, 0)", () => {
    expect(scoreToClassification(90)).toBe("Excellent");
    expect(scoreToClassification(89)).toBe("High quality");
    expect(scoreToClassification(80)).toBe("High quality");
    expect(scoreToClassification(79)).toBe("Potential");
    expect(scoreToClassification(60)).toBe("Potential");
    expect(scoreToClassification(59)).toBe("Unqualified");
    expect(scoreToClassification(20)).toBe("Unqualified");

    expect(scoreToTier(92)).toBe("excellent");
    expect(scoreToTier(83)).toBe("high_quality");
    expect(scoreToTier(70)).toBe("potential");
    expect(scoreToTier(45)).toBe("unqualified");
  });

  it("scores public business info completeness from observed website and contact signals", () => {
    expect(
      computeInfoCompletenessPoints({
        websiteFetched: true,
        description: "Multi-office commercial legal & accounting practice operating across Texas.",
        publicEmail: "hello@acme.com",
        contactPage: "https://acme.com/contact",
        publicPhone: "+1-512-555-0199",
        hasContactForm: true,
      })
    ).toBe(10);

    expect(
      computeInfoCompletenessPoints({
        websiteFetched: false,
        description: "",
        publicEmail: null,
        contactPage: null,
        publicPhone: null,
        hasContactForm: false,
      })
    ).toBe(0);
  });

  it("caps deterministic baseline when website was not fetched", () => {
    const baseline = computeDeterministicBaselineScore({
      industry: "Healthcare",
      description: "Medical clinic",
      publicEmail: "hello@clinic.example",
      publicPhone: null,
      contactPage: null,
      signals: {
        fetched: false,
        fetch_status: "timeout",
      },
    });

    expect(baseline.verification_status).toBe("unverified");
    expect(baseline.total_score).toBeLessThan(80);
  });
});
