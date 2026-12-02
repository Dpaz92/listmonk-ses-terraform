import type { ListmonkBounce } from "./ses-events.js";

// Errors that will not succeed on retry: Listmonk rejected the payload itself.
export class PermanentError extends Error {
  override name = "PermanentError";
}

// Errors worth retrying: network failures, timeouts, 5xx and 429, plus config problems
// that someone has to fix (401/403 wrong token or role, 404 bounce webhooks disabled).
// Retries and the DLQ keep those events instead of dropping them.
export class RetryableError extends Error {
  override name = "RetryableError";
}

export interface ListmonkClientOptions {
  baseUrl: string;
  apiUser: string;
  apiToken: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export class ListmonkClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(private readonly options: ListmonkClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 5000;
  }

  // Listmonk's bounce webhook: Listmonk stores the bounce and applies the
  // actions configured in Settings > Bounces (e.g. blocklist after 1 hard bounce).
  async recordBounce(bounce: ListmonkBounce): Promise<void> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/webhooks/bounce`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `token ${this.options.apiUser}:${this.options.apiToken}`,
        },
        body: JSON.stringify(bounce),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new RetryableError(`Listmonk request failed: ${(error as Error).message}`);
    }

    if (response.ok) return;

    const detail = (await response.text().catch(() => "")).slice(0, 200);
    const message = `Listmonk answered ${response.status}: ${detail}`;
    if (response.status === 400 || response.status === 422) {
      throw new PermanentError(message);
    }
    throw new RetryableError(message);
  }
}
