export type AfterCommitCallback = () => void | Promise<void>;

/** A nested failure marks the shared transaction for rollback, even if caught. Callbacks run in order after its commit. */
export abstract class Transaction {
  abstract readonly isActive: boolean;
  abstract run<T>(work: () => Promise<T>): Promise<T>;
  abstract afterCommit(failureEvent: string, callback: AfterCommitCallback): void;
}
