import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LoginCallback } from '../../../components/auth/LoginCallback';

const mockUseLoginCallback = vi.fn();

vi.mock('../../../hooks/useLoginCallback', () => ({
  useLoginCallback: () => mockUseLoginCallback(),
}));

function renderCallback() {
  return render(
    <MemoryRouter>
      <LoginCallback />
    </MemoryRouter>,
  );
}

describe('LoginCallback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows a spinner while signing in', () => {
    mockUseLoginCallback.mockReturnValue({ error: null });
    renderCallback();
    expect(screen.getByText('Signing in...')).toBeInTheDocument();
    expect(screen.queryByText(/Sign-in Failed/i)).not.toBeInTheDocument();
  });

  it('shows the error when signing in fails', () => {
    mockUseLoginCallback.mockReturnValue({ error: 'Invalid authorization code' });
    renderCallback();
    expect(screen.getByText(/Sign-in Failed/i)).toBeInTheDocument();
    expect(screen.getByText(/Invalid authorization code/i)).toBeInTheDocument();
    expect(screen.queryByText('Signing in...')).not.toBeInTheDocument();
  });

  it('links back to the sign-in page on error', () => {
    mockUseLoginCallback.mockReturnValue({ error: 'Something went wrong' });
    renderCallback();
    expect(screen.getByRole('link', { name: /Back to Sign In/i })).toHaveAttribute('href', '/login');
  });
});
