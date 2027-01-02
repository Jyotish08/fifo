export type Verdict = 'Accepted' | 'Wrong Answer' | 'Time Limit Exceeded' | 'Memory Limit Exceeded' | 'Compilation Error' | 'Runtime Error';
export type Language = 'C++20' | 'Python 3' | 'Rust' | 'Java 21';
export type IOMode = 'Standard' | 'Function';
export type ContestStatus = 'live' | 'upcoming' | 'past';

export interface SampleCase {
  input: string;
  output: string;
  note?: string;
}

export interface DiscussThread {
  id: string;
  author: string;
  title: string;
  replies: number;
  votes: number;
  kind: 'Discussion' | 'Hack';
}

export interface Problem {
  id: string;
  title: string;
  rating: number;
  acRate: number;
  solves: string;
  tags: string[];
  ioMode: IOMode;
  statement: string;
  input: string;
  output: string;
  constraints: string;
  samples: SampleCase[];
  hints: { label: string; content: string }[];
  threads: DiscussThread[];
}

export interface Contest {
  id: string;
  title: string;
  status: ContestStatus;
  date: string;
  duration: string;
  ratedRange: string;
  format: string;
  problemIds: string[];
}

export interface SubmissionSummary {
  id: string;
  problemId: string;
  user: string;
  language: Language;
  verdict: Verdict;
  timeMs: number;
  memoryMb: number;
  createdAt: number;
  testCount: number;
  failedTest?: number;
  compiler: string;
  mine: boolean;
}

export interface SubmissionDetail extends SubmissionSummary {
  code: string;
}