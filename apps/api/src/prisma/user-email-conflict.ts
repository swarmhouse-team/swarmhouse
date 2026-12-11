import { Prisma } from '../generated/prisma/client';

const USER_EMAIL_INDEX = 'User_email_key';

function isEmailFieldList(fields: unknown): boolean {
  return Array.isArray(fields) && fields.length === 1 && fields[0] === 'email';
}

/** Identifies the email constraint even when User is written through a nested Prisma operation. */
export function isUserEmailConflict(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
    return false;
  }

  const target = error.meta?.target;
  if (target !== undefined) {
    return target === USER_EMAIL_INDEX || isEmailFieldList(target);
  }

  // Prisma's PostgreSQL adapter reports the target on its underlying error instead.
  const adapterError = error.meta?.driverAdapterError as
    { cause?: { constraint?: { index?: unknown; fields?: unknown } } } | undefined;
  const constraint = adapterError?.cause?.constraint;
  return constraint?.index === USER_EMAIL_INDEX || isEmailFieldList(constraint?.fields);
}
