import { Routes, Route, Navigate } from "react-router-dom";
import ProblemList from "./pages/ProblemList";
import Workspace from "./pages/Workspace";

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<ProblemList />} />
      <Route path="/problem/:id" element={<Workspace />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
