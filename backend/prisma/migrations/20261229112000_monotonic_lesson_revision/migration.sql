-- Every lesson writer, including the status scheduler, must advance the version
-- used to reject stale receipt commands and responses.
CREATE FUNCTION "advance_lesson_revision"() RETURNS trigger AS $$
BEGIN
  NEW."updatedAt" := GREATEST(NEW."updatedAt", OLD."updatedAt" + INTERVAL '1 millisecond');
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "lessons_advance_revision"
BEFORE UPDATE ON "lessons"
FOR EACH ROW EXECUTE FUNCTION "advance_lesson_revision"();
