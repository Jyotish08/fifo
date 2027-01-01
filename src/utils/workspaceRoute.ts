import { matchPath } from 'react-router-dom';

export const WORKSPACE_PROBLEM_ROUTE = '/problems/:problemId';
export const WORKSPACE_CONTEST_PROBLEM_ROUTE = '/contests/:contestId/problems/:problemId';

export interface WorkspaceRouteMatch {
  problemId: string;
  contestId: string | null;
}

export function matchWorkspaceRoute(pathname: string): WorkspaceRouteMatch | null {
  const contestMatch = matchPath(
    { path: WORKSPACE_CONTEST_PROBLEM_ROUTE, end: true },
    pathname,
  );
  if (contestMatch?.params.problemId) {
    return {
      problemId: contestMatch.params.problemId,
      contestId: contestMatch.params.contestId ?? null,
    };
  }

  const problemMatch = matchPath(
    { path: WORKSPACE_PROBLEM_ROUTE, end: true },
    pathname,
  );
  if (problemMatch?.params.problemId) {
    return {
      problemId: problemMatch.params.problemId,
      contestId: null,
    };
  }

  return null;
}

export function buildWorkspaceProblemPath(problemId: string, contestId?: string | null): string {
  const encodedProblemId = encodeURIComponent(problemId);
  if (contestId) {
    return `/contests/${encodeURIComponent(contestId)}/problems/${encodedProblemId}`;
  }
  return `/problems/${encodedProblemId}`;
}
