// Turns Amazon SES event notifications (delivered through SNS) into Listmonk bounce records.
//
// Two payload shapes exist:
// - configuration set event publishing uses `eventType` ("Bounce", "Complaint", ...)
// - identity feedback notifications use `notificationType`
// Both carry the same `mail`, `bounce` and `complaint` objects, so both are accepted.

export type BounceType = "hard" | "soft" | "complaint";

export interface ListmonkBounce {
  email: string;
  campaign_uuid?: string;
  source: "ses";
  type: BounceType;
  meta: Record<string, unknown>;
}

interface SesHeader {
  name: string;
  value: string;
}

interface SesMail {
  messageId?: string;
  headers?: SesHeader[];
}

interface SesBounce {
  bounceType: "Permanent" | "Transient" | "Undetermined";
  bounceSubType?: string;
  bouncedRecipients: { emailAddress: string; diagnosticCode?: string }[];
}

interface SesComplaint {
  complaintFeedbackType?: string;
  complainedRecipients: { emailAddress: string }[];
}

export interface SesEvent {
  eventType?: string;
  notificationType?: string;
  mail?: SesMail;
  bounce?: SesBounce;
  complaint?: SesComplaint;
}

// Listmonk adds this header to every campaign e-mail.
const CAMPAIGN_HEADER = "x-listmonk-campaign";

export function parseSesMessage(raw: string): SesEvent {
  const value: unknown = JSON.parse(raw);
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("SES message is not a JSON object");
  }
  return value as SesEvent;
}

export function toListmonkBounces(event: SesEvent): ListmonkBounce[] {
  const kind = event.eventType ?? event.notificationType;
  const campaignUuid = findHeader(event.mail, CAMPAIGN_HEADER);
  const base = {
    source: "ses" as const,
    ...(campaignUuid ? { campaign_uuid: campaignUuid } : {}),
  };

  if (kind === "Bounce" && event.bounce) {
    const { bounceType, bounceSubType } = event.bounce;
    // Only permanent bounces are hard. "Undetermined" is treated as soft so that
    // Listmonk's own thresholds decide, instead of blocklisting on a guess.
    const type: BounceType = bounceType === "Permanent" ? "hard" : "soft";
    return event.bounce.bouncedRecipients.map((recipient) => ({
      ...base,
      email: normalizeEmail(recipient.emailAddress),
      type,
      meta: {
        sesMessageId: event.mail?.messageId,
        bounceType,
        bounceSubType,
        diagnosticCode: recipient.diagnosticCode,
      },
    }));
  }

  if (kind === "Complaint" && event.complaint) {
    const { complaintFeedbackType } = event.complaint;
    return event.complaint.complainedRecipients.map((recipient) => ({
      ...base,
      email: normalizeEmail(recipient.emailAddress),
      type: "complaint" as const,
      meta: { sesMessageId: event.mail?.messageId, complaintFeedbackType },
    }));
  }

  // Deliveries, opens, rejects, etc. are not bounce data for Listmonk.
  return [];
}

function findHeader(mail: SesMail | undefined, name: string): string | undefined {
  const header = mail?.headers?.find((h) => h.name.toLowerCase() === name);
  const value = header?.value.trim();
  return value ? value : undefined;
}

// SES usually sends a bare address, but accept `"Name" <user@example.com>` too.
export function normalizeEmail(address: string): string {
  const match = /<([^>]+)>/.exec(address);
  return (match?.[1] ?? address).trim();
}

// For logs: keeps enough to debug without writing full addresses to CloudWatch.
export function maskEmail(address: string): string {
  const at = address.lastIndexOf("@");
  if (at <= 0) return "***";
  return `${address[0]}***${address.slice(at)}`;
}
