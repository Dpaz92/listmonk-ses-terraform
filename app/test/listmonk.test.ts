import { describe, expect, it, vi } from "vitest";
import { ListmonkClient, PermanentError, RetryableError } from "../src/listmonk.js";
import type { ListmonkBounce } from "../src/ses-events.js";

const bounce: ListmonkBounce = { email: "a@example.com", source: "ses", type: "hard", meta: {} };

function clientWith(fetchImpl: typeof fetch) {
  return new ListmonkClient({
    baseUrl: "https://lists.example.com/",
    apiUser: "ses-webhook",
    apiToken: "secret-token",
    fetchImpl,
  });
}

describe("ListmonkClient.recordBounce", () => {
  it("posts the bounce to the webhook with token auth", async () => {
    const fetchImpl = vi.fn(async () => new Response('{"data":true}', { status: 200 }));
    await clientWith(fetchImpl as unknown as typeof fetch).recordBounce(bounce);

    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://lists.example.com/webhooks/bounce");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("token ses-webhook:secret-token");
    expect(JSON.parse(init.body as string)).toEqual(bounce);
  });

  it.each([400, 422])("treats %i as permanent", async (status) => {
    const fetchImpl = vi.fn(async () => new Response('{"message":"Invalid fields: type"}', { status }));
    await expect(clientWith(fetchImpl as unknown as typeof fetch).recordBounce(bounce)).rejects.toBeInstanceOf(
      PermanentError,
    );
  });

  it.each([401, 403, 404, 429, 500, 503])("treats %i as retryable", async (status) => {
    const fetchImpl = vi.fn(async () => new Response("nope", { status }));
    await expect(clientWith(fetchImpl as unknown as typeof fetch).recordBounce(bounce)).rejects.toBeInstanceOf(
      RetryableError,
    );
  });

  it("treats network errors as retryable", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(clientWith(fetchImpl as unknown as typeof fetch).recordBounce(bounce)).rejects.toBeInstanceOf(
      RetryableError,
    );
  });
});
