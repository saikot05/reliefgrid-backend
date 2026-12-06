import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { AppConfig } from '../config/configuration.js';

export type RateLimitBucket = 'login' | 'register' | 'refresh';

export const RATE_LIMIT_KEY = 'rate_limit_bucket';

export const RateLimit = (bucket: RateLimitBucket) =>
  SetMetadata(RATE_LIMIT_KEY, bucket);

interface WindowEntry {
  count: number;
  resetAt: number;
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly store = new Map<string, WindowEntry>();
  private readonly windowMs: number;
  private readonly limits: Record<RateLimitBucket, number>;

  constructor(
    private readonly reflector: Reflector,
    private readonly configService: ConfigService<AppConfig, true>,
  ) {
    const rateLimit = this.configService.get('rateLimit', { infer: true });
    this.windowMs = rateLimit.windowMs;
    this.limits = {
      login: rateLimit.loginMax,
      register: rateLimit.registerMax,
      refresh: rateLimit.refreshMax,
    };
  }

  canActivate(context: ExecutionContext): boolean {
    const bucket = this.reflector.getAllAndOverride<RateLimitBucket | undefined>(
      RATE_LIMIT_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!bucket) {
      return true;
    }

    const req = context.switchToHttp().getRequest<Request>();
    const ip = req.ip ?? req.socket.remoteAddress ?? 'unknown';
    const key = this.buildKey(bucket, ip, req.body);
    const max = this.limits[bucket];
    const now = Date.now();

    const entry = this.store.get(key);
    if (!entry || entry.resetAt <= now) {
      this.store.set(key, { count: 1, resetAt: now + this.windowMs });
      if (this.store.size > 10000) {
        this.prune(now);
      }
      return true;
    }

    if (entry.count >= max) {
      throw new HttpException(
        'Too many requests. Please try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    entry.count += 1;
    return true;
  }

  private buildKey(bucket: RateLimitBucket, ip: string, body: unknown): string {
    if (
      bucket === 'login' &&
      body !== null &&
      typeof body === 'object' &&
      'email' in body &&
      typeof (body as Record<string, unknown>)['email'] === 'string'
    ) {
      const email = ((body as Record<string, unknown>)['email'] as string)
        .trim()
        .toLowerCase();
      return `${bucket}:${ip}:${email}`;
    }
    return `${bucket}:${ip}`;
  }

  private prune(now: number): void {
    for (const [k, v] of this.store.entries()) {
      if (v.resetAt <= now) {
        this.store.delete(k);
      }
    }
  }
}
