-- Cleanup legacy schema objects that exist in the production database but
-- were removed from schema.prisma (schema drift). Verified safe:
--   * Business.whatsappConnectionMode — no code references (9 rows)
--   * aiProviderConfig table          — no code references (3 rows)
--   * websites table                  — legacy; no Website model in schema,
--                                       route uses (prisma as any).websites
--                                       which no longer exists in the client
-- IF EXISTS keeps this a no-op on fresh databases (idempotent).

ALTER TABLE "Business" DROP COLUMN IF EXISTS "whatsappConnectionMode";

DROP TABLE IF EXISTS "aiProviderConfig";

DROP TABLE IF EXISTS "websites";
