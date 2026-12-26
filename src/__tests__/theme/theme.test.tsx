import { act, fireEvent, render, screen } from '@testing-library/react';
import { useTheme as useMuiTheme } from '@mui/material/styles';
import {
  getTheme,
  readStoredTheme,
  resetThemeStore,
  setTheme,
  THEME_STORAGE_KEY,
  toggleTheme,
} from '../../theme/theme';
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

  it('takes the primary colour from the --v-brand variable', () => {
    function PrimaryProbe() {
      const theme = useMuiTheme();
      return <span data-testid="mui-primary">{theme.palette.primary.main}</span>;
    }
    document.documentElement.style.setProperty('--v-brand', '#123456');
    try {
      render(
        <MuiAppThemeProvider>
          <PrimaryProbe />
        </MuiAppThemeProvider>,
      );
      expect(screen.getByTestId('mui-primary')).toHaveTextContent('#123456');
    } finally {
      document.documentElement.style.removeProperty('--v-brand');
    }
  });

  it('falls back to the default brand colour without the stylesheet', () => {
    function PrimaryProbe() {
      const theme = useMuiTheme();
      return <span data-testid="mui-primary">{theme.palette.primary.main}</span>;
    }
    render(
      <MuiAppThemeProvider>
        <PrimaryProbe />
      </MuiAppThemeProvider>,
    );
    expect(screen.getByTestId('mui-primary')).toHaveTextContent('#049484');
  });
});
