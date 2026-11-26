/**
 * Server-Sent Events helper. `start` receives a `send` function and may return a
 * cleanup callback; cleanup runs when the client disconnects.
 */
export function sse(
  req: Request,
  start: (send: (event: string, data: unknown) => void, close: () => void) => (() => void) | void,
): Response {
  const enc = new TextEncoder();
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let cleanup: (() => void) | void;
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const write = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(enc.encode(chunk));
        } catch {
          close();
        }
      };
      const close = () => {
        if (closed) return;
        closed = true;
        if (heartbeat) clearInterval(heartbeat);
        cleanup?.();
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };
      write("retry: 3000\n\n");
      heartbeat = setInterval(() => write(": ping\n\n"), 15_000);
      cleanup = start((event, data) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`), close);
      req.signal.addEventListener("abort", close);
    },
    cancel() {
      closed = true;
      if (heartbeat) clearInterval(heartbeat);
      cleanup?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
