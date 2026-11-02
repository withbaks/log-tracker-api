import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { config as loadEnv } from 'dotenv';
import { json } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';

loadEnv();
import { AllExceptionsFilter } from './common/http-exception.filter';
import {
  flattenValidationErrors,
  invalidPayload,
} from './common/validation';

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable ${name}.`);
  }
  return value;
}

async function bootstrap() {
  requireEnv('DATABASE_URL');
  requireEnv('JWT_SECRET');
  requireEnv('API_KEY_PEPPER');
  requireEnv('PUBLIC_API_URL');

  const app = await NestFactory.create(AppModule, {
    bodyParser: false,
    logger: ['error', 'warn', 'log'],
  });

  app.use(helmet());
  app.use(json({ limit: '256kb' }));
  app.enableCors({
    origin: (process.env.FRONTEND_URL ?? 'http://localhost:3000,http://127.0.0.1:3000')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Api-Key'],
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      exceptionFactory: (errors) =>
        invalidPayload('Request is malformed.', flattenValidationErrors(errors)),
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());

  const port = Number(process.env.PORT ?? 3001);
  await app.listen(port);
}

void bootstrap();
