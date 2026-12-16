import React, { useCallback, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import Login from './Login.jsx';
import { AuthAPI } from './auth.js';
import './index.css';

function Root() {
  const [authed, setAuthed] = useState(() => AuthAPI.isAuthenticated());

  const handleLoginSuccess = useCallback(() => {
    setAuthed(true);
  }, []);

  const handleSignOut = useCallback(() => {
    AuthAPI.logout();
    setAuthed(false);
  }, []);

  if (!authed) {
    return <Login onSuccess={handleLoginSuccess} />;
  }

  return <App onSignOut={handleSignOut} />;
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);
