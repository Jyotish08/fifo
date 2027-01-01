export type Language = "python" | "cpp" | "java";

export interface HealthResponse {
  status: string;
  problems_count: number;
  piston_ok: boolean;
}

export interface ProblemSummary {
  id: string;
  title: string;
  asking_style: string;
  output_type: string;
  multi_output: boolean;
  time_limit_ms: number;
  memory_limit_mb: number;
}

export interface ProblemListResponse {
  items: ProblemSummary[];
  total: number;
  page: number;
  limit: number;
}

export interface ProblemSample {
  input: string;
  output: string;
}

export interface ProblemDetail extends ProblemSummary {
  row_idx: number;
  statement: string;
  limits: {
    time_limit_ms?: number;
    memory_limit_mb?: number;
    [key: string]: unknown;
  };
  samples: ProblemSample[];
}

export interface JudgeFailure {
  index: number;
  expected: string;
  actual: string;
}

export interface JudgeResponse {
  verdict: "AC" | "WA" | "TLE" | "RE" | "CE" | string;
  passed: number;
  total: number;
  cpu_ms: number;
  wall_ms: number;
  first_failure: JudgeFailure | null;
  error: string;
  fifo_id?: string;
  problem_id?: string;
  mode: "sample" | "submit";
  multi_output: boolean;
  warning?: string;
}
