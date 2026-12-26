import { useState, type FormEvent } from 'react';
import { LogOut, ShieldCheck } from 'lucide-react';
import type { AuthUser } from '../types/cricket.ts';
import { api, ApiError, setAuthToken } from '../lib/api.ts';
import { firebaseSignOut, signInWithGoogle } from '../lib/firebase.ts';

interface AuthViewProps {
  user: AuthUser | null;
  canClaimAdmin: boolean;
  onAuthChange: (user: AuthUser | null, token?: string | null) => void;
  onClose?: () => void;
}

const CREST_URL = '/src/assets/images/cricket_stadium_crest_1798217736440.jpg';

export function AuthView({ user, canClaimAdmin, onAuthChange, onClose }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [passcode, setPasscode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setInfo(null);
    try {
      const res =
        mode === 'signup'
          ? await api.signup(email.trim(), password, displayName.trim())
          : await api.login(email.trim(), password);
      setAuthToken(res.token);
      onAuthChange(res.user, res.token);
      setPassword('');
      onClose?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError(null);
    setInfo(null);
    try {
      const cred = await signInWithGoogle();
      const idToken = await cred.user.getIdToken();
      const synced = await api.syncFirebase(idToken);
      setAuthToken(idToken);
      onAuthChange(synced.user, idToken);
      onClose?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in could not be completed.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    setLoading(true);
    try {
      await api.logout().catch(() => {});
      await firebaseSignOut().catch(() => {});
      setAuthToken(null);
      onAuthChange(null, null);
    } finally {
      setLoading(false);
    }
  };

  const handleClaimAdmin = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setInfo(null);
    try {
      const res = await api.claimAdmin(passcode.trim() || undefined);
      setAuthToken(res.token);
      onAuthChange(res.user, res.token);
      setPasscode('');
      setInfo('Admin access enabled for this account.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to enable admin role.');
    } finally {
      setLoading(false);
    }
  };

  if (user) {
    return (
      <div className="max-w-lg mx-auto rounded-xl border border-[#1C2940] bg-[#0B111E] p-6 space-y-6">
        <div className="flex items-center gap-4">
          <img
            src={CREST_URL}
            alt="KRIKBUZZ emblem"
            referrerPolicy="no-referrer"
            className="h-14 w-14 rounded-lg object-cover border border-[#1C2940] shrink-0"
          />
          <div className="min-w-0 flex-1">
            <h2 className="font-display-athletic text-2xl font-bold text-white truncate">
              {user.displayName}
            </h2>
            <p className="text-sm text-slate-400 truncate">{user.email}</p>
            <div className="mt-1 flex items-center gap-1.5 text-xs font-medium text-[#A3FF12]">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span className="capitalize">{user.role} account</span>
            </div>
          </div>
        </div>

        {canClaimAdmin && user.role !== 'admin' && (
          <form onSubmit={handleClaimAdmin} className="rounded-lg border border-[#1C2940] bg-[#0F1728] p-4 space-y-3">
            <div className="text-sm font-medium text-white">Enable Admin Console</div>
            <p className="text-xs text-slate-400 leading-relaxed">
              No admin account has been configured yet for this workspace, or enter your server admin passcode to unlock match simulator controls and monitoring.
            </p>
            <input
              type="password"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder="Admin passcode (optional for first-run setup)"
              className="w-full rounded-lg border border-[#1C2940] bg-[#0B111E] px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-[#A3FF12]"
            />
            <button
              type="submit"
              disabled={loading}
              className="w-full py-2 rounded-lg bg-[#A3FF12] text-[#060A12] text-sm font-semibold hover:bg-[#93EA0D] transition-colors cursor-pointer disabled:opacity-50"
            >
              Claim Admin Access
            </button>
          </form>
        )}

        {error && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}
        {info && (
          <div className="rounded-lg border border-[#A3FF12]/40 bg-[#A3FF12]/10 px-4 py-2.5 text-xs text-[#A3FF12]">
            {info}
          </div>
        )}

        <button
          type="button"
          onClick={handleLogout}
          disabled={loading}
          className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg border border-[#1C2940] bg-[#0F1728] text-sm font-medium text-slate-200 hover:bg-[#141F35] transition-colors cursor-pointer"
        >
          <LogOut className="h-4 w-4" />
          Sign Out
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto rounded-xl border border-[#1C2940] bg-[#0B111E] overflow-hidden">
      <div className="relative h-28 overflow-hidden border-b border-[#1C2940]">
        <img
          src="/src/assets/images/cricket_ball_turf_1798217734618.jpg"
          alt="Cricket ball bouncing on night pitch"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover opacity-50"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0B111E] via-[#0B111E]/55 to-transparent" />
        <div className="relative z-10 h-full flex flex-col justify-end p-5">
          <h2 className="font-display-athletic text-2xl font-bold text-white">
            Join KRIKBUZZ LIVE
          </h2>
          <p className="text-xs text-slate-300">
            Sign in to place predictions, climb the leaderboard, and join fan chat.
          </p>
        </div>
      </div>

      <div className="p-6 space-y-5">
        {/* Segmented Tabs */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#0F1728] border border-[#1C2940]">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              mode === 'login' ? 'bg-[#A3FF12] text-[#060A12]' : 'text-slate-300 hover:text-white'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError(null);
            }}
            className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              mode === 'signup' ? 'bg-[#A3FF12] text-[#060A12]' : 'text-slate-300 hover:text-white'
            }`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handlePasswordSubmit} className="space-y-3.5">
          {mode === 'signup' && (
            <div>
              <label className="block text-xs text-slate-400 mb-1">Display Name</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={48}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Viraj Patel"
                className="w-full rounded-lg border border-[#1C2940] bg-[#0F1728] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-[#A3FF12]"
              />
            </div>
          )}

          <div>
            <label className="block text-xs text-slate-400 mb-1">Email Address</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-lg border border-[#1C2940] bg-[#0F1728] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-[#A3FF12]"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Password</label>
            <input
              type="password"
              required
              minLength={mode === 'signup' ? 6 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'signup' ? 'At least 6 characters' : 'Your password'}
              className="w-full rounded-lg border border-[#1C2940] bg-[#0F1728] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-[#A3FF12]"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-lg bg-[#A3FF12] text-[#060A12] text-sm font-semibold hover:bg-[#93EA0D] transition-colors disabled:opacity-50 cursor-pointer"
          >
            {loading ? 'Please wait...' : mode === 'signup' ? 'Create Account' : 'Sign In'}
          </button>
        </form>

        <div className="relative flex items-center justify-center">
          <div className="border-t border-[#1C2940] w-full" />
          <span className="bg-[#0B111E] px-3 text-xs text-slate-500 shrink-0">or</span>
          <div className="border-t border-[#1C2940] w-full" />
        </div>

        <button
          type="button"
          onClick={handleGoogleSignIn}
          disabled={loading}
          className="w-full py-2.5 rounded-lg border border-[#24344E] bg-[#0F1728] text-sm font-medium text-white hover:bg-[#141F35] transition-colors disabled:opacity-50 cursor-pointer"
        >
          Continue with Google
        </button>
      </div>
    </div>
  );
}
