import type { SNSEvent } from "aws-lambda";
import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import { ListmonkClient, PermanentError } from "./listmonk.js";
import { maskEmail, parseSesMessage, toListmonkBounces, type ListmonkBounce } from "./ses-events.js";

export interface BounceSink {
  recordBounce(bounce: ListmonkBounce): Promise<void>;
}

type Log = (level: "info" | "warn" | "error", message: string, fields?: Record<string, unknown>) => void;

const jsonLog: Log = (level, message, fields = {}) => {
  console[level](JSON.stringify({ level, message, ...fields }));
};

// Processes every recipient of every SNS record. Permanent failures are logged and
// skipped; if anything retryable failed, the invocation fails so Lambda retries it
// and, after the last retry, sends the event to the dead-letter queue.
export function createHandler(getSink: () => Promise<BounceSink>, log: Log = jsonLog) {
  return async (event: SNSEvent): Promise<{ recorded: number; skipped: number }> => {
    const sink = await getSink();
    let recorded = 0;
    let skipped = 0;
    const retryable: Error[] = [];

    for (const record of event.Records) {
      let bounces: ListmonkBounce[];
      try {
        bounces = toListmonkBounces(parseSesMessage(record.Sns.Message));
      } catch (error) {
        log("warn", "Ignoring unparseable SNS message", {
          snsMessageId: record.Sns.MessageId,
          error: (error as Error).message,
        });
        skipped++;
        continue;
      }

      for (const bounce of bounces) {
        const fields = { email: maskEmail(bounce.email), type: bounce.type, campaign: bounce.campaign_uuid };
        try {
          await sink.recordBounce(bounce);
          recorded++;
          log("info", "Bounce recorded in Listmonk", fields);
        } catch (error) {
          if (error instanceof PermanentError) {
            skipped++;
            log("warn", "Listmonk rejected bounce, skipping", { ...fields, error: error.message });
          } else {
            retryable.push(error as Error);
            log("error", "Could not record bounce, will retry", { ...fields, error: (error as Error).message });
          }
        }
      }
    }

    if (retryable.length > 0) {
      throw new Error(`${retryable.length} bounce(s) could not be recorded: ${retryable[0]?.message}`);
    }
    return { recorded, skipped };
  };
}

// The API token lives in SSM Parameter Store (SecureString). It is cached for a few
// minutes so that a rotated token is picked up without a redeploy.
const TOKEN_TTL_MS = 5 * 60 * 1000;
let cached: { client: ListmonkClient; expiresAt: number } | undefined;
const ssm = new SSMClient({});

async function listmonkFromEnv(): Promise<BounceSink> {
  if (cached && cached.expiresAt > Date.now()) return cached.client;

  const baseUrl = requireEnv("LISTMONK_URL");
  const apiUser = requireEnv("LISTMONK_API_USER");
  const tokenParam = requireEnv("LISTMONK_TOKEN_PARAMETER");

  const result = await ssm.send(new GetParameterCommand({ Name: tokenParam, WithDecryption: true }));
  const apiToken = result.Parameter?.Value;
  if (!apiToken || apiToken === "CHANGE_ME") {
    throw new Error(`SSM parameter ${tokenParam} has no Listmonk API token yet`);
  }

  const client = new ListmonkClient({ baseUrl, apiUser, apiToken });
  cached = { client, expiresAt: Date.now() + TOKEN_TTL_MS };
  return client;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

export const handler = createHandler(listmonkFromEnv);
