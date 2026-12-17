import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { update, single, from, onChanged, toastError } = vi.hoisted(() => ({
  update: vi.fn(), single: vi.fn(), from: vi.fn(), onChanged: vi.fn(), toastError: vi.fn(),
}));
vi.mock('@/i18n/tr', () => ({ trs: (s: string) => s }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ profile: { id: 'manager' } }) }));
vi.mock('sonner', () => ({ toast: { error: toastError, success: vi.fn() } }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from } }));
vi.mock('@/components/leaderboards/AddCupParticipantsDialog', () => ({ AddCupParticipantsDialog: () => null }));
vi.mock('@/components/leaderboards/PasteRosterDialog', () => ({ PasteRosterDialog: () => null }));
vi.mock('@/components/leaderboards/MultiDayTeamsSection', () => ({ MultiDayTeamsSection: () => null }));
import { MultiDayRosterTab, type RosterParticipant } from '@/components/leaderboards/MultiDayRosterTab';

const registered: RosterParticipant = { id: 'participant', profile_id: 'player', guest_name: null,
  display_name: 'Jugador Registrado', initials: 'JR', avatar_color: '#006747', handicap_for_leaderboard: 12 };
afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  single.mockResolvedValue({ data: { id: 'participant' }, error: null });
  const chain = { eq: vi.fn(() => chain), select: vi.fn(() => chain), single };
  update.mockReturnValue(chain);
  from.mockReturnValue({ update });
});
function open(participant = registered, canEdit = true) {
  render(<MultiDayRosterTab leaderboardId="tournament" participants={[participant]}
    initialsMap={new Map()} canEdit={canEdit} onChanged={onChanged} />);
  if (canEdit) fireEvent.click(screen.getByRole('button', { name: `Editar jugador ${participant.display_name}` }));
}
describe('Tournament roster handicap edits', () => {
  it('lets a manager change registered tournament HCP without changing profile or guest identity', async () => {
    open();
    expect(screen.queryByLabelText('Nombre')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('HCP del torneo'), { target: { value: '18' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledOnce());
    expect(from).toHaveBeenCalledExactlyOnceWith('leaderboard_participants');
    expect(update).toHaveBeenCalledExactlyOnceWith({ handicap_for_leaderboard: 18, match_handicap: 18 });
  });
  it('keeps guest HCP editable without renaming the guest', async () => {
    open({ ...registered, profile_id: null, guest_name: registered.display_name });
    fireEvent.change(screen.getByLabelText('HCP del torneo'), { target: { value: '9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledOnce());
    expect(update).toHaveBeenCalledWith({ handicap_for_leaderboard: 9, match_handicap: 9 });
  });
  it('leaves non-managers read-only', () => {
    open(registered, false);
    expect(screen.queryByRole('button', { name: /Editar jugador/ })).not.toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();
  });
  it.each(['', '-1', '55'])('rejects invalid HCP %s', (value) => {
    open();
    fireEvent.change(screen.getByLabelText('HCP del torneo'), { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(update).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith('El HCP debe estar entre 0 y 54');
  });
  it('does not claim success if persistence is denied', async () => {
    single.mockResolvedValue({ data: null, error: { message: 'not allowed' } });
    open();
    fireEvent.change(screen.getByLabelText('HCP del torneo'), { target: { value: '18' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Error: not allowed'));
    expect(onChanged).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
it('labels a reused ghost profile as Invitado, not Registrado', () => {
  open({ ...registered, display_name: 'El Capi', is_guest: true }, false);
  const row = screen.getByTestId('roster-row');
  expect(row).toHaveTextContent('El Capi');
  expect(row).toHaveTextContent('Invitado');
  expect(row).not.toHaveTextContent('Registrado');
});
