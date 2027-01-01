-- Standard B-tree composite indexes for structured problemset filters in sort_order, id order
CREATE INDEX IF NOT EXISTS idx_problems_output_type_sort
  ON problems (output_type, sort_order ASC, id ASC);

CREATE INDEX IF NOT EXISTS idx_problems_asking_style_sort
  ON problems (asking_style, sort_order ASC, id ASC);

CREATE INDEX IF NOT EXISTS idx_problems_output_type_asking_style_sort
  ON problems (output_type, asking_style, sort_order ASC, id ASC);
