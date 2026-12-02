-- Task 0137: the three printed Arabic report sheets as school-wide templates (superadmin: Results > School templates). Data only. They set the LOOK; the marks scheme, grade scale and trait groups
-- are left empty so every branch keeps its own. No branch receives them until the superadmin uses "Add to branches". A row already there (by id or by name) is left as it is.
INSERT INTO "SchoolResultTemplate" ("id", "name", "description", "layoutCode", "definition", "version", "updatedAt")
VALUES
  ('sct_' || md5('school-template:arabic-primary'), 'Arabic report sheet: Primary', 'The printed Arabic and English report sheet, primary school level.', 'ARABIC_PRIMARY', '{"scheme": null, "scale": null, "groups": []}'::jsonb, 1, CURRENT_TIMESTAMP),
  ('sct_' || md5('school-template:arabic-junior'), 'Arabic report sheet: Junior secondary', 'The printed Arabic and English report sheet, junior secondary school level.', 'ARABIC_JUNIOR', '{"scheme": null, "scale": null, "groups": []}'::jsonb, 1, CURRENT_TIMESTAMP),
  ('sct_' || md5('school-template:arabic-senior'), 'Arabic report sheet: Senior secondary', 'The printed Arabic and English report sheet, senior secondary school level.', 'ARABIC_SENIOR', '{"scheme": null, "scale": null, "groups": []}'::jsonb, 1, CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;
