import type { TransactionRunner } from '../platform/ports.js';
import type { Db, DbExecutor } from './client.js';

export class DrizzleTransactionRunner<R> implements TransactionRunner<R> {
  constructor(
    private readonly db: Db,
    private readonly bind: (exec: DbExecutor) => R,
  ) {}

  run<T>(work: (repos: R) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) => work(this.bind(tx)));
  }
}
