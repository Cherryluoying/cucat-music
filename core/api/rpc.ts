import { randomUUID } from "node:crypto";
import type { RpcRequest, RpcResponse } from "../../base/sdk/index.ts";
import { validateRpcRequest, validateRpcResponse } from "../../base/sdk/index.ts";

export type RpcTransport = {
  send(message: RpcRequest): void;
  onMessage(handler: (message: RpcResponse) => void): () => void;
  close?(): void;
};

export class RpcClient {
  readonly #pending = new Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  readonly #unsubscribe: () => void;

  constructor(private readonly transport: RpcTransport, private readonly timeoutMs = 10_000) {
    this.#unsubscribe = transport.onMessage((response) => this.#receive(response));
  }

  request<TResponse = unknown, TPayload = unknown>(method: string, payload: TPayload, signal?: AbortSignal): Promise<TResponse> {
    const requestId = randomUUID();
    const request: RpcRequest<TPayload> = { apiVersion: "1", requestId, method, payload };
    validateRpcRequest(request);
    return new Promise<TResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(requestId);
        reject(Object.assign(new Error(`RPC 超时：${method}`), { code: "TIMEOUT" }));
      }, this.timeoutMs);
      const abort = () => {
        clearTimeout(timer);
        this.#pending.delete(requestId);
        reject(Object.assign(new Error(`RPC 已取消：${method}`), { code: "CANCELLED" }));
      };
      if (signal?.aborted) return abort();
      signal?.addEventListener("abort", abort, { once: true });
      this.#pending.set(requestId, {
        resolve: (value) => {
          signal?.removeEventListener("abort", abort);
          resolve(value as TResponse);
        },
        reject: (error) => {
          signal?.removeEventListener("abort", abort);
          reject(error);
        },
        timer,
      });
      transport.send(request);
    });
  }

  close() {
    this.#unsubscribe();
    this.transport.close?.();
    for (const [requestId, pending] of this.#pending) {
      clearTimeout(pending.timer);
      pending.reject(new Error(`RPC 连接已关闭：${requestId}`));
    }
    this.#pending.clear();
  }

  #receive(response: RpcResponse) {
    validateRpcResponse(response, response.requestId);
    const pending = this.#pending.get(response.requestId);
    if (!pending) return;
    this.#pending.delete(response.requestId);
    clearTimeout(pending.timer);
    if (response.ok) pending.resolve(response.result);
    else pending.reject(Object.assign(new Error(response.error.message), response.error));
  }
}
