import { BadRequestException, ValidationError } from '@nestjs/common';

export type FieldError = {
  field: string;
  message: string;
};

export function flattenValidationErrors(
  errors: ValidationError[],
  parent = '',
): FieldError[] {
  const details: FieldError[] = [];

  for (const error of errors) {
    const field = parent ? `${parent}.${error.property}` : error.property;
    if (error.constraints) {
      const message = Object.values(error.constraints)[0];
      details.push({ field, message });
    }
    if (error.children?.length) {
      details.push(...flattenValidationErrors(error.children, field));
    }
  }

  return details;
}

export function invalidPayload(
  message: string,
  details?: FieldError[],
): BadRequestException {
  return new BadRequestException({
    error: 'invalid_payload',
    message,
    ...(details ? { details } : {}),
  });
}

export function fieldError(field: string, message: string): FieldError {
  return { field, message };
}
