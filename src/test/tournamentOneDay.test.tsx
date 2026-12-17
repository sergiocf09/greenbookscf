import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { createEvent, update, upsert, toastError } = vi.hoisted(() => ({
  createEvent: vi.fn(), update: vi.fn(), upsert: vi.fn(), toastError: vi.fn(),
}));
vi.mock('@/i18n/tr', () => ({ trs: (s: string) => s }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ profile: { id: 'creator' } }) }));
vi.mock('@/hooks/useLeaderboards', () => ({ useLeaderboards: () => ({
  events: [], loading: false, createEvent, joinByCode: vi.fn(), fetchEvents: vi.fn(),
}) }));
vi.mock('sonner', () => ({ toast: { error: toastError, success: vi.fn() } }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  rpc: vi.fn().mockResolvedValue({ data: false, error: null }),
  from: () => ({
    select: () => ({ eq: () => Promise.resolve({ data: [], count: 0 }) }),
    upsert: (rows: unknown) => { upsert(rows); return Promise.resolve({ error: null }); },
    update: (value: unknown) => { update(value); return { eq: () => Promise.resolve({ error: null }) }; },
  }),
} }));
vi.mock('@/components/leaderboards/CreateTeamsCupDialog', () => ({ CreateTeamsCupDialog: () => null }));
vi.mock('@/components/leaderboards/CreateLeagueDialog', () => ({ CreateLeagueDialog: () => null }));
vi.mock('@/components/leaderboards/EditLeagueConfigDialog', () => ({ EditLeagueConfigDialog: () => null }));
vi.mock('@/components/leaderboards/EditLeaderboardConfigDialog', () => ({ EditLeaderboardConfigDialog: () => null }));
import { LeaderboardsInlineView } from '@/components/leaderboards/LeaderboardsInlineView';
import { EditMultiDayConfigDialog } from '@/components/leaderboards/EditMultiDayConfigDialog';

afterEach(cleanup);
beforeEach(() => { vi.clearAllMocks(); createEvent.mockResolvedValue({ id: 'new-tournament' }); });

function openTournament() {
  render(<LeaderboardsInlineView onNavigateToDetail={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Crear Leaderboard' }));
  fireEvent.click(screen.getByRole('button', { name: 'Torneo Jugadores, equipos, grupos de juego y premios' }));
  fireEvent.change(screen.getByPlaceholderText('Ej: Copa de Verano'), { target: { value: 'Un día' } });
}

describe('One-day tournament configuration', () => {
  it('creates one day with teams using the existing multi_day format', async () => {
    openTournament();
    fireEvent.click(screen.getByRole('switch', { name: 'Competencia por equipos' }));
    fireEvent.click(screen.getByRole('radio', { name: '3' }));
    fireEvent.click(screen.getByRole('button', { name: 'Crear torneo' }));
    await waitFor(() => expect(createEvent).toHaveBeenCalledOnce());
    const params = createEvent.mock.calls[0][0];
    expect(params.competition_type).toBe('multi_day');
    expect(params.rules_json.days).toHaveLength(1);
    expect(params.start_date).toBe(params.end_date);
    expect(params.rules_json.team_config).toEqual({ enabled: true, team_size: 3 });
    // By default the creator plays: they are added to the roster.
    await waitFor(() => expect(upsert).toHaveBeenCalledOnce());
    expect(upsert.mock.calls[0][0][0]).toMatchObject({ leaderboard_id: 'new-tournament', profile_id: 'creator' });
  });
  it('a creator who will not play is left out of the roster', async () => {
    const onNav = vi.fn();
    render(<LeaderboardsInlineView onNavigateToDetail={onNav} />);
    fireEvent.click(screen.getByRole('button', { name: 'Crear Leaderboard' }));
    fireEvent.click(screen.getByRole('button', { name: 'Torneo Jugadores, equipos, grupos de juego y premios' }));
    fireEvent.change(screen.getByPlaceholderText('Ej: Copa de Verano'), { target: { value: 'Sin jugar' } });
    fireEvent.click(screen.getByRole('switch', { name: 'Voy a jugar en este torneo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Crear torneo' }));
    await waitFor(() => expect(onNav).toHaveBeenCalled());
    expect(upsert).not.toHaveBeenCalled();
  });
  it('does not allow creation without a dated day', () => {
    openTournament();
    const date = screen.getByRole('dialog').querySelector('input[type="date"]')!;
    fireEvent.change(date, { target: { value: '' } });
    expect(screen.getByRole('button', { name: 'Crear torneo' })).toBeDisabled();
    expect(createEvent).not.toHaveBeenCalled();
  });
  it('allows removing an added day and keeps the last day', () => {
    openTournament();
    fireEvent.click(screen.getByRole('button', { name: 'Agregar día' }));
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar día 2' }));
    expect(screen.queryByRole('button', { name: /Eliminar día/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Crear torneo' })).toBeEnabled();
  });
  it('saves an existing single-day tournament without changing its format', async () => {
    render(<EditMultiDayConfigDialog open onOpenChange={vi.fn()} event={{
      id: 'existing', name: 'Un día', scoring_modes: ['gross', 'net'],
      rules_json: { days: [{ day_number: 1, date: '2026-12-17' }], aggregation: 'sum' },
    }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(update).toHaveBeenCalledOnce());
    expect(update.mock.calls[0][0].rules_json.days).toEqual([{ day_number: 1, date: '2026-12-17', label: undefined }]);
    expect(screen.getByRole('button', { name: 'Eliminar día 1' })).toBeDisabled();
    expect(toastError).not.toHaveBeenCalled();
  });
});
