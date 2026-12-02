import { describe, expect, it, vi } from "vitest";
import type { SNSEvent } from "aws-lambda";
import { createHandler, type BounceSink } from "../src/handler.js";
import { PermanentError, RetryableError } from "../src/listmonk.js";
import { complaint, delivery, permanentBounce, snsEvent } from "./fixtures.js";

function setup(recordBounce: BounceSink["recordBounce"]) {
  const sink = { recordBounce: vi.fn(recordBounce) };
  const log = vi.fn();
  const handler = createHandler(async () => sink, log);
  return { sink, log, handler };
}

const event = (...messages: unknown[]) => snsEvent(...messages) as unknown as SNSEvent;

describe("handler", () => {
  it("records bounces and complaints, ignores deliveries", async () => {
    const { sink, handler } = setup(async () => {});
    const result = await handler(event(permanentBounce, complaint, delivery));

    expect(result).toEqual({ recorded: 2, skipped: 0 });
    expect(sink.recordBounce.mock.calls.map(([b]) => b.type)).toEqual(["hard", "complaint"]);
  });

  it("skips unparseable messages without failing", async () => {
    const { sink, handler } = setup(async () => {});
    const result = await handler(event("not json", permanentBounce));

    expect(result).toEqual({ recorded: 1, skipped: 1 });
    expect(sink.recordBounce).toHaveBeenCalledOnce();
  });

  it("skips permanent Listmonk errors", async () => {
    const { handler } = setup(async () => {
      throw new PermanentError("Invalid fields: type");
    });
    await expect(handler(event(permanentBounce))).resolves.toEqual({ recorded: 0, skipped: 1 });
  });

  it("fails the invocation on retryable errors so Lambda retries and then uses the DLQ", async () => {
    const { handler } = setup(async () => {
      throw new RetryableError("Listmonk answered 503");
    });
    await expect(handler(event(permanentBounce))).rejects.toThrow("1 bounce(s) could not be recorded");
  });

  it("never logs full e-mail addresses", async () => {
    const { log, handler } = setup(async () => {});
    await handler(event(permanentBounce));
    expect(JSON.stringify(log.mock.calls)).not.toContain("bounce@simulator.amazonses.com");
  });
});
