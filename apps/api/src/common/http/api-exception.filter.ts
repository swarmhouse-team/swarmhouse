import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { API_ERROR_CODES, type ApiError } from '@robots/shared';
import type { Request, Response } from 'express';

import { mapThrownError } from './map-thrown-error';

const CODE_BY_STATUS: Partial<Record<number, string>> = {
  [HttpStatus.BAD_REQUEST]: API_ERROR_CODES.BAD_REQUEST,
  [HttpStatus.UNAUTHORIZED]: API_ERROR_CODES.UNAUTHORIZED,
  [HttpStatus.FORBIDDEN]: API_ERROR_CODES.FORBIDDEN,
  [HttpStatus.NOT_FOUND]: API_ERROR_CODES.NOT_FOUND,
  [HttpStatus.CONFLICT]: API_ERROR_CODES.CONFLICT,
  [HttpStatus.TOO_MANY_REQUESTS]: API_ERROR_CODES.TOO_MANY_REQUESTS,
  [HttpStatus.SERVICE_UNAVAILABLE]: API_ERROR_CODES.SERVICE_UNAVAILABLE,
  [HttpStatus.INTERNAL_SERVER_ERROR]: API_ERROR_CODES.INTERNAL_ERROR,
};

type ErrorResponse = { status: number; body: ApiError };

/** Приводит любую ошибку HTTP-запроса к формату `ApiError`. */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    // Nest wraps parser errors as BadRequestException before Express has matched a route.
    // Their messages can contain fragments of the request body.
    const { status, body } =
      exception instanceof BadRequestException && !request.route
        ? {
            status: HttpStatus.BAD_REQUEST,
            body: { code: API_ERROR_CODES.BAD_REQUEST, message: 'Некорректный запрос' },
          }
        : this.toErrorResponse(exception);

    response.status(status).json(body);
  }

  private toErrorResponse(exception: unknown): ErrorResponse {
    const mapped = mapThrownError(exception);
    if (mapped) {
      if (mapped.log) {
        this.logger.error(mapped.log);
      }
      return { status: mapped.status, body: mapped.body };
    }
    if (exception instanceof HttpException) {
      return this.fromHttpException(exception);
    }

    // Непредвиденная ошибка: подробности только в лог, клиенту — ничего лишнего.
    this.logger.error(
      exception instanceof Error ? exception.message : 'Unhandled exception',
      exception instanceof Error ? exception.stack : String(exception),
    );

    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      body: { code: API_ERROR_CODES.INTERNAL_ERROR, message: 'Internal server error' },
    };
  }

  private fromHttpException(exception: HttpException): ErrorResponse {
    const status = exception.getStatus();

    if (status >= 500) {
      this.logger.error(exception.message, exception.stack);
    }

    return {
      status,
      body: {
        code: CODE_BY_STATUS[status] ?? HttpStatus[status] ?? API_ERROR_CODES.INTERNAL_ERROR,
        message: extractMessage(exception),
      },
    };
  }
}

function extractMessage(exception: HttpException): string {
  const response = exception.getResponse();

  if (typeof response === 'string') {
    return response;
  }

  const message = (response as { message?: unknown }).message;
  if (typeof message === 'string') {
    return message;
  }
  if (Array.isArray(message)) {
    return message.join('; ');
  }

  return exception.message;
}
