import { describe, expect, it } from "vitest";
import { maskEmail, normalizeEmail, parseSesMessage, toListmonkBounces } from "../src/ses-events.js";
import { complaint, delivery, permanentBounce, transientBounce } from "./fixtures.js";

describe("toListmonkBounces", () => {
  it("maps a permanent bounce to a hard bounce with the campaign UUID", () => {
    const [bounce, ...rest] = toListmonkBounces(parseSesMessage(JSON.stringify(permanentBounce)));
    expect(rest).toHaveLength(0);
    expect(bounce).toEqual({
      source: "ses",
      email: "bounce@simulator.amazonses.com",
      type: "hard",
      campaign_uuid: "9f3a1c2e-5b6d-4e7f-8a9b-0c1d2e3f4a5b",
      meta: {
        sesMessageId: "0102018c-message-1",
        bounceType: "Permanent",
        bounceSubType: "General",
        diagnosticCode: "smtp; 550 5.1.1 user unknown",
      },
    });
  });

  it("maps a transient bounce to a soft bounce without a campaign", () => {
    const [bounce] = toListmonkBounces(transientBounce as never);
    expect(bounce?.type).toBe("soft");
    expect(bounce).not.toHaveProperty("campaign_uuid");
  });

  it("treats an undetermined bounce as soft", () => {
    const event = { ...transientBounce, bounce: { ...transientBounce.bounce, bounceType: "Undetermined" } };
    expect(toListmonkBounces(event as never)[0]?.type).toBe("soft");
  });

  it("maps complaints from identity notifications (notificationType)", () => {
    const bounces = toListmonkBounces(complaint as never);
    expect(bounces).toEqual([
      expect.objectContaining({ email: "complaint@example.net", type: "complaint" }),
    ]);
  });

  it("returns one bounce per recipient", () => {
    const event = {
      ...permanentBounce,
      bounce: {
        ...permanentBounce.bounce,
        bouncedRecipients: [{ emailAddress: "a@example.com" }, { emailAddress: "b@example.com" }],
      },
    };
    expect(toListmonkBounces(event as never).map((b) => b.email)).toEqual(["a@example.com", "b@example.com"]);
  });

  it("ignores deliveries and other event types", () => {
    expect(toListmonkBounces(delivery as never)).toEqual([]);
  });

  it("matches the campaign header case-insensitively", () => {
    const event = { ...transientBounce, mail: { headers: [{ name: "x-listmonk-campaign", value: "abc" }] } };
    expect(toListmonkBounces(event as never)[0]?.campaign_uuid).toBe("abc");
  });
});

describe("parseSesMessage", () => {
  it("rejects non-object payloads", () => {
    expect(() => parseSesMessage("[]")).toThrow();
    expect(() => parseSesMessage("null")).toThrow();
    expect(() => parseSesMessage("not json")).toThrow();
  });
});

describe("helpers", () => {
  it("normalizes display-name addresses", () => {
    expect(normalizeEmail(' "Reader" <reader@example.com> ')).toBe("reader@example.com");
    expect(normalizeEmail(" plain@example.com ")).toBe("plain@example.com");
  });

  it("masks addresses for logs", () => {
    expect(maskEmail("reader@example.com")).toBe("r***@example.com");
    expect(maskEmail("broken")).toBe("***");
  });
});
