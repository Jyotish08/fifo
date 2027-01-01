import { useEffect } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { AppLayout } from './components/AppShell';
import { Button } from './components/primitives';
import ContestPage from './pages/ContestPage';
import ContestsPage from './pages/ContestsPage';
import ProfilePage from './pages/ProfilePage';
import ProblemsetPage from './pages/ProblemsetPage';
import SubmissionsPage from './pages/SubmissionsPage';
import WorkspacePage from './pages/WorkspacePage';
import { useAppStore } from './store/useAppStore';
import {
  WORKSPACE_CONTEST_PROBLEM_ROUTE,
  WORKSPACE_PROBLEM_ROUTE,
} from './utils/workspaceRoute';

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
          <Route path="/problems" element={<ProblemsetPage />} />
          <Route path={WORKSPACE_PROBLEM_ROUTE} element={<WorkspacePage />} />
          <Route path="/contests" element={<ContestsPage />} />
          <Route path={WORKSPACE_CONTEST_PROBLEM_ROUTE} element={<WorkspacePage />} />
          <Route path="/contests/:contestId/*" element={<ContestPage />} />
          <Route path="/submissions" element={<SubmissionsPage />} />
          <Route path="/u/:handle" element={<ProfilePage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
