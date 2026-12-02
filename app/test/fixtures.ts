// Trimmed versions of real SES event-publishing payloads. All addresses use example domains.

export const permanentBounce = {
  eventType: "Bounce",
  bounce: {
    bounceType: "Permanent",
    bounceSubType: "General",
    bouncedRecipients: [
      {
        emailAddress: "bounce@simulator.amazonses.com",
        action: "failed",
        status: "5.1.1",
        diagnosticCode: "smtp; 550 5.1.1 user unknown",
      },
    ],
    timestamp: "2026-12-01T10:00:00.000Z",
    feedbackId: "0102018c-example",
  },
  mail: {
    timestamp: "2026-12-01T09:59:58.000Z",
    source: "news@example.com",
    messageId: "0102018c-message-1",
    headers: [
      { name: "From", value: "news@example.com" },
      { name: "X-Listmonk-Campaign", value: "9f3a1c2e-5b6d-4e7f-8a9b-0c1d2e3f4a5b" },
    ],
  },
};

export const transientBounce = {
  eventType: "Bounce",
  bounce: {
    bounceType: "Transient",
    bounceSubType: "MailboxFull",
    bouncedRecipients: [{ emailAddress: "full@example.org" }],
  },
  mail: { messageId: "0102018c-message-2", headers: [] },
};

export const complaint = {
  notificationType: "Complaint",
  complaint: {
    complaintFeedbackType: "abuse",
    complainedRecipients: [{ emailAddress: "Reader <complaint@example.net>" }],
  },
  mail: { messageId: "0102018c-message-3" },
};

export const delivery = {
  eventType: "Delivery",
  delivery: { recipients: ["ok@example.com"] },
  mail: { messageId: "0102018c-message-4" },
};

export function snsEvent(...messages: unknown[]) {
  return {
    Records: messages.map((message, i) => ({
      EventSource: "aws:sns",
      EventVersion: "1.0",
      EventSubscriptionArn: "arn:aws:sns:eu-west-1:123456789012:ses-events:sub",
      Sns: {
        Type: "Notification",
        MessageId: `sns-${i}`,
        TopicArn: "arn:aws:sns:eu-west-1:123456789012:ses-events",
        Subject: null,
        Message: typeof message === "string" ? message : JSON.stringify(message),
        Timestamp: "2026-12-01T10:00:01.000Z",
        SignatureVersion: "1",
        Signature: "",
        SigningCertUrl: "",
        UnsubscribeUrl: "",
        MessageAttributes: {},
      },
    })),
  };
}
