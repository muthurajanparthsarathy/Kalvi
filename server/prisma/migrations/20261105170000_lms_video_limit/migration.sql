-- Videos may now be larger. 50 MB was both the old default and the most a course could set, so courses that still
-- hold it move to the new default. Any other value was someone's choice and stays.
UPDATE "lms_courses"
SET "resource_types" = jsonb_set("resource_types", '{video,maxMB}', '500')
WHERE "resource_types" #>> '{video,maxMB}' = '50';
