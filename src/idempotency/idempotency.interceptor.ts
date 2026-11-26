import {
  BadRequestException,
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Response } from 'express';
import { from, lastValueFrom, type Observable } from 'rxjs';
import type { AuthenticatedRequest } from '../auth/get-user.decorator.js';
import {
  IDEMPOTENT_KEY,
  type IdempotentOptions,
} from './idempotent.decorator.js';
import { IdempotencyService } from './idempotency.service.js';

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly idempotencyService: IdempotencyService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const options = this.reflector.getAllAndOverride<IdempotentOptions>(
      IDEMPOTENT_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!options) {
      return next.handle();
    }

    const http = context.switchToHttp();
    const request = http.getRequest<AuthenticatedRequest>();
    const response = http.getResponse<Response>();

    const rawKey = request.headers['idempotency-key'];
    const key = typeof rawKey === 'string' ? rawKey.trim() : '';

    if (!key) {
      if (options.required) {
        throw new BadRequestException('Idempotency-Key header is required');
      }
      return next.handle();
    }

    const actorKey = request.user?.id
      ? `user:${request.user.id}`
      : `anon:${request.ip ?? 'unknown'}`;
    const routePath =
      typeof (request.route as { path?: unknown } | undefined)?.path ===
      'string'
        ? (request.route as { path: string }).path
        : request.path;
    const endpoint = `${request.method}:${routePath}`;

    return from(
      this.idempotencyService
        .executeIdempotent(
          {
            actorKey,
            key,
            endpoint,
            requestPayload: {
              body: request.body ?? null,
              params: request.params ?? null,
              query: request.query ?? null,
            },
          },
          async () => {
            const body = await lastValueFrom(next.handle());
            const status = response.statusCode || 200;
            return { status, body };
          },
        )
        .then((result) => {
          response.status(result.status);
          if (result.replayed) {
            response.setHeader('X-Idempotent-Replayed', 'true');
          }
          return result.body;
        }),
    );
  }
}
