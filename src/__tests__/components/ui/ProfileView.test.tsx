import type { Mock } from 'vitest';
import React from 'react';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { ProfileView } from '../../../components/ui/ProfileView';
import { apiService } from '../../../services/api';
import { User } from '../../../services/auth';

// ── mocks ─────────────────────────────────────────────────────────────────────

vi.mock('../../../services/api', () => ({
  apiService: {
    getUserInfo: vi.fn(),
    updateUserName: vi.fn(),
  },
}));

const mockStartPasswordChange = vi.fn();
vi.mock('../../../services/auth', () => ({
  startPasswordChange: () => mockStartPasswordChange(),
}));

// ── fixtures ──────────────────────────────────────────────────────────────────

const mockUser: User = {
  id: '42',
  username: 'maxoesterle',
  email: 'max@kit.edu',
  givenName: 'Max',
  familyName: 'Oesterle',
  emailVerified: true,
};

const profileData = {
  id: 42,
  email: 'max@kit.edu',
  firstName: 'Max',
  lastName: 'Oesterle',
  verified: true,
};

type UserInfoResponse = { data: typeof profileData; message: null };

let resolveUserInfo: ((value: UserInfoResponse) => void) | undefined;
let rejectUserInfo: ((reason?: unknown) => void) | undefined;

async function settleUserInfo(data: typeof profileData = profileData) {
  await act(async () => {
    resolveUserInfo?.({ data, message: null });
    await Promise.resolve();
  });
}

async function rejectUserInfoLoad(reason: unknown = new Error('Network error')) {
  await act(async () => {
    rejectUserInfo?.(reason);
    await Promise.resolve();
  });
}

async function renderProfileView(
  user: User | null = mockUser,
  props: { onNameSaved?: () => void } = {},
) {
  render(<ProfileView user={user} {...props} />);
  await settleUserInfo();
  if (user) {
    expect(screen.getAllByText('max@kit.edu').length).toBeGreaterThan(0);
  }
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe('ProfileView', () => {
  beforeEach(() => {
    (apiService.getUserInfo as Mock).mockImplementation(
      () => new Promise((resolve, reject) => {
        resolveUserInfo = resolve;
        rejectUserInfo = reject;
      }),
    );
    (apiService.updateUserName as Mock).mockResolvedValue({ message: 'User updated successfully' });
  });

  afterEach(() => vi.clearAllMocks());

  it('renders User Profile heading', async () => {
    await renderProfileView();
    expect(screen.getByText('User Profile')).toBeInTheDocument();
  });

  it('centers the profile column in the page', async () => {
    await renderProfileView();
    const heading = screen.getByRole('heading', { name: 'User Profile' });
    const column = heading.parentElement?.parentElement;
    expect(column).toHaveStyle({ maxWidth: '680px', width: '100%', margin: '0px auto' });
  });

  it('fetches profile from backend on mount', async () => {
    await renderProfileView();
    expect(apiService.getUserInfo).toHaveBeenCalledTimes(1);
  });

  it('displays first and last name from backend', async () => {
    await renderProfileView();
    expect(screen.getAllByText('Max').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Oesterle').length).toBeGreaterThan(0);
  });

  it('displays email', async () => {
    await renderProfileView();
    expect(screen.getAllByText('max@kit.edu').length).toBeGreaterThan(0);
  });

  it('shows Edit name button', async () => {
    await renderProfileView();
    expect(screen.getByText(/Edit name/i)).toBeInTheDocument();
  });

  it('switches to edit mode when Edit name is clicked', async () => {
    await renderProfileView();
    fireEvent.click(screen.getByText(/Edit name/i));
    expect(screen.getByDisplayValue('Max')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Oesterle')).toBeInTheDocument();
  });

  it('calls updateUserName on Save changes', async () => {
    await renderProfileView();
    fireEvent.click(screen.getByText(/Edit name/i));

    const firstInput = screen.getByDisplayValue('Max');
    fireEvent.change(firstInput, { target: { value: 'Maximilian' } });
    fireEvent.click(screen.getByText(/Save changes/i));

    await act(async () => {
      await Promise.resolve();
    });
    expect(apiService.updateUserName).toHaveBeenCalledWith('42', 'Maximilian', 'Oesterle');
  });

  it('calls onNameSaved callback after successful save', async () => {
    const onNameSaved = vi.fn();
    await renderProfileView(mockUser, { onNameSaved });
    fireEvent.click(screen.getByText(/Edit name/i));
    fireEvent.click(screen.getByText(/Save changes/i));
    await act(async () => {
      await Promise.resolve();
    });
    expect(onNameSaved).toHaveBeenCalledTimes(1);
  });

  it('cancel button returns to read mode', async () => {
    await renderProfileView();
    fireEvent.click(screen.getByText(/Edit name/i));
    fireEvent.click(screen.getByText(/Cancel/i));
    expect(screen.queryByDisplayValue('Max')).not.toBeInTheDocument();
  });

  it('shows error banner when updateUserName fails', async () => {
    (apiService.updateUserName as Mock).mockRejectedValue(new Error('Server error'));
    await renderProfileView();
    fireEvent.click(screen.getByText(/Edit name/i));
    fireEvent.click(screen.getByText(/Save changes/i));
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByText(/Server error/i)).toBeInTheDocument();
  });

  it('shows the e-mail status from the signed-in user, not the backend\'s old flag', async () => {
    render(<ProfileView user={{ ...mockUser, emailVerified: false }} />);
    await settleUserInfo({ ...profileData, verified: true });
    expect(screen.getByText('✗ Not verified')).toBeInTheDocument();
  });

  it('shows a confirmed e-mail address as verified', async () => {
    render(<ProfileView user={mockUser} />);
    await settleUserInfo({ ...profileData, verified: false });
    expect(screen.getByText('✓ Verified')).toBeInTheDocument();
  });

  it('opens the password change at Keycloak', async () => {
    await renderProfileView();
    fireEvent.click(screen.getByRole('button', { name: /Change password/i }));
    expect(mockStartPasswordChange).toHaveBeenCalledTimes(1);
  });

  it('shows an appearance control to stay in light or continue in dark', async () => {
    await renderProfileView();
    expect(screen.getByText('Appearance')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Light theme' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Dark theme' }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  });

  it('returns null when user prop is null', async () => {
    const { container } = render(<ProfileView user={null} />);
    await settleUserInfo();
    expect(container.firstChild).toBeNull();
  });

  it('shows load error when getUserInfo fails', async () => {
    render(<ProfileView user={mockUser} />);
    await rejectUserInfoLoad();
    expect(screen.getByText(/Could not load profile data/i)).toBeInTheDocument();
  });
});
