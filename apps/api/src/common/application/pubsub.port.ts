export type PubSubHandler = (data: unknown) => void | Promise<void>;

/** Application-facing event transport. It has no Redis dependencies. */
export abstract class PubSubPort {
  abstract publish(channel: string, data: unknown): Promise<void>;
  abstract subscribe(channel: string, handler: PubSubHandler): () => void;
}
