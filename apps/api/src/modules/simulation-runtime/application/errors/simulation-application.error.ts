import {
  ApplicationError as CommonApplicationError,
  type ApplicationErrorPresentation,
  type ErrorDetails,
} from '../../../../common/application/application.error';

import type { SimulationApplicationErrorCode } from './simulation-application-error-code';

export abstract class SimulationApplicationError extends CommonApplicationError {
  declare readonly code: SimulationApplicationErrorCode;

  protected constructor(
    code: SimulationApplicationErrorCode,
    message: string,
    details?: ErrorDetails,
    cause?: unknown,
    presentation?: ApplicationErrorPresentation,
  ) {
    super(code, message, details, cause, presentation);
  }
}
