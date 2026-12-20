import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LoginPage } from '../../../components/auth/LoginPage';

const mockLogin = vi.fn();
let mockAuthState = { isAuthenticated: false, isLoading: false };

vi.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({ login: mockLogin, ...mockAuthState }),
}));

function renderLogin(state?: unknown) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: '/login', state }]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/" element={<div>home</div>} />
        <Route path="/canvas/:id" element={<div>canvas</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('LoginPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState = { isAuthenticated: false, isLoading: false };
    mockLogin.mockResolvedValue(undefined);
  });

  it('offers signing in, the KIT login and signing up, but no password form', () => {
    renderLogin();
    expect(screen.getByRole('button', { name: 'Sign In' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Log in with KIT account/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign Up' })).toBeInTheDocument();
    expect(screen.queryByLabelText(/password/i)).not.toBeInTheDocument();
  });

  it('sends the user to Keycloak and back to the start page', async () => {
    renderLogin();
    await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    expect(mockLogin).toHaveBeenCalledWith({ returnTo: '/' });
  });

  it('returns to the page the user came from', async () => {
    renderLogin({ from: { pathname: '/canvas/5', search: '?tab=1', hash: '#x' } });
    await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    expect(mockLogin).toHaveBeenCalledWith({ returnTo: '/canvas/5?tab=1#x' });
  });

  it('does not return to an address outside the app', async () => {
    renderLogin({ from: { pathname: '//evil.example/' } });
    await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    expect(mockLogin).toHaveBeenCalledWith({ returnTo: '/' });
  });

  it('goes straight to the KIT login', async () => {
    renderLogin();
    await userEvent.click(screen.getByRole('button', { name: /Log in with KIT account/ }));
    expect(mockLogin).toHaveBeenCalledWith({ idpHint: 'kit', returnTo: '/' });
  });

  it('opens the sign-up page', async () => {
    renderLogin();
    await userEvent.click(screen.getByRole('button', { name: 'Sign Up' }));
    expect(mockLogin).toHaveBeenCalledWith({ register: true, returnTo: '/' });
  });

  it('disables the buttons while the browser leaves for Keycloak', async () => {
    mockLogin.mockReturnValue(new Promise(() => {}));
    renderLogin();
    await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    expect(screen.getByRole('button', { name: 'Opening sign-in...' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Log in with KIT account/ })).toBeDisabled();
  });

  it('enables the buttons again when the browser restores the page on Back', async () => {
    mockLogin.mockResolvedValue(undefined);
    renderLogin();
    await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    expect(screen.getByRole('button', { name: 'Opening sign-in...' })).toBeDisabled();

    act(() => {
      const restored = new Event('pageshow') as PageTransitionEvent;
      Object.defineProperty(restored, 'persisted', { value: true });
      globalThis.dispatchEvent(restored);
    });

    expect(screen.getByRole('button', { name: 'Sign In' })).toBeEnabled();
  });

  it('ignores a normal page load', async () => {
    mockLogin.mockResolvedValue(undefined);
    renderLogin();
    await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));

    act(() => {
      const loaded = new Event('pageshow') as PageTransitionEvent;
      Object.defineProperty(loaded, 'persisted', { value: false });
      globalThis.dispatchEvent(loaded);
    });

    expect(screen.getByRole('button', { name: 'Opening sign-in...' })).toBeDisabled();
  });

  it('shows why the sign-in page could not open and lets the user try again', async () => {
    mockLogin.mockRejectedValue(new Error('Signing in needs a secure connection.'));
    renderLogin();
    await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    expect(await screen.findByText(/Signing in needs a secure connection/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign In' })).toBeEnabled();
  });

  it('shows a generic message for errors without a message', async () => {
    mockLogin.mockRejectedValue('nope');
    renderLogin();
    await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    expect(await screen.findByText(/Unable to open the sign-in page/)).toBeInTheDocument();
  });

  it('skips the page for a signed-in user', async () => {
    mockAuthState = { isAuthenticated: true, isLoading: false };
    renderLogin({ from: { pathname: '/canvas/5' } });
    await waitFor(() => expect(screen.getByText('canvas')).toBeInTheDocument());
  });
});
