import React, { useEffect, useState } from 'react';
import { Trash2, UserPlus, Users, X } from 'lucide-react';
import { api } from '../lib/api';
import type { Household, Profile, ServiceStatus } from '../types/finance';
import { ConfirmDialog } from './ConfirmDialog';

interface ProfileSettingsModalProps {
  open: boolean;
  initialView: 'family' | 'settings';
  onClose: () => void;
  household: Household | null;
  profile: Profile | null;
  serviceStatus: ServiceStatus | null;
  onRefresh: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export const ProfileSettingsModal: React.FC<ProfileSettingsModalProps> = ({
  open,
  initialView,
  onClose,
  household,
  profile,
  serviceStatus,
  onRefresh,
  onSignOut,
}) => {
  const [view, setView] = useState<'family' | 'settings'>(initialView);
  const [memberName, setMemberName] = useState('');
  const [relationship, setRelationship] = useState('Spouse');
  const [ageGroup, setAgeGroup] = useState<'adult' | 'child' | 'senior'>('adult');
  const [isEarner, setIsEarner] = useState(false);
  const [shareWithHousehold, setShareWithHousehold] = useState(true);

  const [houseName, setHouseName] = useState(household?.name || '');
  const [houseState, setHouseState] = useState(household?.state || '');
  const [consentStorage, setConsentStorage] = useState(profile?.consent_financial_storage ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmWipe, setConfirmWipe] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !busy) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  if (!open) return null;

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!household || !memberName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.addMember(household.id, {
        name: memberName.trim(),
        relationship,
        role: 'member',
        age_group: ageGroup,
        is_earner: isEarner,
        share_with_household: shareWithHousehold,
      });
      setMemberName('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add family member.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!household) return;
    setBusy(true);
    setError(null);
    try {
      await api.updateHousehold(household.id, {
        name: houseName.trim() || household.name,
        state: houseState.trim() || null,
      });
      await api.updateProfile({ consent_financial_storage: consentStorage });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update settings.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#000000]/70 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Family profile and settings"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#24372E] bg-[#121E19] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#24372E] px-6 py-4">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setView('family')}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                view === 'family'
                  ? 'border border-[#1F3D31] bg-[#142921] text-[#16C79A]'
                  : 'bg-[#172720] text-[#91A49A] hover:text-[#E7F0EA]'
              }`}
            >
              Family Profile
            </button>
            <button
              type="button"
              onClick={() => setView('settings')}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                view === 'settings'
                  ? 'border border-[#1F3D31] bg-[#142921] text-[#16C79A]'
                  : 'bg-[#172720] text-[#91A49A] hover:text-[#E7F0EA]'
              }`}
            >
              Settings & Privacy
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#91A49A] transition-colors hover:bg-[#172720] hover:text-[#E7F0EA]"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {error && (
            <div className="rounded-lg border border-[#E47777]/40 bg-[#E47777]/10 p-3 text-xs font-medium text-[#E47777]">
              {error}
            </div>
          )}

          {view === 'family' && household && (
            <>
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#1F3D31] bg-[#142921] text-[#16C79A]">
                    <Users className="h-4 w-4" />
                  </div>
                  <h3 className="text-sm font-semibold text-[#E7F0EA]">Household Members & Sharing Consent</h3>
                </div>
                <p className="text-xs text-[#91A49A]">
                  Private member finances are never mixed into shared household totals unless &quot;Include in shared totals&quot; is enabled.
                </p>
                <div className="space-y-2">
                  {household.members.map((m) => (
                    <div
                      key={m.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#24372E] bg-[#172720] p-3.5 text-sm"
                    >
                      <div>
                        <p className="font-semibold text-[#E7F0EA]">{m.name}</p>
                        <p className="text-xs text-[#91A49A]">
                          {m.relationship} · {m.age_group} · {m.role}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <label className="inline-flex items-center gap-1.5 text-xs text-[#91A49A]">
                          <input
                            type="checkbox"
                            checked={m.share_with_household}
                            className="accent-[#16C79A]"
                            onChange={async (e) => {
                              await api.updateMember(household.id, m.id, {
                                share_with_household: e.target.checked,
                              });
                              await onRefresh();
                            }}
                          />
                          Include in shared totals
                        </label>
                        {m.role !== 'organizer' && (
                          <button
                            type="button"
                            onClick={async () => {
                              await api.deleteMember(household.id, m.id);
                              await onRefresh();
                            }}
                            className="text-xs font-medium text-[#E47777] hover:underline"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <form onSubmit={handleAddMember} className="space-y-3 rounded-xl border border-[#24372E] bg-[#172720] p-4">
                <h4 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#E7F0EA]">
                  <UserPlus className="h-4 w-4 text-[#16C79A]" />
                  Add Family Member
                </h4>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <input
                    className="input-field"
                    required
                    placeholder="Full name"
                    value={memberName}
                    onChange={(e) => setMemberName(e.target.value)}
                  />
                  <input
                    className="input-field"
                    placeholder="Relationship (e.g. Father)"
                    value={relationship}
                    onChange={(e) => setRelationship(e.target.value)}
                  />
                  <select
                    className="input-field"
                    value={ageGroup}
                    onChange={(e) => setAgeGroup(e.target.value as 'adult' | 'child' | 'senior')}
                  >
                    <option value="adult">Adult</option>
                    <option value="senior">Senior Citizen (60+)</option>
                    <option value="child">Child</option>
                  </select>
                </div>
                <div className="flex flex-wrap gap-4 text-xs text-[#91A49A]">
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={isEarner}
                      className="accent-[#16C79A]"
                      onChange={(e) => setIsEarner(e.target.checked)}
                    />
                    Income earner
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={shareWithHousehold}
                      className="accent-[#16C79A]"
                      onChange={(e) => setShareWithHousehold(e.target.checked)}
                    />
                    Share entries with household totals
                  </label>
                </div>
                <button type="submit" disabled={busy} className="btn-primary px-4 py-2 text-xs">
                  Add Member
                </button>
              </form>
            </>
          )}

          {view === 'settings' && household && (
            <div className="space-y-5">
              <form onSubmit={handleSaveSettings} className="space-y-3">
                <h3 className="text-sm font-semibold text-[#E7F0EA]">Household & Consent Settings</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#91A49A]">Household Name</label>
                    <input className="input-field" value={houseName} onChange={(e) => setHouseName(e.target.value)} />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#91A49A]">State / UT (for schemes)</label>
                    <input className="input-field" value={houseState} onChange={(e) => setHouseState(e.target.value)} />
                  </div>
                </div>
                <label className="inline-flex items-start gap-2 rounded-lg border border-[#24372E] bg-[#172720] p-3.5 text-xs text-[#91A49A]">
                  <input
                    type="checkbox"
                    checked={consentStorage}
                    onChange={(e) => setConsentStorage(e.target.checked)}
                    className="mt-0.5 accent-[#16C79A]"
                  />
                  <span>
                    I consent to storing my household financial entries (excluding Aadhaar, PAN, PINs, or passwords, which
                    SpendWise AI never collects).
                  </span>
                </label>
                <button type="submit" disabled={busy} className="btn-primary px-4 py-2 text-xs">
                  Save Settings
                </button>
              </form>

              {serviceStatus && (
                <div className="space-y-1 rounded-lg border border-[#24372E] bg-[#172720] p-4 text-xs text-[#91A49A]">
                  <p className="font-semibold text-[#E7F0EA]">Connected Services Status</p>
                  <p>Supabase Auth & DB: {serviceStatus.supabase_configured ? 'Configured' : 'Demo Mode (Local)'}</p>
                  <p>Gemini AI Backend: {serviceStatus.gemini_configured ? 'Configured' : 'Not Configured (Deterministic Fallback)'}</p>
                  <p>Live Market/Rate Feed: Not Connected</p>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#24372E] pt-4">
                <button
                  type="button"
                  onClick={() => setConfirmWipe(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E47777]/40 bg-[#E47777]/10 px-3.5 py-2 text-xs font-semibold text-[#E47777] transition-colors hover:bg-[#E47777]/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear All Household Financial Data
                </button>
                <button type="button" onClick={onSignOut} className="btn-secondary px-4 py-2 text-xs">
                  Sign Out / Switch Mode
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmWipe}
        title="Clear All Household Financial Data?"
        message="This deletes all transactions, bills, loans, IOUs, goals, and chat history in this household."
        confirmLabel="Clear Data"
        loading={busy}
        onConfirm={async () => {
          if (!household) return;
          setBusy(true);
          try {
            await api.deleteAllHouseholdData(household.id);
            setConfirmWipe(false);
            await onRefresh();
          } finally {
            setBusy(false);
          }
        }}
        onCancel={() => setConfirmWipe(false)}
      />
    </div>
  );
};
