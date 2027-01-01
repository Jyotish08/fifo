import { Component, Suspense, lazy, useEffect, type ReactNode } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Loader2, RefreshCw } from 'lucide-react';
import { AppLayout } from './components/AppShell';
import { Button } from './components/primitives';
import { useAppStore } from './store/useAppStore';
import {
  WORKSPACE_CONTEST_PROBLEM_ROUTE,
  WORKSPACE_PROBLEM_ROUTE,
} from './utils/workspaceRoute';

const ContestPage = lazy(() => import('./pages/ContestPage'));
const ContestsPage = lazy(() => import('./pages/ContestsPage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));
const ProblemsetPage = lazy(() => import('./pages/ProblemsetPage'));
const SubmissionsPage = lazy(() => import('./pages/SubmissionsPage'));
const WorkspacePage = lazy(() => import('./pages/WorkspacePage'));

function RouteLoadingFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[calc(100vh-48px)] items-center justify-center bg-[var(--canvas)] text-xs text-[var(--text-muted)]"
    >
      <span className="inline-flex items-center gap-2">
        <Loader2 size={14} className="animate-spin text-[var(--accent)]" />
        Loading view…
      </span>
    </div>
  );
}

class RouteErrorBoundary extends Component<
  { resetKey: string; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: { resetKey: string }) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto flex min-h-[70vh] max-w-lg flex-col items-center justify-center px-6 text-center">
          <div className="mb-3 font-mono text-xs text-[var(--text-muted)]">LOAD ERROR</div>
          <h1 className="text-xl font-semibold text-[var(--text)]">Unable to load this view.</h1>
          <p className="mt-2 text-sm text-[var(--text-muted)]">
            A new version of FIFO may have been deployed, or your connection was interrupted.
          </p>
          <div className="mt-6 flex gap-2">
            <Button onClick={() => this.setState({ hasError: false })}>Try again</Button>
            <Button
              variant="primary"
              icon={<RefreshCw size={13} />}
              onClick={() => window.location.reload()}
            >
              Reload page
            </Button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

function LazyRoute({ children }: { children: ReactNode }) {
  const location = useLocation();
  return (
    <RouteErrorBoundary resetKey={location.pathname}>
      <Suspense fallback={<RouteLoadingFallback />}>{children}</Suspense>
    </RouteErrorBoundary>
  );
}

function NotFoundPage() {
  const navigate = useNavigate();
  return <div className="mx-auto flex min-h-[70vh] max-w-lg flex-col items-center justify-center px-6 text-center"><div className="mb-4 font-mono text-xs text-zinc-600">404 · ROUTE NOT FOUND</div><h1 className="text-2xl font-semibold">No problem here.</h1><p className="mt-2 text-sm text-zinc-500">The route may have moved. Jump back into the problemset or use the command palette.</p><div className="mt-6 flex gap-2"><Button onClick={() => navigate(-1)} icon={<ArrowLeft size={13} />}>Go back</Button><Link to="/problems"><Button variant="primary">Open problemset</Button></Link></div></div>;
}

export default function App() {
  const hydrateFromCloud = useAppStore((s) => s.hydrateFromCloud);

  useEffect(() => {
    void hydrateFromCloud();
  }, [hydrateFromCloud]);

  return (
    <BrowserRouter>
      <Routes>
        <Route element={<AppLayout />}>
          <Route index element={<Navigate to="/problems" replace />} />
          <Route path="/problems" element={<LazyRoute><ProblemsetPage /></LazyRoute>} />
          <Route path={WORKSPACE_PROBLEM_ROUTE} element={<LazyRoute><WorkspacePage /></LazyRoute>} />
          <Route path="/contests" element={<LazyRoute><ContestsPage /></LazyRoute>} />
          <Route path={WORKSPACE_CONTEST_PROBLEM_ROUTE} element={<LazyRoute><WorkspacePage /></LazyRoute>} />
          <Route path="/contests/:contestId/*" element={<LazyRoute><ContestPage /></LazyRoute>} />
          <Route path="/submissions" element={<LazyRoute><SubmissionsPage /></LazyRoute>} />
          <Route path="/u/:handle" element={<LazyRoute><ProfilePage /></LazyRoute>} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
