BEGIN;

LOCK TABLE "User" IN ACCESS EXCLUSIVE MODE;

-- Use the same surrounding whitespace as String.trim() and ASCII case folding.
DO $$
DECLARE
    trim_chars CONSTANT TEXT := U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
BEGIN
    UPDATE "User"
    SET "email" = lower(btrim("email", trim_chars) COLLATE "C")
    WHERE "email" <> lower(btrim("email", trim_chars) COLLATE "C");
EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Cannot normalize user emails: multiple accounts have the same normalized email'
        USING ERRCODE = '23505';
END;
$$;

ALTER TABLE "User" ADD CONSTRAINT "User_email_normalized_check"
    CHECK ("email" = lower(btrim("email", U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF') COLLATE "C"));

CREATE TABLE "Profile" (
    "userId" TEXT NOT NULL,
    "firstName" TEXT NOT NULL DEFAULT '',
    "lastName" TEXT NOT NULL DEFAULT '',
    "photoId" TEXT,
    CONSTRAINT "Profile_pkey" PRIMARY KEY ("userId"),
    CONSTRAINT "Profile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id")
        ON DELETE CASCADE ON UPDATE CASCADE
);

INSERT INTO "Profile" ("userId") SELECT "id" FROM "User";

COMMIT;
