export type PubSubErrorKind = 'invalid_channel' | 'invalid_data' | 'unavailable' | 'command_failed';

const MESSAGES: Record<PubSubErrorKind, string> = {
  invalid_channel: 'Pub/Sub channel is invalid',
  invalid_data: 'Pub/Sub data is invalid',
  unavailable: 'Pub/Sub is unavailable',
  command_failed: 'Pub/Sub command failed',
};

export class PubSubError extends Error {
  constructor(
    readonly kind: PubSubErrorKind,
    cause?: unknown,
  ) {
    super(MESSAGES[kind], cause === undefined ? undefined : { cause });
    this.name = new.target.name;
  }
}
