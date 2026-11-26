// src/scripts/create-admin.ts
/**
 * Development‑only bootstrap script to ensure a SYSTEM_ADMIN user exists.
 *
 * Guarantees:
 *  - Runs only when the loaded configuration reports NODE_ENV === 'development'.
 *  - Reads ADMIN_EMAIL and ADMIN_PASSWORD from the environment (via ConfigService).
 *  - If a user with that email exists:
 *      * with globalRole 'SYSTEM_ADMIN' → reports that the admin already exists.
 *      * with any other role → aborts with a clear error (no promotion).
 *  - If no user exists, creates a new user with globalRole 'SYSTEM_ADMIN'.
 *  - Uses the same bcrypt hashing strategy as normal registration (cost 10).
 *  - Guarantees the Nest application context is closed exactly once, using try/catch/finally.
 */

import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { UsersService } from '../users/users.service';
import { DatabaseService } from '../database/database.service.js';
import { hash } from 'bcrypt';
import { AppModule } from '../app.module.js';

async function main() {
  // 1️⃣ Create Nest application context (this loads .env via ConfigModule)
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });

  try {
    const config = app.get(ConfigService);
    const nodeEnv = config.get<string>('NODE_ENV');
    if (nodeEnv !== 'development') {
      console.error(
        '🚫 Admin bootstrap can only be run in development (NODE_ENV=development).',
      );
      process.exitCode = 1;
      return;
    }

    const adminEmail = config.get<string>('ADMIN_EMAIL');
    const adminPassword = config.get<string>('ADMIN_PASSWORD');
    if (!adminEmail || !adminPassword) {
      console.error('❗ ADMIN_EMAIL and ADMIN_PASSWORD must be defined in .env');
      process.exitCode = 1;
      return;
    }

    const usersService = app.get(UsersService);
    const dbService = app.get(DatabaseService);

    // 2️⃣ Check if a user with the admin email already exists
    const existing = await usersService.findByEmail(adminEmail);
    if (existing) {
      if (existing.global_role === 'SYSTEM_ADMIN') {
        console.log(`✅ Admin user already exists (email=${adminEmail}).`);
        process.exitCode = 0;
        return;
      }
      console.error(
        `🚨 A user with email ${adminEmail} exists but does not have SYSTEM_ADMIN role (role=${existing.global_role}).\n` +
          'Aborting to avoid accidental privilege escalation.',
      );
      process.exitCode = 1;
      return;
    }

    // 3️⃣ Create the SYSTEM_ADMIN user (idempotent because we checked existence above)
    const passwordHash = await hash(adminPassword, 10);
    await dbService.transaction(async (tx) => {
      await usersService.create(
        {
          email: adminEmail,
          passwordHash,
          fullName: 'Development Admin',
          phone: null,
          globalRole: 'SYSTEM_ADMIN' as const,
        },
        tx,
      );
    });

    console.log(`🛠️  Created SYSTEM_ADMIN user: ${adminEmail}`);
    process.exitCode = 0;
  } catch (err) {
    console.error('❌ Admin bootstrap failed:', err);
    process.exitCode = 1;
  } finally {
    // Ensure the Nest context is closed exactly once
    await app.close();
  }
}

main();
