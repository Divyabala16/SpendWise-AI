import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Compass,
  LayoutDashboard,
  LineChart,
  PiggyBank,
  Settings,
  Target,
  User,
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
  { tab: 'Home', shortLabel: 'Home', subtitle: 'Overview of your household money this month', icon: LayoutDashboard },
  { tab: 'Money', shortLabel: 'Money', subtitle: 'Track income, spending, bills, loans, and family IOUs', icon: Wallet },
  { tab: 'Goals', shortLabel: 'Goals', subtitle: 'Plan savings targets and compare buying options', icon: Target },
  {
    tab: 'Save & Benefits',
    shortLabel: 'Save',
    subtitle: 'Review potential savings and official government schemes',
    icon: PiggyBank,
  },
  {
    tab: 'Investments',
    shortLabel: 'Invest',
    subtitle: 'Understand Indian investment options and risk levels',
    icon: Compass,
  },
  {
    tab: 'Insights',
    shortLabel: 'Insights',
    subtitle: 'Explore trends, stability, and future projections',
    icon: LineChart,
  },
];

export function App() {
  const [activeTab, setActiveTab] = useState<MainTab>('Home');
  const [scrollToForecast, setScrollToForecast] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [profileModal, setProfileModal] = useState<'family' | 'settings' | null>(null);
  const [chatOpen, setChatOpen] = useState(false);

  const profileMenuRef = useRef<HTMLDivElement | null>(null);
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

  // Accessible outside-click and Escape key handling for profile dropdown
  useEffect(() => {
    if (!profileMenuOpen) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(ev.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [profileMenuOpen]);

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
      <div className="flex min-h-screen items-center justify-center bg-[#F7F9FC] p-4">
        <div className="card-surface w-full max-w-md space-y-4 p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#0F7A55] text-sm font-bold text-[#FFFFFF]">
              SW
            </div>
            <div>
              <h1 className="text-xl font-bold text-[#0B1F3A]">SpendWise AI</h1>
              <p className="text-sm text-[#42546D]">Household Finance Workspace</p>
            </div>
          </div>
          <p className="text-sm text-[#42546D]">
            Sign in with your Supabase household account. We never collect Aadhaar, PAN, UPI PINs, or card numbers.
          </p>
          {error && (
            <div role="alert" className="rounded-lg border border-[#B91C1C] bg-[#FFFFFF] p-3 text-sm text-[#B91C1C]">
              {error}
            </div>
          )}
          {authMsg && (
            <div role="status" className="rounded-lg border border-[#0F7A55] bg-[#FFFFFF] p-3 text-sm text-[#0F7A55]">
              {authMsg}
            </div>
          )}
          <form onSubmit={handleSupabaseAuth} className="space-y-3">
            <div>
              <label htmlFor="auth-email" className="mb-1 block text-sm font-medium text-[#0B1F3A]">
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
              <label htmlFor="auth-password" className="mb-1 block text-sm font-medium text-[#0B1F3A]">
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
            <button type="submit" className="btn-primary w-full py-2.5 text-base">
              {authMode === 'signin' ? 'Sign In' : 'Create Account'}
            </button>
          </form>
          <button
            type="button"
            onClick={() => setAuthMode(authMode === 'signin' ? 'signup' : 'signin')}
            className="min-h-[44px] text-sm font-semibold text-[#0F7A55] underline"
          >
            {authMode === 'signin' ? 'Need an account? Sign up' : 'Already have an account? Sign in'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-[#F7F9FC] text-[#0B1F3A]">
      {/* Desktop Left Sidebar */}
      <aside
        aria-label="Workspace sidebar"
        className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col lg:justify-between lg:border-r lg:border-[#DCE3EE] lg:bg-[#FFFFFF]"
      >
        <div className="space-y-6 p-5">
          <button
            type="button"
            onClick={() => setActiveTab('Home')}
            className="flex min-h-[44px] w-full items-center gap-3 rounded-lg text-left"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0F7A55] text-sm font-bold text-[#FFFFFF]">
              SW
            </div>
            <div>
              <span className="block text-base font-bold leading-tight text-[#0B1F3A]">SpendWise AI</span>
              <span className="block text-xs text-[#42546D]">Household Finance</span>
            </div>
          </button>

          <nav aria-label="Main navigation" className="space-y-1.5">
            {MAIN_TAB_CONFIG.map(({ tab, icon: Icon }) => {
              const active = activeTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-left text-sm font-semibold transition-colors ${
                    active
                      ? 'bg-[#0F7A55] text-[#FFFFFF]'
                      : 'text-[#0B1F3A] hover:bg-[#F7F9FC]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{tab}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="border-t border-[#DCE3EE] p-4 text-xs text-[#42546D]">
          <p className="font-semibold text-[#0B1F3A]">
            {activeSession?.data_source === 'csv_upload' ? 'Uploaded CSV Active' : 'Manual Household Ledger'}
          </p>
          <p className="mt-0.5 truncate">{activeSession?.session_name || 'Manual Household Ledger'}</p>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Simple Top Header */}
        <header className="sticky top-0 z-30 border-b border-[#DCE3EE] bg-[#FFFFFF]">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              {/* Mobile/Tablet Brand Mark */}
              <button
                type="button"
                onClick={() => setActiveTab('Home')}
                className="flex min-h-[44px] shrink-0 items-center gap-2 lg:hidden"
                aria-label="Go to SpendWise AI Home"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0F7A55] text-xs font-bold text-[#FFFFFF]">
                  SW
                </div>
                <span className="text-base font-bold text-[#0B1F3A] sm:hidden">SpendWise AI</span>
              </button>

              {/* Current Section Title */}
              <div className="hidden min-w-0 sm:block">
                <h1 className="truncate text-lg font-bold leading-tight text-[#0B1F3A]">{currentTabMeta.tab}</h1>
                <p className="truncate text-xs text-[#42546D]">{currentTabMeta.subtitle}</p>
              </div>
            </div>

            {/* Right Controls: Profile Menu (Family Profile & Settings live here) */}
            <div className="flex shrink-0 items-center gap-2">
              <div className="relative" ref={profileMenuRef}>
                <button
                  type="button"
                  onClick={() => setProfileMenuOpen((v) => !v)}
                  className="btn-secondary inline-flex items-center gap-1.5 px-2.5 py-2 text-xs sm:gap-2 sm:px-3 sm:text-sm"
                  aria-expanded={profileMenuOpen}
                  aria-haspopup="menu"
                  aria-label="Open profile menu"
                >
                  <User className="h-4 w-4 shrink-0 text-[#0F7A55]" aria-hidden="true" />
                  <span className="max-w-[88px] truncate sm:max-w-[160px]">{profile?.display_name || 'Profile'}</span>
                  <ChevronDown className="h-4 w-4 shrink-0 text-[#42546D]" aria-hidden="true" />
                </button>

                {profileMenuOpen && (
                  <div
                    role="menu"
                    className="card-surface absolute right-0 mt-2 w-56 p-1.5 shadow-lg"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setProfileModal('family');
                      }}
                      className="flex min-h-[44px] w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm font-medium text-[#0B1F3A] hover:bg-[#F7F9FC]"
                    >
                      <Users className="h-4 w-4 text-[#0F7A55]" aria-hidden="true" />
                      Family Profile
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setProfileModal('settings');
                      }}
                      className="flex min-h-[44px] w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm font-medium text-[#0B1F3A] hover:bg-[#F7F9FC]"
                    >
                      <Settings className="h-4 w-4 text-[#0B1F3A]" aria-hidden="true" />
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
            className="hidden border-t border-[#DCE3EE] bg-[#F7F9FC] px-4 py-1.5 sm:flex sm:gap-1.5 sm:overflow-x-auto lg:hidden"
          >
            {MAIN_TAB_CONFIG.map(({ tab, icon: Icon }) => {
              const active = activeTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[#0F7A55] text-[#FFFFFF]'
                      : 'bg-[#FFFFFF] text-[#0B1F3A] border border-[#DCE3EE] hover:bg-[#F7F9FC]'
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span>{tab}</span>
                </button>
              );
            })}
          </nav>
        </header>

        {/* Status Banner (Demo Mode / Unconfigured External Services) */}
        {serviceStatus && (serviceStatus.demo_mode || !serviceStatus.gemini_configured) && (
          <div className="border-b border-[#DCE3EE] bg-[#FFFFFF]">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs text-[#42546D] sm:px-6 lg:px-8">
              <span>
                <strong className="text-[#0B1F3A]">Status:</strong> {serviceStatus.message}
              </span>
              <span>Live market rate feeds: Not connected</span>
            </div>
          </div>
        )}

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
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-24 sm:px-6 sm:pb-10 lg:px-8">
          {error && (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-[#B91C1C] bg-[#FFFFFF] px-4 py-3 text-sm text-[#B91C1C]"
            >
              {error}
            </div>
          )}

          {loading ? (
            <div className="card-surface p-8 text-center text-base text-[#0B1F3A]">Loading SpendWise AI...</div>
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
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-6 border-t border-[#DCE3EE] bg-[#FFFFFF] sm:hidden"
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
                active ? 'text-[#0F7A55]' : 'text-[#42546D]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full">{shortLabel}</span>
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
