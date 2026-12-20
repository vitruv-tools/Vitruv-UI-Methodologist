import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { LoginCallback, LoginPage } from './components/auth';
import { HomePage } from './pages/HomePage';
import { EditorTest } from './pages/EditorTest';
import { AuthProvider, useAuth } from './contexts/AuthContext';
// useAuth is used in ProtectedRoute
import { CanvasPage } from './pages/CanvasPage';
import { PublishedVersionPage } from './pages/PublishedVersionPage';
import { MODEL_LIBRARY_PATH } from './constants/routes';
import './App.css';

function ProtectedRoute({ children }: Readonly<{ children: React.ReactNode }>) {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div style={{
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        height: '100vh',
        fontSize: '18px',
        color: 'var(--v-text-muted)',
      }}>
        Loading...
      </div>
    );
  }

  if (!isAuthenticated) {
    // After signing in, the user comes back to this page.
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return <>{children}</>;
}


function App() {
  return (
    <Router>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/login/callback" element={<LoginCallback />} />
          {/* Old addresses of the sign-in pages */}
          <Route path="/auth" element={<Navigate to="/login" replace />} />
          <Route path="/verify-otp" element={<Navigate to="/" replace />} />
          <Route path="/" element={
            <ProtectedRoute>
              <HomePage />
            </ProtectedRoute>
          } />
          <Route path={`${MODEL_LIBRARY_PATH}/*`} element={
            <ProtectedRoute>
              <HomePage />
            </ProtectedRoute>
          } />
          <Route path="/canvas/:id" element={
            <ProtectedRoute>
              <CanvasPage />
            </ProtectedRoute>
          } />
          <Route path="/canvas/:id/published" element={
            <ProtectedRoute>
              <PublishedVersionPage />
            </ProtectedRoute>
          } />
          <Route path="/mml" element={<Navigate to="/" replace />} />
          <Route path="/project" element={<Navigate to="/" replace />} />
          <Route path="/editor" element={<Navigate to="/" replace />} />
          {/*Editor Test Route*/}
          <Route path="/editor-test" element={<EditorTest />} />
        </Routes>
      </AuthProvider>
    </Router>
  );
}

export default App;
