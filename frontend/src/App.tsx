import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  ChevronDown,
  Compass,
  LayoutDashboard,
  LineChart,
  LogOut,
  MessageSquare,
  PiggyBank,
  Settings,
  Target,
  Users,
  Wallet,
} from 'lucide-react';
import { AnalysisSessionBar } from './components/AnalysisSessionBar';
import { ChatDrawer } from './components/ChatDrawer';
import { CsvUploadModal } from './components/CsvUploadModal';
import { FloatingAIAssistant } from './components/FloatingAIAssistant';
import { GoalsTab } from './components/GoalsTab';
import { HomeTab } from './components/HomeTab';
import { InsightsTab } from './components/InsightsTab';
import { InvestmentsTab } from './components/InvestmentsTab';
import { MoneyTab } from './components/MoneyTab';
import { ProfileSettingsModal } from './components/ProfileSettingsModal';
import { SaveBenefitsTab } from './components/SaveBenefitsTab';
import { api, setAuthRefreshHandler, setAuthTokenGetter, setUnauthorizedHandler } from './lib/api';
import {
  getValidAccessToken,
  isSupabaseClientConfigured,
  isValidJwtStructure,
  refreshAccessToken,
  supabase,
} from './lib/supabase';
import type {
  AnalysisSessionSummary,
  Bill,
  Goal,
  Household,
  HouseholdSummary,
  Iou,
  Loan,
  MainTab,
  Profile,
  ServiceStatus,
  Transaction,
  UnifiedAnalysisResponse,
} from './types/finance';

const MAIN_TAB_CONFIG: Array<{
  tab: MainTab;
  shortLabel: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { tab: 'Home', shortLabel: 'Home', subtitle: 'Monthly money overview', icon: LayoutDashboard },
  { tab: 'Money', shortLabel: 'Money', subtitle: 'Income, expenses, bills, loans & IOUs', icon: Wallet },
  { tab: 'Goals', shortLabel: 'Goals', subtitle: 'Savings targets & EMI check', icon: Target },
  {
    tab: 'Save & Benefits',
    shortLabel: 'Save',
    subtitle: 'Savings options & government schemes',
    icon: PiggyBank,
  },
  {
    tab: 'Investments',
    shortLabel: 'Invest',
    subtitle: 'Options, risks & compounding',
    icon: Compass,
  },
  {
    tab: 'Insights',
    shortLabel: 'Insights',
    subtitle: 'Health score, trends & forecasts',
    icon: LineChart,
  },
];

export function App() {
  const [activeTab, setActiveTab] = useState<MainTab>('Home');
  const [scrollToForecast, setScrollToForecast] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [statusPopoverOpen, setStatusPopoverOpen] = useState(false);
  const [profileModal, setProfileModal] = useState<'family' | 'settings' | null>(null);
  const [chatOpen, setChatOpen] = useState(false);

  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const statusPopoverRef = useRef<HTMLDivElement | null>(null);
  const floatingAiBtnRef = useRef<HTMLButtonElement | null>(null);

  const [serviceStatus, setServiceStatus] = useState<ServiceStatus | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [household, setHousehold] = useState<Household | null>(null);
  const [summary, setSummary] = useState<HouseholdSummary | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [ious, setIous] = useState<Iou[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [analysisSessions, setAnalysisSessions] = useState<AnalysisSessionSummary[]>([]);
  const [unifiedAnalysis, setUnifiedAnalysis] = useState<UnifiedAnalysisResponse | null>(null);
  const [inputHubOpen, setInputHubOpen] = useState(false);
  const [inputHubMode, setInputHubMode] = useState<'choose' | 'upload'>('choose');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Supabase Auth UI state when Supabase is configured and user isn't signed in yet
  const [needsAuth, setNeedsAuth] = useState(false);
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [authMsg, setAuthMsg] = useState<string | null>(null);

  const clearWorkspaceState = useCallback(() => {
    setProfile(null);
    setHousehold(null);
    setSummary(null);
    setTransactions([]);
    setBills([]);
    setLoans([]);
    setIous([]);
    setGoals([]);
    setAnalysisSessions([]);
    setUnifiedAnalysis(null);
    setInputHubOpen(false);
    setProfileModal(null);
    setChatOpen(false);
  }, []);

  const loadHouseholdWorkspace = useCallback(async (targetHouseholdId?: string) => {
    setError(null);
    const [statusRes, profRes, households] = await Promise.all([
      api.getStatus(),
      api.getProfile(),
      api.listHouseholds(),
    ]);
    setServiceStatus(statusRes);
    setProfile(profRes);

    let activeHousehold = households.find((h) => h.id === targetHouseholdId) || households[0];
    if (!activeHousehold) {
      activeHousehold = await api.createHousehold({ name: 'My Family Household', currency: 'INR' } as {
        name: string;
      });
    }
    setHousehold(activeHousehold);

    const [sumRes, txRes, billRes, loanRes, iouRes, goalRes, sessionsRes, unifiedRes] = await Promise.all([
      api.getSummary(activeHousehold.id),
      api.listTransactions(activeHousehold.id),
      api.listBills(activeHousehold.id),
      api.listLoans(activeHousehold.id),
      api.listIous(activeHousehold.id),
      api.listGoals(activeHousehold.id),
      api.listAnalysisSessions(activeHousehold.id),
      api.getUnifiedAnalysis(activeHousehold.id, 'active', false),
    ]);
    setSummary(sumRes);
    setTransactions(txRes);
    setBills(billRes);
    setLoans(loanRes);
    setIous(iouRes);
    setGoals(goalRes);
    setAnalysisSessions(sessionsRes);
    setUnifiedAnalysis(unifiedRes);

    if (import.meta.env.DEV) {
      api
        .getAiModelsStatus()
        .then((aiStatus) => {
          console.info('[SpendWise Dev] GET /api/v1/ai-models/status:', aiStatus);
        })
        .catch((aiErr) => {
          console.warn(
            '[SpendWise Dev] AI models status check failed:',
            aiErr instanceof Error ? aiErr.message : String(aiErr)
          );
        });
    }
  }, []);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const win = window as unknown as Record<string, unknown>;
    win.__spendwiseVerifyAiModels = async () => {
      const status = await api.getAiModelsStatus();
      console.info('[SpendWise Dev] GET /api/v1/ai-models/status:', status);
      return status;
    };
    return () => {
      delete win.__spendwiseVerifyAiModels;
    };
  }, []);

  // Accessible outside-click and Escape key handling for header dropdowns
  useEffect(() => {
    if (!profileMenuOpen && !statusPopoverOpen) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(ev.target as Node)) {
        setProfileMenuOpen(false);
      }
      if (statusPopoverRef.current && !statusPopoverRef.current.contains(ev.target as Node)) {
        setStatusPopoverOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setProfileMenuOpen(false);
        setStatusPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [profileMenuOpen, statusPopoverOpen]);

  useEffect(() => {
    let active = true;
    let subscription: { unsubscribe: () => void } | null = null;

    const init = async () => {
      setLoading(true);
      setError(null);
      try {
        const st = await api.getStatus();
        if (!active) return;
        setServiceStatus(st);

        if (st.demo_mode) {
          setAuthTokenGetter(async () => null);
          setAuthRefreshHandler(null);
          setUnauthorizedHandler(null);
          setNeedsAuth(false);
          await loadHouseholdWorkspace();
        } else if (isSupabaseClientConfigured && supabase) {
          setAuthTokenGetter(() => getValidAccessToken());
          setAuthRefreshHandler(() => refreshAccessToken());
          setUnauthorizedHandler(async () => {
            await supabase?.auth.signOut({ scope: 'local' });
            if (!active) return;
            clearWorkspaceState();
            setAuthMsg('Your session has expired. Please sign in again.');
            setNeedsAuth(true);
          });

          const { data: authListener } = supabase.auth.onAuthStateChange((event) => {
            if (!active) return;
            if (event === 'SIGNED_OUT') {
              clearWorkspaceState();
              setError(null);
              setNeedsAuth(true);
            }
          });
          subscription = authListener.subscription;

          const validToken = await getValidAccessToken();
          if (!active) return;
          if (!validToken) {
            await supabase.auth.signOut({ scope: 'local' });
            clearWorkspaceState();
            setNeedsAuth(true);
            return;
          }
          await loadHouseholdWorkspace();
        } else {
          setAuthTokenGetter(async () => null);
          setAuthRefreshHandler(null);
          setUnauthorizedHandler(null);
          clearWorkspaceState();
          setError(
            'Frontend Supabase configuration is missing. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to frontend/.env and restart Vite.'
          );
          setNeedsAuth(true);
        }
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to connect to SpendWise AI backend.');
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    init();
    return () => {
      active = false;
      subscription?.unsubscribe();
      setAuthRefreshHandler(null);
      setUnauthorizedHandler(null);
    };
  }, [clearWorkspaceState, loadHouseholdWorkspace]);

  useEffect(() => {
    if (activeTab === 'Insights' && scrollToForecast) {
      const timer = window.setTimeout(() => {
        document.getElementById('chronos-forecast')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setScrollToForecast(false);
      }, 120);
      return () => window.clearTimeout(timer);
    }
  }, [activeTab, scrollToForecast]);

  const handleSupabaseAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setAuthMsg(null);
    setError(null);
    if (authMode === 'signup') {
      const { data, error: signErr } = await supabase.auth.signUp({
        email: authEmail.trim(),
        password: authPassword,
      });
      if (signErr) {
        setError(signErr.message);
      } else if (isValidJwtStructure(data.session?.access_token)) {
        setNeedsAuth(false);
        setLoading(true);
        try {
          await loadHouseholdWorkspace();
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Unable to load household workspace.');
        } finally {
          setLoading(false);
        }
      } else {
        setAuthMsg('Account created. Check your email if confirmation is enabled, then sign in.');
      }
    } else {
      const { data, error: signErr } = await supabase.auth.signInWithPassword({
        email: authEmail.trim(),
        password: authPassword,
      });
      if (signErr) {
        setError(signErr.message);
      } else if (!isValidJwtStructure(data.session?.access_token)) {
        setError('Sign-in did not return a valid session token. Please try again.');
      } else {
        setNeedsAuth(false);
        setLoading(true);
        try {
          await loadHouseholdWorkspace();
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Unable to load household workspace.');
        } finally {
          setLoading(false);
        }
      }
    }
  };

  const handleSignOut = async () => {
    setProfileModal(null);
    if (serviceStatus?.demo_mode) {
      await loadHouseholdWorkspace();
      return;
    }
    if (supabase) {
      await supabase.auth.signOut();
      clearWorkspaceState();
      setError(null);
      setAuthMsg(null);
      setNeedsAuth(true);
    }
  };

  const refreshActive = async () => {
    if (!household) return;
    await loadHouseholdWorkspace(household.id);
  };

  const handleDeleteTransactionOnHome = async (txId: string) => {
    if (!household) return;
    await api.deleteTransaction(household.id, txId);
    await refreshActive();
  };

  const openInputHub = (mode: 'choose' | 'upload' = 'choose') => {
    setInputHubMode(mode);
    setInputHubOpen(true);
  };

  const handleActivateSession = async (sessionId: string) => {
    if (!household) return;
    setUnifiedAnalysis(null);
    await api.activateAnalysisSession(household.id, sessionId);
    await loadHouseholdWorkspace(household.id);
  };

  const handleDeleteSession = async (sessionId: string) => {
    if (!household) return;
    await api.deleteAnalysisSession(household.id, sessionId);
    await loadHouseholdWorkspace(household.id);
  };

  const handleRunForecast = async (horizonMonths: number) => {
    if (!household) return;
    const activeSid = unifiedAnalysis?.session.session_id || 'active';
    const fcRes = await api.runSessionForecast(household.id, activeSid, horizonMonths);
    setUnifiedAnalysis(fcRes);
  };

  const handleOpenForecasting = () => {
    setActiveTab('Insights');
    setScrollToForecast(true);
  };

  const handleCloseChat = () => {
    setChatOpen(false);
    window.requestAnimationFrame(() => {
      floatingAiBtnRef.current?.focus();
    });
  };

  const activeSession = unifiedAnalysis?.session || analysisSessions.find((s) => s.is_active) || null;
  const currentTabMeta = MAIN_TAB_CONFIG.find((item) => item.tab === activeTab) || MAIN_TAB_CONFIG[0];

  if (needsAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#080F0D] p-4">
        <div className="card-surface w-full max-w-md space-y-4 p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[#16C79A]/40 bg-[#16C79A]/15 text-sm font-bold text-[#16C79A]">
              SW
            </div>
            <div>
              <h1 className="text-lg font-bold text-[#E7F0EA]">SpendWise AI</h1>
              <p className="text-xs text-[#91A49A]">Household Finance Workspace</p>
            </div>
          </div>
          <p className="text-xs text-[#91A49A]">
            Sign in with your Supabase household account. We never collect Aadhaar, PAN, UPI PINs, or card numbers.
          </p>
          {error && (
            <div role="alert" className="rounded-lg border border-[#E47777]/40 bg-[#E47777]/10 p-3 text-xs text-[#E47777]">
              {error}
            </div>
          )}
          {authMsg && (
            <div role="status" className="rounded-lg border border-[#16C79A]/40 bg-[#16C79A]/10 p-3 text-xs text-[#16C79A]">
              {authMsg}
            </div>
          )}
          <form onSubmit={handleSupabaseAuth} className="space-y-3">
            <div>
              <label htmlFor="auth-email" className="mb-1 block text-xs font-medium text-[#91A49A]">
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                className="input-field"
                placeholder="you@example.com"
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="auth-password" className="mb-1 block text-xs font-medium text-[#91A49A]">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                className="input-field"
                placeholder="Password"
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
              />
            </div>
            <button type="submit" className="btn-primary w-full py-2.5 text-sm">
              {authMode === 'signin' ? 'Sign In' : 'Create Account'}
            </button>
          </form>
          <button
            type="button"
            onClick={() => setAuthMode(authMode === 'signin' ? 'signup' : 'signin')}
            className="text-xs font-semibold text-[#16C79A] hover:underline"
          >
            {authMode === 'signin' ? 'Need an account? Sign up' : 'Already have an account? Sign in'}
          </button>
        </div>
      </div>
    );
  }

  const userInitial = (profile?.display_name || household?.name || 'S').trim().charAt(0).toUpperCase();
  const displayHouseholdShort = (household?.name || 'Sharma Family Household').replace(/\s*\(Demo\)/gi, '');
  const todayFormatted = new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })
    .format(new Date())
    .toUpperCase();
  const headerViewTitle = activeTab === 'Home' ? 'Overview' : currentTabMeta.tab;

  return (
    <div className="min-h-screen bg-[#080F0D] text-[#E7F0EA]">
      {/* Desktop Left Sidebar — Dark Forest Fixed Navigation */}
      <aside
        aria-label="Workspace sidebar"
        className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:flex lg:h-screen lg:w-60 lg:flex-col lg:border-r lg:border-[#24372E] lg:bg-[#0B1411]"
      >
        {/* Top Brand Logo */}
        <div className="shrink-0 border-b border-[#24372E] px-4 py-3.5">
          <button
            type="button"
            onClick={() => setActiveTab('Home')}
            className="flex w-full items-center gap-2.5 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-[#121E19]"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#16C79A]/40 bg-[#16C79A]/15 text-xs font-bold text-[#16C79A]">
              SW
            </div>
            <div className="min-w-0">
              <span className="block truncate text-sm font-bold tracking-tight text-[#E7F0EA]">SpendWise</span>
              <span className="block text-[9px] font-semibold uppercase tracking-[0.14em] text-[#66796F]">
                Household AI
              </span>
            </div>
          </button>
        </div>

        {/* Primary Navigation Links */}
        <div className="flex-1 overflow-y-auto px-3 py-4">
          <nav aria-label="Main navigation" className="space-y-1">
            {MAIN_TAB_CONFIG.map(({ tab, icon: Icon }) => {
              const active = activeTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex min-h-[38px] w-full items-center gap-2.5 rounded-lg px-3 py-1.5 text-left text-[13px] font-medium transition-colors ${
                    active
                      ? 'border border-[#1F3D31] bg-[#142921] font-semibold text-[#16C79A]'
                      : 'border border-transparent text-[#91A49A] hover:bg-[#121E19] hover:text-[#E7F0EA]'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${active ? 'text-[#16C79A]' : 'text-[#66796F]'}`}
                    aria-hidden="true"
                  />
                  <span className="truncate">{tab}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Anchored Bottom Utilities & Household Pill */}
        <div className="mt-auto shrink-0 space-y-2 border-t border-[#24372E] bg-[#0B1411] px-3 py-3.5">
          <div className="rounded-lg border border-[#1D2E26] bg-[#121E19] px-3 py-2.5">
            <p className="text-[11px] font-semibold text-[#16C79A]">Smarter Finances</p>
            <p className="text-[11px] text-[#66796F]">For Your Household</p>
          </div>

          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => setProfileModal('settings')}
              className="flex min-h-[34px] w-full items-center gap-2.5 rounded-lg px-2.5 py-1 text-left text-xs font-medium text-[#91A49A] transition-colors hover:bg-[#121E19] hover:text-[#E7F0EA]"
            >
              <Settings className="h-3.5 w-3.5 shrink-0 text-[#66796F]" aria-hidden="true" />
              <span>Settings</span>
            </button>

            <button
              type="button"
              onClick={handleSignOut}
              className="flex min-h-[34px] w-full items-center gap-2.5 rounded-lg px-2.5 py-1 text-left text-xs font-medium text-[#91A49A] transition-colors hover:bg-[#121E19] hover:text-[#E7F0EA]"
            >
              <LogOut className="h-3.5 w-3.5 shrink-0 text-[#66796F]" aria-hidden="true" />
              <span>{serviceStatus?.demo_mode ? 'Reset Demo' : 'Logout'}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setProfileModal('family')}
            className="flex w-full items-center gap-2.5 rounded-lg border border-[#24372E] bg-[#121E19] px-2.5 py-2 text-left transition-colors hover:border-[#314B3F] hover:bg-[#172720]"
          >
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#16C79A]/20 text-[10px] font-bold text-[#16C79A]">
              {displayHouseholdShort.charAt(0).toUpperCase()}
            </div>
            <p className="truncate text-xs font-medium text-[#E7F0EA]">{displayHouseholdShort}</p>
          </button>
        </div>
      </aside>

      {/* Main Content Wrapper */}
      <div className="flex min-h-screen min-w-0 flex-col lg:pl-60">
        {/* Top Application Header Row */}
        <header className="sticky top-0 z-30 w-full border-b border-[#24372E] bg-[#0B1411]">
          <div className="flex h-14 w-full items-center justify-between gap-4 px-4 sm:px-6 lg:px-7">
            <div className="flex min-w-0 items-center gap-3">
              {/* Mobile/Tablet Brand Mark */}
              <button
                type="button"
                onClick={() => setActiveTab('Home')}
                className="flex min-h-[36px] shrink-0 items-center gap-2 lg:hidden"
                aria-label="Go to SpendWise AI Home"
              >
                <div className="flex h-7 w-7 items-center justify-center rounded-full border border-[#16C79A]/40 bg-[#16C79A]/15 text-[11px] font-bold text-[#16C79A]">
                  SW
                </div>
                <span className="text-sm font-bold text-[#E7F0EA] sm:hidden">SpendWise</span>
              </button>

              <div className="hidden min-w-0 sm:block">
                <p className="text-[10px] font-medium uppercase tracking-wider text-[#66796F]">{todayFormatted}</p>
                <h1 className="truncate text-sm font-semibold tracking-tight text-[#E7F0EA]">
                  {headerViewTitle}
                </h1>
              </div>
            </div>

            {/* Right Controls */}
            <div className="flex shrink-0 items-center gap-2">
              {serviceStatus?.demo_mode && (
                <span className="hidden items-center gap-1.5 rounded-full border border-[#24372E] bg-[#121E19] px-2.5 py-1 text-[11px] font-medium text-[#D9B66F] md:inline-flex">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#D9B66F]" aria-hidden="true" />
                  Demo Mode
                </span>
              )}

              <button
                type="button"
                onClick={() => setChatOpen(true)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#24372E] bg-[#121E19] px-2.5 text-xs font-medium text-[#91A49A] transition-colors hover:border-[#16C79A]/40 hover:text-[#16C79A]"
              >
                <MessageSquare className="h-3.5 w-3.5 text-[#16C79A]" aria-hidden="true" />
                <span className="hidden sm:inline">Ask AI</span>
              </button>

              {/* Status Bell */}
              <div className="relative" ref={statusPopoverRef}>
                <button
                  type="button"
                  onClick={() => setStatusPopoverOpen((v) => !v)}
                  aria-expanded={statusPopoverOpen}
                  aria-label="View status and notices"
                  className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-[#24372E] bg-[#121E19] text-[#91A49A] transition-colors hover:bg-[#172720] hover:text-[#E7F0EA]"
                >
                  <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                  <span
                    className={`absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full ${
                      serviceStatus?.demo_mode ? 'bg-[#D9B66F]' : 'bg-[#16C79A]'
                    }`}
                  />
                </button>

                {statusPopoverOpen && (
                  <div
                    role="dialog"
                    aria-label="Workspace status"
                    className="card-surface absolute right-0 mt-2 w-72 space-y-2 p-3.5 text-xs shadow-xl"
                  >
                    <p className="font-semibold text-[#E7F0EA]">
                      {serviceStatus?.demo_mode ? 'Local Demo Mode' : 'Connected Mode'}
                    </p>
                    <p className="text-[#91A49A]">
                      {serviceStatus?.message || 'Workspace connected.'}
                    </p>
                    <div className="flex items-center justify-between border-t border-[#24372E] pt-2 text-[11px] text-[#66796F]">
                      <span>Market feeds: Not connected</span>
                      <span className="text-[#16C79A]">
                        Gemini: {serviceStatus?.gemini_configured ? 'Active' : 'Fallback'}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="relative" ref={profileMenuRef}>
                <button
                  type="button"
                  onClick={() => setProfileMenuOpen((v) => !v)}
                  className="inline-flex h-8 items-center gap-2 rounded-full border border-[#24372E] bg-[#121E19] pl-1 pr-2.5 text-left transition-colors hover:bg-[#172720]"
                  aria-expanded={profileMenuOpen}
                  aria-haspopup="menu"
                  aria-label="Open profile menu"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#16C79A]/20 text-[11px] font-bold text-[#16C79A]">
                    {userInitial}
                  </span>
                  <span className="hidden max-w-[130px] truncate text-xs font-medium text-[#E7F0EA] sm:block">
                    {profile?.display_name || 'Profile'}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#66796F]" aria-hidden="true" />
                </button>

                {profileMenuOpen && (
                  <div
                    role="menu"
                    className="card-surface absolute right-0 mt-2 w-56 p-1.5 shadow-xl"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setProfileModal('family');
                      }}
                      className="flex min-h-[38px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#E7F0EA] hover:bg-[#172720]"
                    >
                      <Users className="h-4 w-4 text-[#16C79A]" aria-hidden="true" />
                      Family Profile
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setProfileModal('settings');
                      }}
                      className="flex min-h-[38px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#E7F0EA] hover:bg-[#172720]"
                    >
                      <Settings className="h-4 w-4 text-[#91A49A]" aria-hidden="true" />
                      Settings &amp; Privacy
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Tablet Compact Top Navigation Strip (640px - 1023px) */}
          <nav
            aria-label="Tablet navigation"
            className="hidden border-t border-[#24372E] bg-[#0B1411] px-4 py-1.5 sm:flex sm:gap-1.5 sm:overflow-x-auto lg:hidden"
          >
            {MAIN_TAB_CONFIG.map(({ tab, icon: Icon }) => {
              const active = activeTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
                    active
                      ? 'border border-[#1F3D31] bg-[#142921] text-[#16C79A]'
                      : 'text-[#91A49A] hover:bg-[#121E19] hover:text-[#E7F0EA]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{tab}</span>
                </button>
              );
            })}
          </nav>
        </header>

        {/* Active Dataset / Session & Input Selector Bar */}
        {household && (
          <AnalysisSessionBar
            sessions={analysisSessions}
            activeSession={activeSession}
            onActivateSession={handleActivateSession}
            onDeleteSession={handleDeleteSession}
            onCompareSessions={(ids) => api.compareAnalysisSessions(household.id, ids)}
            onOpenInputHub={() => openInputHub('choose')}
          />
        )}

        {/* Main Content */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 pb-28 sm:px-6 sm:pb-24 lg:px-7">
          {error && (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-[#E47777]/40 bg-[#E47777]/10 px-4 py-3 text-sm text-[#E47777]"
            >
              {error}
            </div>
          )}

          {loading ? (
            <div className="card-surface p-8 text-center text-sm text-[#91A49A]">Loading SpendWise AI...</div>
          ) : (
            household && (
              <>
                {activeTab === 'Home' && (
                  <HomeTab
                    summary={summary}
                    unifiedAnalysis={unifiedAnalysis}
                    recentTransactions={transactions}
                    onDeleteTransaction={handleDeleteTransactionOnHome}
                    onNavigate={setActiveTab}
                    onOpenForecasting={handleOpenForecasting}
                    onOpenInputHub={openInputHub}
                  />
                )}
                {activeTab === 'Money' && (
                  <MoneyTab
                    householdId={household.id}
                    members={household.members}
                    transactions={transactions}
                    bills={bills}
                    loans={loans}
                    ious={ious}
                    unifiedAnalysis={unifiedAnalysis}
                    onRefresh={refreshActive}
                    onOpenInputHub={openInputHub}
                  />
                )}
                {activeTab === 'Goals' && (
                  <GoalsTab
                    householdId={household.id}
                    goals={goals}
                    members={household.members}
                    availableMonthlyBalance={
                      unifiedAnalysis?.summary_compatible.cashflow.available_balance ||
                      summary?.cashflow.available_balance ||
                      0
                    }
                    onRefresh={refreshActive}
                  />
                )}
                {activeTab === 'Save & Benefits' && <SaveBenefitsTab householdId={household.id} />}
                {activeTab === 'Investments' && <InvestmentsTab householdId={household.id} />}
                {activeTab === 'Insights' && (
                  <InsightsTab
                    householdId={household.id}
                    summary={summary}
                    unifiedAnalysis={unifiedAnalysis}
                    goals={goals}
                    loans={loans}
                    onRunForecast={handleRunForecast}
                  />
                )}
              </>
            )
          )}
        </main>
      </div>

      {/* Mobile Compact Bottom Navigation Bar (< 640px) */}
      <nav
        aria-label="Mobile bottom navigation"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-6 border-t border-[#24372E] bg-[#0B1411] sm:hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        {MAIN_TAB_CONFIG.map(({ tab, shortLabel, icon: Icon }) => {
          const active = activeTab === tab;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              aria-label={tab}
              aria-current={active ? 'page' : undefined}
              className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-semibold transition-colors ${
                active ? 'text-[#16C79A]' : 'text-[#66796F]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="max-w-full truncate">{shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Global Floating AI Assistant (visible on all 6 main pages when drawer closed) */}
      <FloatingAIAssistant
        ref={floatingAiBtnRef}
        isOpen={chatOpen}
        onOpen={() => setChatOpen(true)}
      />

      {/* Existing ChatDrawer & Gemini Integration Reused Globally */}
      <ChatDrawer
        open={chatOpen}
        onClose={handleCloseChat}
        householdId={household?.id || null}
        activeSession={activeSession}
        geminiConfigured={Boolean(serviceStatus?.gemini_configured)}
        activePage={activeTab}
      />

      {household && (
        <CsvUploadModal
          open={inputHubOpen}
          initialMode={inputHubMode}
          householdId={household.id}
          onClose={() => setInputHubOpen(false)}
          onChooseManual={(tab) => setActiveTab(tab)}
          onApprovedAnalysis={async (unified) => {
            setUnifiedAnalysis(unified);
            await loadHouseholdWorkspace(household.id);
          }}
        />
      )}

      {profileModal && (
        <ProfileSettingsModal
          open={Boolean(profileModal)}
          initialView={profileModal}
          onClose={() => setProfileModal(null)}
          household={household}
          profile={profile}
          serviceStatus={serviceStatus}
          onRefresh={refreshActive}
          onSignOut={handleSignOut}
        />
      )}
    </div>
  );
}

export default App;
