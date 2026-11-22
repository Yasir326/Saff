-- Keep existing venue inserts valid after address columns became required.
BEGIN;
SET LOCAL search_path = saff_private, public, extensions;

ALTER TABLE venues ALTER COLUMN address_line_1 SET DEFAULT 'Address not recorded';
ALTER TABLE venues ALTER COLUMN city SET DEFAULT 'Unlisted';
ALTER TABLE venues ALTER COLUMN postcode SET DEFAULT 'M1 1AE';

COMMIT;
