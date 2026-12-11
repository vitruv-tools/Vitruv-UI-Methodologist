import { act, fireEvent, render, screen } from '@testing-library/react';
import { useTheme as useMuiTheme } from '@mui/material/styles';
import {
  getTheme,
  handleHostThemeMessage,
  HOST_THEME_MESSAGE,
  initTheme,
  listenForHostTheme,
  readStoredTheme,
  resetThemeStore,
  setTheme,
  THEME_STORAGE_KEY,
  toggleTheme,
} from '../../theme/theme';
import { resetEmbeddedMode } from '../../config/embeddedMode';
import { MuiAppThemeProvider } from '../../theme/MuiAppThemeProvider';
import { ThemeToggle } from '../../components/ui/ThemeToggle';

describe('theme store', () => {
  afterEach(() => {
    resetThemeStore();
  });

  it('defaults to light so the current look is preserved', () => {
    expect(readStoredTheme()).toBe('light');
    expect(getTheme()).toBe('light');
    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
  });

  it('persists a manual dark-mode choice', () => {
    setTheme('dark');

    expect(getTheme()).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');
  });

  it('toggles back to light mode', () => {
    setTheme('dark');
    toggleTheme();

    expect(getTheme()).toBe('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
  });
});

describe('theme store in embedded mode', () => {
  const embed = (query: string) => {
    globalThis.history.replaceState({}, '', `/canvas/1?${query}`);
    resetEmbeddedMode();
  };
  const hostMessage = (data: unknown, source: MessageEventSource | null = globalThis.window) =>
    new MessageEvent('message', { data, source });

  afterEach(() => {
    globalThis.history.replaceState({}, '', '/');
    resetEmbeddedMode();
    resetThemeStore();
  });

  it('starts with the theme from ?theme= and does not store it', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    embed('embedded=1&theme=dark');

    expect(initTheme()).toBe('dark');
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });

  it('does not store a theme set while embedded', () => {
    embed('embedded=1');
    setTheme('dark');

    expect(getTheme()).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it('ignores ?theme= outside embedded mode', () => {
    globalThis.history.replaceState({}, '', '/canvas/1?theme=dark');
    resetEmbeddedMode();

    expect(initTheme()).toBe('light');
  });

  it('switches the theme on a message from the host', () => {
    embed('embedded=1');
    handleHostThemeMessage(hostMessage({ type: HOST_THEME_MESSAGE, theme: 'dark' }));

    expect(getTheme()).toBe('dark');
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  });

  it('ignores other messages, unknown themes and foreign senders', () => {
    embed('embedded=1');
    handleHostThemeMessage(hostMessage({ type: 'other', theme: 'dark' }));
    handleHostThemeMessage(hostMessage({ type: HOST_THEME_MESSAGE, theme: 'blue' }));
    handleHostThemeMessage(hostMessage('dark'));
    handleHostThemeMessage(hostMessage({ type: HOST_THEME_MESSAGE, theme: 'dark' }, null));

    expect(getTheme()).toBe('light');
  });

  it('listens for host messages until stopped', () => {
    embed('embedded=1');
    const stop = listenForHostTheme();
    act(() => {
      globalThis.dispatchEvent(hostMessage({ type: HOST_THEME_MESSAGE, theme: 'dark' }));
    });
    expect(getTheme()).toBe('dark');

    stop();
    act(() => {
      globalThis.dispatchEvent(hostMessage({ type: HOST_THEME_MESSAGE, theme: 'light' }));
    });
    expect(getTheme()).toBe('dark');
  });
});

describe('ThemeToggle', () => {
  it('switches between dark and light from the icon button', () => {
    render(<ThemeToggle />);

    const toggle = screen.getByRole('button', { name: 'Switch to dark mode' });
    fireEvent.click(toggle);

    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    expect(screen.getByRole('button', { name: 'Switch to light mode' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Switch to light mode' }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
  });

  it('lets the user keep light or continue in dark from the segmented control', () => {
    render(<ThemeToggle variant="segmented" />);

    const light = screen.getByRole('button', { name: 'Light theme' });
    const dark = screen.getByRole('button', { name: 'Dark theme' });

    expect(light).toHaveAttribute('aria-pressed', 'true');
    expect(dark).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(dark);
    expect(dark).toHaveAttribute('aria-pressed', 'true');
    expect(getTheme()).toBe('dark');

    fireEvent.click(light);
    expect(light).toHaveAttribute('aria-pressed', 'true');
    expect(getTheme()).toBe('light');
  });
});

function MuiModeProbe() {
  const theme = useMuiTheme();
  return <span data-testid="mui-mode">{theme.palette.mode}</span>;
}

describe('MuiAppThemeProvider', () => {
  it('follows the app dark/light theme for MUI form controls', () => {
    render(
      <MuiAppThemeProvider>
        <MuiModeProbe />
      </MuiAppThemeProvider>,
    );
    expect(screen.getByTestId('mui-mode')).toHaveTextContent('light');

    act(() => {
      setTheme('dark');
    });
    expect(screen.getByTestId('mui-mode')).toHaveTextContent('dark');
  });
});
