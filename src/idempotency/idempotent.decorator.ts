import { SetMetadata } from '@nestjs/common';

export const IDEMPOTENT_KEY = 'idempotentOptions';

export interface IdempotentOptions {
  required?: boolean;
}

export const Idempotent = (options: IdempotentOptions = {}) =>
  SetMetadata(IDEMPOTENT_KEY, options);
