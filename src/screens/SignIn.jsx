import { useEffect, useRef, useState } from 'react';
import { getAuthMessage, renderSignInButton, trySilentSignIn } from '../auth.js';

export default function SignIn() {
  const box = useRef(null);
  const [problem, setProblem] = useState('');
  const message = getAuthMessage();

  useEffect(() => {
    renderSignInButton(box.current).catch((e) => setProblem(e.message));
    // If you signed in before, try to continue without a tap.
    trySilentSignIn();
  }, []);

  return (
    <div className="signin">
      <div className="logo big">Brand<span>Pilot</span></div>
      <p className="sub">One dashboard. All your brands. Automated marketing.</p>
      <div className="card signin-card">
        <div className="title">Sign in to continue</div>
        <div className="meta">Use the Google account you set up for BrandPilot. Only that account can open this app.</div>
        {message && <div className="error-box">{message}</div>}
        {problem && <div className="error-box">{problem}</div>}
        <div ref={box} className="gbtn" />
      </div>
    </div>
  );
}
