import React, { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  ChevronDown,
  Compass,
  LayoutDashboard,
  LineChart,
  Menu,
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

const MAIN_TAB_CONFIG: Array<{ tab: MainTab; icon: React.ComponentType<{ className?: string }> }> = [
  { tab: 'Home', icon: LayoutDashboard },
  { tab: 'Money', icon: Wallet },
  { tab: 'Goals', icon: Target },
  { tab: 'Save & Benefits', icon: PiggyBank },
  { tab: 'Investments', icon: Compass },
  { tab: 'Insights', icon: LineChart },
];

export function App() {
  const [activeTab, setActiveTab] = useState<MainTab>('Home');
  const [scrollToForecast, setScrollToForecast] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [profileModal, setProfileModal] = useState<'family' | 'settings' | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [queuedChatPrompt, setQueuedChatPrompt] = useState<string | null>(null);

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

  const handleOpenChat = (initialPrompt?: string) => {
    if (initialPrompt && initialPrompt.trim()) {
      setQueuedChatPrompt(initialPrompt.trim());
    }
    setChatOpen(true);
  };

  const handleOpenForecasting = () => {
    setActiveTab('Insights');
    setScrollToForecast(true);
  };

  const activeSession = unifiedAnalysis?.session || analysisSessions.find((s) => s.is_active) || null;

  if (needsAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F5F7FB] p-4">
        <div className="card-surface w-full max-w-md space-y-4 p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#4F46E5] to-[#059669] text-sm font-bold text-white">
              SW
            </div>
            <div>
              <h1 className="text-xl font-bold text-[#0F172A]">SpendWise AI</h1>
              <p className="text-xs text-[#475569]">Household Finance Workspace</p>
            </div>
          </div>
          <p className="text-xs text-[#475569]">
            Sign in with your Supabase household account. We never store Aadhaar, PAN, UPI PINs, or card numbers.
          </p>
          {error && (
            <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#DC2626]">{error}</div>
          )}
          {authMsg && (
            <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-3 text-xs text-[#059669]">{authMsg}</div>
          )}
          <form onSubmit={handleSupabaseAuth} className="space-y-3">
            <input
              type="email"
              required
              className="input-field"
              placeholder="Email address"
              value={authEmail}
              onChange={(e) => setAuthEmail(e.target.value)}
            />
            <input
              type="password"
              required
              className="input-field"
              placeholder="Password"
              value={authPassword}
              onChange={(e) => setAuthPassword(e.target.value)}
            />
            <button type="submit" className="btn-indigo w-full py-2.5 text-sm">
              {authMode === 'signin' ? 'Sign In' : 'Create Account'}
            </button>
          </form>
          <button
            type="button"
            onClick={() => setAuthMode(authMode === 'signin' ? 'signup' : 'signin')}
            className="text-xs font-semibold text-[#4F46E5] underline"
          >
            {authMode === 'signin' ? 'Need an account? Sign up' : 'Already have an account? Sign in'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F5F7FB] text-[#0F172A]">
      {/* Top Horizontal Navigation */}
      <header className="sticky top-0 z-30 border-b border-[#E2E8F0] bg-[#FFFFFF]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          {/* Brand */}
          <button
            type="button"
            onClick={() => setActiveTab('Home')}
            className="flex items-center gap-2.5 text-left"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#4F46E5] to-[#059669] text-sm font-bold text-white shadow-sm">
              SW
            </div>
            <div>
              <h1 className="text-base font-bold leading-tight text-[#0F172A]">SpendWise AI</h1>
              <p className="text-[11px] font-medium text-[#64748B]">Indian Household Finance</p>
            </div>
          </button>

          {/* Desktop Segmented Horizontal Tabs */}
          <nav
            className="hidden items-center gap-1 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] p-1 lg:flex"
            aria-label="Main navigation"
          >
            {MAIN_TAB_CONFIG.map(({ tab, icon: Icon }) => {
              const active = activeTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'bg-[#4F46E5] text-white shadow-sm'
                      : 'text-[#475569] hover:bg-[#FFFFFF] hover:text-[#0F172A]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab}</span>
                </button>
              );
            })}
          </nav>

          {/* Right Actions: Ask AI + Profile Menu */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleOpenChat()}
              className="btn-indigo inline-flex items-center gap-1.5 px-3 py-1.5 text-xs shadow-sm"
            >
              <Bot className="h-4 w-4" />
              <span className="hidden sm:inline">Ask AI</span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setProfileMenuOpen((v) => !v)}
                className="flex items-center gap-1.5 rounded-full border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#0F172A] transition hover:bg-[#F8FAFC]"
                aria-expanded={profileMenuOpen}
                aria-label="Open profile menu"
              >
                <User className="h-3.5 w-3.5 text-[#4F46E5]" />
                <span className="hidden sm:inline">{profile?.display_name || 'Profile'}</span>
                <ChevronDown className="h-3.5 w-3.5 text-[#64748B]" />
              </button>

              {profileMenuOpen && (
                <div className="card-surface absolute right-0 mt-2 w-52 p-1.5 shadow-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      setProfileModal('family');
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#0F172A] hover:bg-[#F5F7FB]"
                  >
                    <Users className="h-4 w-4 text-[#059669]" />
                    Family Profile
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      setProfileModal('settings');
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#0F172A] hover:bg-[#F5F7FB]"
                  >
                    <Settings className="h-4 w-4 text-[#4F46E5]" />
                    Settings &amp; Privacy
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="rounded-lg border border-[#E2E8F0] p-2 text-[#0F172A] lg:hidden"
              aria-label="Toggle navigation menu"
            >
              <Menu className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Tablet / Mobile Horizontal Scrollable Tab Strip (always smooth & accessible on smaller viewports) */}
        <div className="border-t border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2 lg:hidden">
          <nav
            aria-label="Horizontal navigation"
            className="no-scrollbar flex items-center gap-1.5 overflow-x-auto scroll-smooth"
          >
            {MAIN_TAB_CONFIG.map(({ tab, icon: Icon }) => {
              const active = activeTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                    active ? 'bg-[#4F46E5] text-white' : 'bg-[#FFFFFF] text-[#475569] ring-1 ring-[#E2E8F0]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Mobile Quick Grid Drawer */}
        {mobileMenuOpen && (
          <div className="border-t border-[#E2E8F0] bg-[#FFFFFF] px-4 py-3 lg:hidden">
            <div className="grid grid-cols-2 gap-2">
              {MAIN_TAB_CONFIG.map(({ tab }) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab);
                    setMobileMenuOpen(false);
                  }}
                  className={`rounded-xl px-3 py-2 text-left text-xs font-semibold ${
                    activeTab === tab ? 'bg-[#4F46E5] text-white' : 'bg-[#F5F7FB] text-[#0F172A]'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>
        )}
      </header>

      {/* Status Banner (Demo Mode / Unconfigured External Services) */}
      {serviceStatus && (serviceStatus.demo_mode || !serviceStatus.gemini_configured) && (
        <div className="border-b border-[#E2E8F0] bg-[#F8FAFC]">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-1.5 text-[11px] text-[#475569] sm:px-6">
            <span>
              <strong className="text-[#0F172A]">Status:</strong> {serviceStatus.message}
            </span>
            <span className="text-[#64748B]">Live market rate feeds: Not connected</span>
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
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {error && (
          <div className="mb-4 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#DC2626]">
            {error}
          </div>
        )}

        {loading ? (
          <div className="card-surface p-8 text-center text-sm text-[#475569]">Loading SpendWise AI...</div>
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
                  onOpenChat={handleOpenChat}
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
                  onRefresh={refreshActive}
                />
              )}
              {activeTab === 'Goals' && (
                <GoalsTab
                  householdId={household.id}
                  goals={goals}
                  members={household.members}
                  availableMonthlyBalance={
                    unifiedAnalysis?.summary_compatible.cashflow.available_balance || summary?.cashflow.available_balance || 0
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

      <ChatDrawer
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        householdId={household?.id || null}
        activeSession={activeSession}
        geminiConfigured={Boolean(serviceStatus?.gemini_configured)}
        queuedPrompt={queuedChatPrompt}
        onConsumeQueuedPrompt={() => setQueuedChatPrompt(null)}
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
