import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Response } from 'express';

type ErrorBody = {
  error: string;
  message: string;
  details?: unknown;
};

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const payload = exception.getResponse();
      if (this.isJsonParseFailure(payload)) {
        response.status(HttpStatus.BAD_REQUEST).json({
          error: 'invalid_payload',
          message: 'Body must be valid JSON.',
        });
        return;
      }
      const body = this.normalizeHttpException(status, payload);
      response.status(status).json(body);
      return;
    }

    if (exception instanceof SyntaxError) {
      response.status(HttpStatus.BAD_REQUEST).json({
        error: 'invalid_payload',
        message: 'Body must be valid JSON.',
      });
      return;
    }

    const oversized = exception as { type?: string; status?: number };
    if (oversized.type === 'entity.too.large' || oversized.status === 413) {
      response.status(HttpStatus.PAYLOAD_TOO_LARGE).json({
        error: 'invalid_payload',
        message: 'Request body is too large.',
      });
      return;
    }

    this.logger.error('Unhandled exception');
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      error: 'internal_error',
      message: 'Something went wrong.',
    });
  }

  private normalizeHttpException(
    status: number,
    payload: string | object,
  ): ErrorBody {
    if (typeof payload === 'string') {
      return {
        error: this.errorCode(status),
        message: payload,
      };
    }

    const record = payload as Record<string, unknown>;
    const rawMessage = this.safeMessage(record.message);
    const message = this.friendlyMessage(status, rawMessage);
    const error =
      typeof record.error === 'string' && record.error !== 'ThrottlerException'
        ? record.error
        : this.errorCode(status);
    const details = record.details;

    return details === undefined
      ? { error, message }
      : { error, message, details };
  }

  private isJsonParseFailure(payload: string | object): boolean {
    const message =
      typeof payload === 'string'
        ? payload
        : this.safeMessage((payload as Record<string, unknown>).message);
    if (!message) {
      return false;
    }
    return /json|unexpected token|expected property/i.test(message);
  }

  private safeMessage(value: unknown): string | undefined {
    if (typeof value === 'string' && value.trim()) {
      return value;
    }
    if (Array.isArray(value) && typeof value[0] === 'string') {
      return value[0];
    }
    return undefined;
  }

  private errorCode(status: number): string {
    if (status === HttpStatus.UNAUTHORIZED) {
      return 'unauthorized';
    }
    if (status === HttpStatus.FORBIDDEN) {
      return 'forbidden';
    }
    if (status === HttpStatus.NOT_FOUND) {
      return 'not_found';
    }
    if (status === HttpStatus.BAD_REQUEST) {
      return 'invalid_payload';
    }
    if (status === HttpStatus.TOO_MANY_REQUESTS) {
      return 'rate_limited';
    }
    return 'request_failed';
  }

  private friendlyMessage(status: number, message?: string): string {
    if (
      status === HttpStatus.TOO_MANY_REQUESTS ||
      (message && /throttler|too many requests/i.test(message))
    ) {
      return 'Too many refreshes. Wait a moment and try again.';
    }
    return message ?? this.defaultMessage(status);
  }

  private defaultMessage(status: number): string {
    if (status === HttpStatus.UNAUTHORIZED) {
      return 'Authentication failed.';
    }
    if (status === HttpStatus.FORBIDDEN) {
      return 'You cannot access this team.';
    }
    if (status === HttpStatus.NOT_FOUND) {
      return 'Resource not found.';
    }
    if (status === HttpStatus.BAD_REQUEST) {
      return 'Request is malformed.';
    }
    if (status === HttpStatus.TOO_MANY_REQUESTS) {
      return 'Too many refreshes. Wait a moment and try again.';
    }
    return 'Request failed.';
  }
}
